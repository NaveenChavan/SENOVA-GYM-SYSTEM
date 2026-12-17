/**
 * Owner-facing backup and restore.
 *
 * gym.db is encrypted with a key kept in this PC's credential store, so a
 * plain copy is useless on another machine. A backup is therefore a snapshot
 * RE-KEYED with a passphrase chosen by the owner. Restoring asks for that
 * passphrase and re-keys the data with THIS machine's key.
 *
 * All functions take paths/keys explicitly so they can be tested on temp files.
 */
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("node:crypto");
const Database = require("better-sqlite3-multiple-ciphers");
const { snapshotDatabase, timestampForFilename } = require("./snapshot.js");
const { currentVersion, LATEST_SCHEMA_VERSION } = require("./migrations/index.js");
const { version: applicationVersion } = require("../package.json");

const BACKUP_EXTENSION = ".senovabackup";
const MIN_PASSPHRASE_LENGTH = 8;
const REQUIRED_TABLES = ["members", "settings", "payments"];
const METRICS = ["memberCount", "paymentCount", "paymentSum"];
const VERIFICATION_FAILED = "BACKUP_VERIFICATION_FAILED";

function passphraseKey(passphrase) {
  return Buffer.from(String(passphrase), "utf8");
}

function checkPassphrase(passphrase) {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
}

function backupFileName(prefix = "senova-backup", now = new Date()) {
  return `${prefix}-${timestampForFilename(now)}${BACKUP_EXTENSION}`;
}

function measure(db) {
  return db.prepare(`SELECT (SELECT COUNT(*) FROM members) AS memberCount,
    (SELECT COUNT(*) FROM payments) AS paymentCount,
    (SELECT COALESCE(SUM(amount), 0) FROM payments) AS paymentSum`).get();
}

function verificationError(message) {
  return Object.assign(new Error(message), { code: VERIFICATION_FAILED });
}

function inspectBackupDatabase(db) {
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
  if (!REQUIRED_TABLES.every((name) => names.includes(name))) throw new Error("This file is not a SENOVA Gym backup.");
  const schemaVersion = currentVersion(db);
  if (schemaVersion > LATEST_SCHEMA_VERSION) throw verificationError("This backup uses a newer database version. Update SENOVA before restoring it.");
  if (db.pragma("integrity_check", { simple: true }) !== "ok") throw verificationError("The backup failed its database integrity check.");
  if(schemaVersion>=15) require("./diet/integrity").checkDietIntegrity(db);
  const metrics = measure(db);
  if (!names.includes("backup_meta")) return { formatVersion: 1, schemaVersion, ...metrics };

  const meta = Object.fromEntries(db.prepare("SELECT key, value FROM backup_meta").all().map(({ key, value }) => [key, value]));
  if (meta.formatVersion !== "2" || !meta.appVersion || meta.schemaVersion !== String(schemaVersion)
      || typeof meta.createdAt !== "string" || !Number.isFinite(Date.parse(meta.createdAt))) {
    throw verificationError("The backup has invalid or unsupported metadata.");
  }
  if (!METRICS.every((key) => meta[key] === String(metrics[key]))) {
    throw verificationError("Backup verification failed. The member or payment totals do not match.");
  }
  return { formatVersion: 2, appVersion: meta.appVersion, schemaVersion, createdAt: meta.createdAt, ...metrics };
}

function inspectBackup(file, passphrase) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    db.key(passphraseKey(passphrase));
    return inspectBackupDatabase(db);
  } catch (err) {
    if (err.code === VERIFICATION_FAILED || err.message === "This file is not a SENOVA Gym backup.") throw err;
    throw new Error("Wrong passphrase, or this is not a SENOVA Gym backup.");
  } finally {
    db.close();
  }
}

