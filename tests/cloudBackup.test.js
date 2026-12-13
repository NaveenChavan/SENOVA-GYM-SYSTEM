const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { createHttpCloudClient } = require("../backend/cloud/client.js");
const { createCloudBackupService } = require("../backend/cloud/backup.js");

test("live transfers strip bearer tokens and local transfers reject off-origin URLs", async (t) => {
  const { dir, cleanup } = makeTempDb();
  t.after(cleanup);
  const file = path.join(dir, "fixture.backup");
  fs.writeFileSync(file, "fixture bytes");
  const auth = "fixture-session";
  const signed = { url: "https://objects.example.invalid/key?signature=fixture", method: "PUT",
    headers: { "content-type": "application/octet-stream", "content-length": "13", "if-none-match": "*" } };
  let seen;
  const fetchImpl = async (url, options) => {
    seen = { url, options };
    assert.equal((await new Response(options.body).text()), "fixture bytes");
    return new Response(null, { status: 204 });
  };
  const live = createHttpCloudClient({ mode: "live", baseUrl: "https://api.example.invalid", fetchImpl });
  await live.putBackup(auth, signed, file, 13);
  assert.equal(seen.url.origin, "https://objects.example.invalid");
  assert.equal(seen.options.headers.has("Authorization"), false);
  assert.equal(seen.options.headers.get("If-None-Match"), "*");
  assert.equal(seen.options.redirect, "error");
  await assert.rejects(live.putBackup(auth, { ...signed, headers: { Authorization: "unexpected" } }, file, 13));
  const local = createHttpCloudClient({ mode: "local", baseUrl: "http://127.0.0.1:8787", fetchImpl });
  await assert.rejects(local.putBackup(auth, signed, file, 13), /local origin/);
  const localUrl = "http://127.0.0.1:8787/v1/backups/dev-upload/key";
  await assert.rejects(local.putBackup(auth, { ...signed, url: localUrl }, file, 13), /unexpected backup transfer headers/);
  await local.putBackup(auth, { ...signed, url: localUrl, headers: { "content-type": "application/octet-stream" } }, file, 13);
  assert.equal(seen.options.headers.get("Authorization"), "Bearer fixture-session");
});

