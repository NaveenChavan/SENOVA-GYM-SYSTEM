const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3-multiple-ciphers");
const backup = require("../backend/backup.js");
const ledger = require("../backend/ledger.js");
const { findBrowserExecutable, candidatesFor } = require("../backend/chromePath.js");
const { makeTempDb, insertMember } = require("./helpers.js");

const MACHINE_A = Buffer.alloc(32, 1);
const MACHINE_B = Buffer.alloc(32, 2);

function liveDb(key = MACHINE_A) {
  const t = makeTempDb({ key });
  ledger.ensureLedgerSchema(t.db);
  insertMember(t.db, { name: "Backed Up", phone: "9111111111", amountPaid: 900 });
  return t;
}

test("backup restores on a 'different machine' with the passphrase and the new machine's key", () => {
  const a = liveDb(MACHINE_A);
  const file = path.join(a.dir, "out", backup.backupFileName());
  backup.createBackupFile(a.db, file, "correct horse battery", path.join(a.dir, "work"), MACHINE_A);
  assert.ok(fs.existsSync(file));
  assert.ok(file.endsWith(".senovabackup"));
  assert.equal(fs.existsSync(`${file}.partial`), false);

  // A plain open with machine A's key must NOT work: the backup uses the passphrase.
  const wrong = new Database(file);
  wrong.key(MACHINE_A);
  assert.throws(() => wrong.prepare("SELECT 1 FROM members").get());
  wrong.close();

  // "Machine B": restore with the passphrase, re-key with B's key.
  const workB = fs.mkdtempSync(path.join(os.tmpdir(), "senova-b-"));
  const restored = backup.prepareRestore(file, "correct horse battery", MACHINE_B, workB);
  const open = new Database(restored);
  open.key(MACHINE_B);
  assert.equal(open.prepare("SELECT name FROM members").get().name, "Backed Up");
  open.close();
  fs.rmSync(workB, { recursive: true, force: true });
  a.cleanup();
});

test("wrong passphrase and foreign files are rejected with plain messages and leave nothing behind", () => {
  const a = liveDb();
  const file = path.join(a.dir, backup.backupFileName());
  backup.createBackupFile(a.db, file, "passphrase-one", path.join(a.dir, "work"), MACHINE_A);
  const work = path.join(a.dir, "restore-work");

  assert.throws(() => backup.prepareRestore(file, "passphrase-two", MACHINE_B, work), /Wrong passphrase/);

  const junk = path.join(a.dir, "junk.senovabackup");
  fs.writeFileSync(junk, "not a database at all");
  assert.throws(() => backup.prepareRestore(junk, "passphrase-one", MACHINE_B, work), /Wrong passphrase|not a SENOVA/);

  // A valid encrypted DB that is not a SENOVA database.
  const other = path.join(a.dir, "other.senovabackup");
  const o = new Database(other);
  o.key(Buffer.from("passphrase-one"));
  o.exec("CREATE TABLE t(x)");
  o.close();
  assert.throws(() => backup.prepareRestore(other, "passphrase-one", MACHINE_B, work), /not a SENOVA/);

  assert.deepEqual(fs.readdirSync(work), [], "no temp files left after failures");
  a.cleanup();
});

test("short passphrases are refused", () => {
  const a = liveDb();
  assert.throws(() => backup.createBackupFile(a.db, path.join(a.dir, "x.senovabackup"), "short", path.join(a.dir, "w"), MACHINE_A), /at least 8/);
  assert.throws(() => backup.checkPassphrase(undefined));
  a.cleanup();
});

