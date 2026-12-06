/**
 * db.js — opens gym.db as a whole-file SQLCipher-encrypted database using
 * better-sqlite3-multiple-ciphers, replacing the plain `sqlite3` driver.
 *
 * WHY: field-level encryption (encrypting just phone/notes columns) leaves
 * everything else — member names, plans, payment amounts, dates — readable
 * in plaintext to anyone who opens gym.db in a generic SQLite viewer. This
 * module instead encrypts the entire file: without the key, the file is not
 * a valid SQLite database at all (no schema, no table names, nothing).
 *
 * KEY: crypto.js uses the OS credential store where available. D-32 permits
 * the legacy fallback in development and for compatible existing databases.
 *
 * MIGRATION: gym.db from before this change is plaintext. On first load
 * after this update, this module detects that (a database opened without a
 * key that can still be queried is plaintext) and encrypts it in place using
 * better-sqlite3-multiple-ciphers' documented `.rekey(Buffer)` method, which
 * directly calls the underlying sqlite3_rekey() C API — this converts an
 * existing plaintext file to encrypted without needing to recreate the
 * schema/data by hand. This is a ONE-TIME, irreversible-without-the-key
 * operation, so callers must ensure a backup exists before invoking it (see
 * main.js's startup sequence).
 *
 * API SHAPE CHANGE: better-sqlite3-multiple-ciphers is fully synchronous —
 * `db.prepare(sql).run(...)/.get(...)/.all(...)` return/throw directly,
 * there is no `(err, rows) => {}` callback. main.js's ~40+ query call sites
 * were rewritten accordingly (see main.js).
 */
const Database = require("better-sqlite3-multiple-ciphers");
const fs = require("fs");
const path = require("node:path");
const { createKeyCustody, KeyStorageUnavailableError } = require("./crypto.js");
const { snapshotBeforeMigration, snapshotDatabase } = require("./backend/snapshot.js");

/**
 * Opens (and if necessary, one-time-encrypts) the database file at dbPath.
 * Returns the verified handle and its active key for the existing backup flow.
 */
function openEncryptedDatabase(dbPath, { backupDir, keyCustody = createKeyCustody() } = {}) {
  const hasDb = fs.existsSync(dbPath);
  const decision = keyCustody.decide(hasDb);
  if (decision.mode === "blocked") throw new KeyStorageUnavailableError();

  const plaintext = hasDb && isPlaintextDatabase(dbPath);
  let key;
  if (decision.mode === "os") {
    if (hasDb && !plaintext) {
      key = probeKey(dbPath, keyCustody.readOsKey);
      if (!key) {
        key = probeKey(dbPath, keyCustody.readStagedKey);
        if (key) keyCustody.commitStagedKey();
      }
      if (!key) {
        const fallback = probeKey(dbPath, keyCustody.fallbackKey);
        if (!fallback) throw new Error("Could not unlock the local database key. Use the original OS account or contact support.");
        return upgradeFallbackDatabase(dbPath, fallback, keyCustody);
      }
    } else {
      key = keyCustody.readOsKey();
      if (!key) {
        const staged = keyCustody.stageOsKey();
        key = keyCustody.readStagedKey();
        if (!key?.equals(staged)) throw new Error("Could not verify the protected database key.");
        keyCustody.commitStagedKey();
      }
    }
  } else {
    key = keyCustody.fallbackKey();
    if (hasDb && !plaintext && !probeKey(dbPath, () => key)) {
      key = keyCustody.canReadLegacyKey && probeKey(dbPath, keyCustody.readOsKey);
      if (!key) throw new Error("Could not unlock the local database key. Sign in to the original OS account and contact support if the app still cannot open.");
    }
    keyCustody.warnFallback();
  }

  if (plaintext) {
    console.log("[db] Existing plaintext gym.db detected — encrypting in place (one-time)...");
    if (backupDir) backupPlaintextDatabase(dbPath, key, backupDir);
    encryptExistingDatabase(dbPath, key);
    console.log("[db] Encryption complete.");
  }

  return { db: openVerified(dbPath, key), key, ...decision };
}