function testBackupRecovery(file, passphrase, workDir) {
  fs.mkdirSync(workDir, { recursive: true });
  const dir = fs.mkdtempSync(path.join(workDir, "restore-test-"));
  try {
    const copy = path.join(dir, "backup.senovabackup");
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
    return inspectBackup(copy, passphrase);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function publishBackup(staged, destFile) {
  let reserved = false;
  try {
    const fd = fs.openSync(destFile, "wx", 0o600);
    reserved = true;
    fs.closeSync(fd);
    fs.renameSync(staged, destFile);
  } catch (err) {
    if (reserved) fs.rmSync(destFile, { force: true });
    if (err.code === "EEXIST") throw new Error("A backup with this name already exists. Try again in a moment.");
    throw err;
  }
}

/**
 * Snapshot `db`, re-key the copy with the passphrase and write it to destFile.
 * `currentKey` is the key `db` is open with (the snapshot is encrypted with it).
 */
function createBackupFile(db, destFile, passphrase, workDir, currentKey, {
  appVersion = applicationVersion, now = new Date(), inspectFile = inspectBackup,
} = {}) {
  checkPassphrase(passphrase);
  if (fs.existsSync(destFile)) throw new Error("A backup with this name already exists. Try again in a moment.");
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(workDir, "backup-"));
  const temp = path.join(tempDir, "snapshot.db");
  let stagingDir;
  try {
    const sourceVersion = db.pragma("data_version", { simple: true });
    const expected = { formatVersion: 2, appVersion, schemaVersion: currentVersion(db), createdAt: now.toISOString(), ...measure(db) };
    snapshotDatabase(db, temp);
    const copy = new Database(temp, { fileMustExist: true });
    try {
      copy.key(currentKey);
      copy.exec("CREATE TABLE IF NOT EXISTS backup_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      const write = copy.prepare("INSERT OR REPLACE INTO backup_meta (key, value) VALUES (?, ?)");
      copy.transaction(() => {
        for (const [key, value] of Object.entries(expected)) write.run(key, String(value));
      })();
      copy.rekey(passphraseKey(passphrase));
    } finally {
      copy.close();
    }
    stagingDir = fs.mkdtempSync(path.join(path.dirname(destFile), ".senova-backup-"));
    const staged = path.join(stagingDir, "verify.senovabackup");
    fs.copyFileSync(temp, staged, fs.constants.COPYFILE_EXCL);
    let actual;
    try {
      actual = inspectFile(staged, passphrase);
    } catch (err) {
      if (err.code === VERIFICATION_FAILED) throw err;
      throw verificationError("Backup verification failed. The copy could not be read with the passphrase.");
    }
    if (!Object.keys(expected).every((key) => actual[key] === expected[key])
        || db.pragma("data_version", { simple: true }) !== sourceVersion) {
      throw verificationError("Backup verification failed. The copy does not match the source database.");
    }
    publishBackup(staged, destFile);
  } finally {
    if (stagingDir) fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return destFile;
}

/**
 * Validates a backup and returns a ready-to-swap database file (inside
 * workDir, so the later rename is atomic) re-keyed with `machineKey`.
 * Throws a plain-language error for a wrong passphrase or a foreign file.
 */
function prepareRestore(srcFile, passphrase, machineKey, workDir, { requireV2 = false } = {}) {
  fs.mkdirSync(workDir, { recursive: true });
  const temp = path.join(workDir, `gym.db.restore-${randomUUID()}`);
  fs.copyFileSync(srcFile, temp, fs.constants.COPYFILE_EXCL);
  let db;
  try {
    db = new Database(temp, { fileMustExist: true });
    db.key(passphraseKey(passphrase));
    const meta = inspectBackupDatabase(db);
    if (requireV2 && meta.formatVersion !== 2) throw verificationError("Cloud recovery requires a verified v2 backup.");
    if (meta.formatVersion === 2) db.exec("DROP TABLE backup_meta");
    db.rekey(machineKey);
    db.close();
    return temp;
  } catch (err) {
    try { db?.close(); } catch { /* already closed */ }
    fs.rmSync(temp, { force: true });
    if (err.code === VERIFICATION_FAILED || err.message === "This file is not a SENOVA Gym backup.") throw err;
    throw new Error("Wrong passphrase, or this is not a SENOVA Gym backup.");
  }
}

/**
 * Puts `restoredPath` in place of dbPath after the caller checkpoints and closes
 * the live database. Keep a copy and retire any sidecars before one atomic rename.
 */
function swapInRestoredDatabase(dbPath, restoredPath, stamp = timestampForFilename()) {
  const backupPath = `${dbPath}.bak-${stamp}`;
  const suffixes = ["-wal", "-shm"];
  if (["", ...suffixes].some((suffix) => fs.existsSync(backupPath + suffix))) {
    throw new Error("A previous restore safety copy already exists. Retry in a moment.");
  }
  const moved = [];
  const move = (from, to) => {
    fs.renameSync(from, to);
    moved.push([from, to]);
  };
  fs.copyFileSync(dbPath, backupPath, fs.constants.COPYFILE_EXCL);
  try {
    for (const suffix of suffixes) {
      if (fs.existsSync(dbPath + suffix)) move(dbPath + suffix, `${backupPath}${suffix}`);
    }
    fs.renameSync(restoredPath, dbPath);
  } catch (err) {
    // Put everything back so a failed swap never leaves the owner without a database.
    for (const [from, to] of moved.reverse()) fs.renameSync(to, from);
    fs.rmSync(backupPath, { force: true });
    throw err;
  }
  return backupPath;
}

/** Keeps the newest `keep` files named <prefix>*.senovabackup in dir. Returns deleted names. */
function pruneBackups(dir, prefix, keep = 7) {
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(BACKUP_EXTENSION))
    .sort()
    .reverse();
  const stale = files.slice(keep);
  stale.forEach((f) => fs.rmSync(path.join(dir, f), { force: true }));
  return stale;
}

module.exports = {
  BACKUP_EXTENSION,
  MIN_PASSPHRASE_LENGTH,
  VERIFICATION_FAILED,
  checkPassphrase,
  backupFileName,
  inspectBackup,
  testBackupRecovery,
  createBackupFile,
  prepareRestore,
  swapInRestoredDatabase,
  pruneBackups,
};
