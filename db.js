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
 * KEY: sourced from crypto.js's getOrCreateKey(), which is itself backed by
 * Electron's safeStorage (OS credential store) — see crypto.js's module doc.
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
const { getOrCreateKey } = require("./crypto.js");

/**
 * Opens (and if necessary, one-time-encrypts) the database file at dbPath.
 * Returns a ready-to-use better-sqlite3 Database instance with the cipher
 * key already applied.
 */
function openEncryptedDatabase(dbPath) {
  const keyBuffer = getOrCreateKey();
  const fileExisted = fs.existsSync(dbPath);

  if (fileExisted && isPlaintextDatabase(dbPath)) {
    console.log("[db] Existing plaintext gym.db detected — encrypting in place (one-time)...");
    encryptExistingDatabase(dbPath, keyBuffer);
    console.log("[db] Encryption complete.");
  }

  const db = new Database(dbPath);
  db.key(keyBuffer);

  // Prove the key actually works (and that this is a real cipher DB, not a
  // silently-unencrypted fallback) by touching the schema — an invalid key
  // against an encrypted file throws here, not later on first real query.
  db.pragma("schema_version");

  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  return db;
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
