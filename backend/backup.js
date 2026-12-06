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
const Database = require("better-sqlite3-multiple-ciphers");
const { snapshotDatabase, timestampForFilename } = require("./snapshot.js");

const BACKUP_EXTENSION = ".senovabackup";
const MIN_PASSPHRASE_LENGTH = 8;
const REQUIRED_TABLES = ["members", "settings", "payments"];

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

/**
 * Snapshot `db`, re-key the copy with the passphrase and write it to destFile.
 * `currentKey` is the key `db` is open with (the snapshot is encrypted with it).
 */
function createBackupFile(db, destFile, passphrase, workDir, currentKey) {
  checkPassphrase(passphrase);
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const temp = path.join(workDir, `backup-${process.pid}-${Date.now()}.tmp`);
  try {
    snapshotDatabase(db, temp);
    const copy = new Database(temp);
    try {
      copy.key(currentKey);
      copy.rekey(passphraseKey(passphrase));
    } finally {
      copy.close();
    }
    const partial = `${destFile}.partial`;
    fs.copyFileSync(temp, partial);
    fs.renameSync(partial, destFile);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return destFile;
}

/**
 * Validates a backup and returns a ready-to-swap database file (inside
 * workDir, so the later rename is atomic) re-keyed with `machineKey`.
 * Throws a plain-language error for a wrong passphrase or a foreign file.
 */
function prepareRestore(srcFile, passphrase, machineKey, workDir) {
  fs.mkdirSync(workDir, { recursive: true });
  const temp = path.join(workDir, `gym.db.restore-${Date.now()}`);
  fs.copyFileSync(srcFile, temp);
  let db;
  try {
    db = new Database(temp);
    db.key(passphraseKey(passphrase));
    const tables = new Set(db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((r) => r.name));
    if (!REQUIRED_TABLES.every((t) => tables.has(t))) throw new Error("not a SENOVA backup");
    db.rekey(machineKey);
    db.close();
    return temp;
  } catch (err) {
    try { db?.close(); } catch { /* already closed */ }
    fs.rmSync(temp, { force: true });
    if (err.message === "not a SENOVA backup") throw new Error("This file is not a SENOVA Gym backup.");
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
  checkPassphrase,
  backupFileName,
  createBackupFile,
  prepareRestore,
  swapInRestoredDatabase,
  pruneBackups,
};