test("swap keeps the old database and WAL sidecars as .bak-*, new file opens with the machine key", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-swap-"));
  const dbPath = path.join(dir, "gym.db");
  fs.writeFileSync(dbPath, "OLD-DB");
  fs.writeFileSync(`${dbPath}-wal`, "OLD-WAL");
  fs.writeFileSync(`${dbPath}-shm`, "OLD-SHM");
  const restored = path.join(dir, "gym.db.restore-1");
  fs.writeFileSync(restored, "NEW-DB");

  const bak = backup.swapInRestoredDatabase(dbPath, restored, "20250101-000000");
  assert.equal(fs.readFileSync(dbPath, "utf8"), "NEW-DB");
  assert.equal(fs.readFileSync(bak, "utf8"), "OLD-DB");
  assert.equal(fs.readFileSync(`${bak}-wal`, "utf8"), "OLD-WAL");
  assert.equal(fs.existsSync(`${dbPath}-wal`), false, "stale WAL must not sit next to the restored file");
  assert.equal(fs.existsSync(`${dbPath}-shm`), false);
  assert.equal(fs.existsSync(restored), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("pruneBackups keeps the newest 7 of its own prefix and ignores other files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-prune-"));
  for (let day = 1; day <= 10; day++) {
    fs.writeFileSync(path.join(dir, `senova-auto-202501${String(day).padStart(2, "0")}-020000.senovabackup`), "x");
  }
  fs.writeFileSync(path.join(dir, "senova-backup-20250101-000000.senovabackup"), "manual");
  fs.writeFileSync(path.join(dir, "notes.txt"), "keep me");

  const removed = backup.pruneBackups(dir, "senova-auto-", 7);
  assert.equal(removed.length, 3);
  assert.deepEqual(removed.sort(), [
    "senova-auto-20250101-020000.senovabackup",
    "senova-auto-20250102-020000.senovabackup",
    "senova-auto-20250103-020000.senovabackup",
  ]);
  const left = fs.readdirSync(dir);
  assert.equal(left.filter((f) => f.startsWith("senova-auto-")).length, 7);
  assert.ok(left.includes("notes.txt") && left.includes("senova-backup-20250101-000000.senovabackup"));
  assert.deepEqual(backup.pruneBackups(path.join(dir, "missing"), "x", 7), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ─── Browser detection ───────────────────────────────────────

test("browser detection: puppeteer's Chrome wins, then Chrome, then Edge, else null", () => {
  const env = { PROGRAMFILES: "C:\\Program Files", "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" };
  const only = (p) => (candidate) => candidate === p;
  const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

  assert.equal(findBrowserExecutable({ puppeteerPath: "P:\\chrome.exe", platform: "win32", env, exists: (p) => p === "P:\\chrome.exe" || p === chrome }), "P:\\chrome.exe");
  assert.equal(findBrowserExecutable({ puppeteerPath: "P:\\missing.exe", platform: "win32", env, exists: (p) => p === chrome || p === edge }), chrome);
  assert.equal(findBrowserExecutable({ platform: "win32", env, exists: only(edge) }), edge);
  assert.equal(findBrowserExecutable({ platform: "win32", env, exists: () => false }), null);
  assert.equal(findBrowserExecutable({ platform: "win32", env: {}, exists: () => true }), null, "no env roots, no guessable paths");
  assert.ok(candidatesFor("win32", env).some((p) => p.includes("Local\\Google\\Chrome")));
});

test("backup v2 includes verified counts and a payment sum and leaves the live schema unchanged", (t) => {
  const { db, dir, cleanup } = liveDb();
  t.after(cleanup);
  const member = db.prepare("SELECT id, name, amountPaid FROM members").get();
  ledger.recordRegistrationPayment(db, member, member.id, "2026-12-07");
  const passphrase = "fixture backup password";
  const dest = path.join(dir, "format-v2.senovabackup");
  backup.createBackupFile(db, dest, passphrase, path.join(dir, "work"), MACHINE_A, {
    appVersion: "test-build", now: new Date("2026-12-07T08:00:00.000Z"),
  });
  assert.deepEqual(backup.inspectBackup(dest, passphrase), {
    formatVersion: 2, appVersion: "test-build", schemaVersion: 0, createdAt: "2026-12-07T08:00:00.000Z",
    memberCount: 1, paymentCount: 1, paymentSum: 900,
  });
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'backup_meta'").get(), undefined);
});

test("a failed output verification removes the staged backup and never replaces an earlier backup", (t) => {
  const { db, dir, cleanup } = liveDb();
  t.after(cleanup);
  const passphrase = "fixture backup password";
  const work = path.join(dir, "work");
  const dest = path.join(dir, "pending-backup.senovabackup");
  backup.createBackupFile(db, dest, passphrase, work, MACHINE_A);
  const previous = fs.readFileSync(dest);
  assert.throws(() => backup.createBackupFile(db, dest, passphrase, work, MACHINE_A), /already exists/i);
  assert.deepEqual(fs.readFileSync(dest), previous);
  const next = path.join(dir, "next-backup.senovabackup");
  assert.throws(() => backup.createBackupFile(db, next, passphrase, work, MACHINE_A, {
    inspectFile(file, key) {
      const candidate = new Database(file, { fileMustExist: true });
      candidate.key(Buffer.from(key));
      candidate.prepare("UPDATE backup_meta SET value = '100' WHERE key = 'memberCount'").run();
      candidate.close();
      return backup.inspectBackup(file, key);
    },
  }), /verification|counts/i);
  assert.equal(fs.existsSync(next), false);
  assert.equal(fs.readdirSync(dir).some((name) => name.startsWith(".senova-backup-")), false);
  assert.deepEqual(fs.readdirSync(work), []);
  assert.deepEqual(fs.readFileSync(dest), previous);
});

test("legacy passphrase backups remain inspectable and restore without a backup metadata table", (t) => {
  const { db, dir, cleanup } = liveDb();
  t.after(cleanup);
  const { snapshotDatabase } = require("../backend/snapshot.js");
  const legacy = path.join(dir, "format-v1.senovabackup");
  const passphrase = "legacy fixture passphrase";
  snapshotDatabase(db, legacy);
  const old = new Database(legacy);
  old.key(MACHINE_A);
  old.rekey(Buffer.from(passphrase));
  old.close();
  assert.equal(backup.inspectBackup(legacy, passphrase).formatVersion, 1);
  const restored = backup.prepareRestore(legacy, passphrase, MACHINE_B, dir);
  const imported = new Database(restored);
  try {
    imported.key(MACHINE_B);
    assert.equal(imported.prepare("SELECT COUNT(*) FROM members").pluck().get(), 1);
    assert.equal(imported.prepare("SELECT 1 FROM sqlite_master WHERE name = 'backup_meta'").get(), undefined);
  } finally {
    imported.close();
  }
});

test("the recovery drill reports totals from a disposable copy and preserves the archive", (t) => {
  const { db, dir, cleanup } = liveDb();
  t.after(cleanup);
  const passphrase = "fixture recovery password";
  const work = path.join(dir, "work");
  const file = path.join(dir, "recovery-drill.senovabackup");
  backup.createBackupFile(db, file, passphrase, work, MACHINE_A);
  const source = fs.readFileSync(file);
  const result = backup.testBackupRecovery(file, passphrase, work);
  assert.equal(result.formatVersion, 2);
  assert.equal(result.memberCount, 1);
  assert.equal(result.paymentCount, 0);
  assert.deepEqual(fs.readdirSync(work), []);
  assert.deepEqual(fs.readFileSync(file), source);
});
