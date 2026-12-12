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

test("cloud upload receives verified v2 ciphertext only and download rejects altered bytes", async (t) => {
  const databaseKey = Buffer.alloc(32, 68);
  const { db, dir, cleanup } = makeTempDb({ key: databaseKey });
  t.after(cleanup);
  runMigrations(db);
  const { inspectBackup } = require("../backend/backup.js");
  const passphrase = "one two three four";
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
      assert.equal(inspectBackup(file, passphrase).formatVersion, 2);
      data = fs.readFileSync(file);
      assert.equal(createHash("sha256").update(data).digest("hex"), meta.sha256);
      assert.notEqual(data.subarray(0, 15).toString(), "SQLite format 3");
    },
    async backupComplete(_token, input) { assert.equal(input.objectKey, "fixture"); },
    async backupDownloadUrl(_token, { id }) {
      assert.equal(id, "fixture");
      return { method: "GET", size: meta.size, sha256: meta.sha256 };
    },
    async getBackup() { return new Response(data); },
  } });
  await service.upload({ db, databaseKey, passphrase, token: "fixture", authorized: () => true });
  const downloaded = await service.download({ id: "fixture", token: "fixture", authorized: () => true });
  assert.equal(inspectBackup(downloaded.file, passphrase).formatVersion, 2);
  downloaded.cleanup();
  data[20] ^= 1;
  await assert.rejects(service.download({ id: "fixture", token: "fixture", authorized: () => true }), /did not match/);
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
  insertMember(first.db, { name: "Round trip fixture" });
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
  const downloaded = await recovery.download({ ...access, id: entry.id });
  const restored = prepareRestore(downloaded.file, passphrase, secondKey, second.dir, { requireV2: true });
  downloaded.cleanup();
  const checked = new Database(restored);
  try {
    checked.key(secondKey);
    assert.equal(checked.prepare("SELECT name FROM members").pluck().get(), "Round trip fixture");
  } finally {
    checked.close();
  }
});