test("cloud backup is smaller, encrypted, and rejects a wrong passphrase and altered bytes", async (t) => {
  const databaseKey = Buffer.alloc(32, 68);
  const { db, dir, cleanup } = makeTempDb({ key: databaseKey });
  t.after(cleanup);
  runMigrations(db);
  const { createBackupFile, inspectBackup } = require("../backend/backup.js");
  const passphrase = "one two three four";
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run("fixture", "repeated fixture data ".repeat(8_000));
  const legacy = createBackupFile(db, path.join(dir, "legacy.senovabackup"), passphrase, dir, databaseKey);
  let data;
  let meta;
  const service = createCloudBackupService({ workDir: dir, client: {
    async backupUploadUrl(token, input) {
      assert.equal(token, "fixture");
      assert.deepEqual(Object.keys(input).sort(), ["appVersion", "schemaVersion", "sha256", "size"]);
      meta = input;
      return { objectKey: "fixture", method: "PUT" };
    },
    async putBackup(_token, _upload, file) {
      assert.ok(meta.size < fs.statSync(legacy).size / 2);
      data = fs.readFileSync(file);
      assert.equal(createHash("sha256").update(data).digest("hex"), meta.sha256);
      assert.notEqual(data.subarray(0, 15).toString(), "SQLite format 3");
      assert.equal(data.includes(Buffer.from("repeated fixture data")), false);
    },
    async backupComplete(_token, input) { assert.equal(input.objectKey, "fixture"); },
    async backupDownloadUrl(_token, { id }) {
      assert.equal(id, "fixture");
      return { method: "GET", size: meta.size, sha256: meta.sha256 };
    },
    async getBackup() { return new Response(data); },
  } });
  const access = { passphrase, token: "fixture", authorized: () => true };
  await service.upload({ ...access, db, databaseKey });
  const downloaded = await service.download({ ...access, id: "fixture" });
  const original = inspectBackup(legacy, passphrase);
  const restored = inspectBackup(downloaded.file, passphrase);
  assert.deepEqual(restored, { ...original, createdAt: restored.createdAt });
  downloaded.cleanup();
  await assert.rejects(service.download({ ...access, id: "fixture", passphrase: "wrong fixture passphrase" }), /Wrong passphrase/);
  data[20] ^= 1;
  await assert.rejects(service.download({ ...access, id: "fixture" }), /did not match/);
  const Database = require("better-sqlite3-multiple-ciphers");
  const badArchive = path.join(dir, "invalid-gzip.senovabackup");
  data[20] ^= 1;
  fs.writeFileSync(badArchive, data);
  const damaged = new Database(badArchive);
  try {
    damaged.key(Buffer.from(passphrase));
    damaged.prepare("UPDATE senova_compressed_backup SET payload = ?").run(Buffer.from("invalid gzip"));
  } finally {
    damaged.close();
  }
  data = fs.readFileSync(badArchive);
  meta = { size: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  await assert.rejects(service.download({ ...access, id: "fixture" }), { code: "BACKUP_VERIFICATION_FAILED" });
  data = fs.readFileSync(legacy);
  meta = { size: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  const oldDownload = await service.download({ ...access, id: "fixture" });
  assert.deepEqual(inspectBackup(oldDownload.file, passphrase), original);
  oldDownload.cleanup();
  assert.deepEqual(fs.readdirSync(dir).filter((file) => file.startsWith("cloud-backup-")), []);
});

test("the mock round trip retains only encrypted data and restores it under a second machine key", async (t) => {
  const Database = require("better-sqlite3-multiple-ciphers");
  const { prepareRestore } = require("../backend/backup.js");
  const { createMockCloud } = require("../backend/cloud/mockCloud.js");
  const firstKey = Buffer.alloc(32, 39);
  const secondKey = Buffer.alloc(32, 17);
  const first = makeTempDb({ key: firstKey });
  const second = makeTempDb({ key: secondKey });
  t.after(first.cleanup);
  t.after(second.cleanup);
  runMigrations(first.db);
  const { insertMember } = require("./helpers.js");
  const member = insertMember(first.db, { name: "Round trip fixture" });
  require("../backend/ledger.js").recordRegistrationPayment(first.db, member, member.id, member.joinDate);
  const photo = Buffer.from([255, 216, 255, 0, 128, 255, 217]);
  first.db.prepare("UPDATE members SET photo = ? WHERE id = ?").run(photo, member.id);
  first.db.prepare("UPDATE sqlite_sequence SET seq = 100 WHERE name = 'members'").run();
  const originalPayments = first.db.prepare("SELECT * FROM payments ORDER BY id").all();
  const mock = createMockCloud();
  const machineHash = "a".repeat(64);
  const { sessionToken } = await mock.client.google({ ...mock.mockIdentity(), machineHash });
  await mock.client.activate(sessionToken, { machineHash });
  mock.setLicense({ status: "active", plan: "fixture" });
  const upload = createCloudBackupService({ client: mock.client, workDir: first.dir });
  const recovery = createCloudBackupService({ client: mock.client, workDir: second.dir });
  const access = { token: sessionToken, authorized: () => true };
  const passphrase = "sample four word phrase";
  await upload.upload({ ...access, db: first.db, databaseKey: firstKey, passphrase });
  const [entry] = await recovery.list(access);
  assert.ok(entry.sizeBytes > 0);
  assert.equal(Object.hasOwn(entry, "objectKey"), false);
  const downloaded = await recovery.download({ ...access, id: entry.id, passphrase });
  const restored = prepareRestore(downloaded.file, passphrase, secondKey, second.dir, { requireV2: true });
  downloaded.cleanup();
  const checked = new Database(restored);
  try {
    checked.key(secondKey);
    assert.deepEqual(checked.prepare("SELECT name, photo FROM members WHERE id = ?").get(member.id),
      { name: "Round trip fixture", photo });
    assert.deepEqual(checked.prepare("SELECT * FROM payments ORDER BY id").all(), originalPayments);
    assert.equal(checked.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'members'").pluck().get(), 100);
    assert.deepEqual(checked.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' ORDER BY name").all(),
      first.db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' ORDER BY name").all());
  } finally {
    checked.close();
  }
});