function openVerified(dbPath, key, { readonly = false, configure = true } = {}) {
  const db = new Database(dbPath, { readonly });
  try {
    db.key(key);
    db.pragma("schema_version");
    if (!readonly && configure) {
      db.pragma("journal_mode = WAL");
      db.pragma("foreign_keys = ON");
    }
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function probeKey(dbPath, readKey) {
  try {
    const key = readKey();
    if (!key) return null;
    openVerified(dbPath, key, { readonly: true }).close();
    return key;
  } catch {
    return null;
  }
}

/** Rekey a copy first. A fallback snapshot and the staged OS key protect the swap. */
function upgradeFallbackDatabase(dbPath, fallback, custody) {
  let workDir;
  let snapshot;
  let reopened;
  let protectedKey;
  let published = false;
  let keepRecoveryFiles = false;
  try {
    workDir = fs.mkdtempSync(path.join(path.dirname(dbPath), ".key-upgrade-"));
    const source = openVerified(dbPath, fallback, { configure: false });
    try {
      snapshot = snapshotDatabase(source, path.join(workDir, "snapshot.db"));
      if (source.pragma("journal_mode = DELETE", { simple: true }) !== "delete") {
        throw new Error("Could not close the database journal for the key upgrade.");
      }
    } finally {
      source.close();
    }

    const copyPath = path.join(workDir, "rekeyed.db");
    fs.copyFileSync(snapshot, copyPath);
    const newKey = custody.stageOsKey();
    const copy = openVerified(copyPath, fallback, { configure: false });
    try {
      copy.rekey(newKey);
    } finally {
      copy.close();
    }
    openVerified(copyPath, newKey, { readonly: true }).close();

    // Same filesystem and the old WAL has been checkpointed. After a process
    // interruption the next launch can still open the new file with .pending.
    fs.renameSync(copyPath, dbPath);
    published = true;
    protectedKey = custody.readStagedKey();
    if (!protectedKey || !protectedKey.equals(newKey)) throw new Error("Could not verify the protected database key.");
    reopened = openVerified(dbPath, protectedKey);
    custody.commitStagedKey();
  } catch {
    reopened?.close();
    if (published) {
      try {
        fs.renameSync(snapshot, dbPath);
      } catch (rollbackError) {
        keepRecoveryFiles = true;
        throw new Error(`Could not restore the pre-upgrade snapshot in ${workDir}. Contact support before replacing any files.`, { cause: rollbackError });
      }
    }
    try { custody.discardStagedKey(); } catch { /* A later start will recheck the staged key. */ }
    custody.warnUpgradeFailure();
    custody.warnFallback();
    return { db: openVerified(dbPath, fallback), key: fallback, mode: "fallback-existing", reason: "upgrade-failed" };
  } finally {
    if (workDir && !keepRecoveryFiles) {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* Leave files for support if cleanup fails. */ }
    }
  }
  return { db: reopened, key: protectedKey, mode: "os", reason: "upgrade-needed" };
}

/**
 * Safety copy taken before the irreversible in-place encryption. The copy is
 * encrypted with the same key right away, so no plaintext copy stays on disk.
 */
function backupPlaintextDatabase(dbPath, keyBuffer, backupDir) {
  const source = new Database(dbPath);
  let copyPath;
  try {
    copyPath = snapshotBeforeMigration(source, backupDir, "pre-encryption");
  } finally {
    source.close();
  }
  const copy = new Database(copyPath);
  try {
    copy.rekey(keyBuffer);
  } finally {
    copy.close();
  }
  console.log("[db] Pre-encryption backup written:", copyPath);
}

/**
 * A plaintext (unencrypted) SQLite file can be opened and queried with no
 * key at all. An encrypted file opened with no key will throw as soon as
 * its schema is touched. This distinguishes the two without needing any
 * out-of-band flag.
 */
function isPlaintextDatabase(dbPath) {
  let probe;
  try {
    probe = new Database(dbPath, { readonly: true });
    // sqlite_master is always present on a real, readable plaintext schema.
    probe.prepare("SELECT name FROM sqlite_master LIMIT 1").get();
    return true;
  } catch {
    return false;
  } finally {
    try { probe?.close(); } catch { /* already closed or never opened */ }
  }
}

/**
 * Encrypts an existing plaintext database file in place using the
 * documented db.rekey(Buffer) API (wraps sqlite3_rekey()).
 */
function encryptExistingDatabase(dbPath, keyBuffer) {
  const db = new Database(dbPath);
  try {
    db.rekey(keyBuffer);
  } finally {
    db.close();
  }
}

module.exports = { openEncryptedDatabase };
