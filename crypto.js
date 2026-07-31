/**
 * crypto.js — encryption key management for the whole-database SQLCipher
 * encryption used by db.js.
 *
 * This used to also provide field-level AES-256-GCM encrypt/decrypt and an
 * HMAC lookup hash for individual sensitive columns (phone/notes) on top of
 * a plain sqlite3 database. That layer has been removed: the whole gym.db
 * file is now opened through better-sqlite3-multiple-ciphers with
 * PRAGMA key/cipher set, so every byte on disk — not just a few flagged
 * columns — is unreadable without the key. Keeping a second, redundant
 * application-level encryption layer on top of that would add complexity
 * (and a second key to manage) for no real security benefit, so this module
 * now does exactly one thing: produce/persist/retrieve the raw key used as
 * the database's cipher passphrase.
 *
 * KEY MANAGEMENT (unchanged from before):
 *   - A random 32-byte key is generated once per install.
 *   - It is immediately encrypted with Electron's `safeStorage` (OS-backed:
 *     DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux) and
 *     the encrypted blob is written to `enc.key` in app.getPath("userData")
 *     — the raw key itself is NEVER written to disk.
 *   - On every subsequent start, `enc.key` is decrypted via safeStorage back
 *     into the raw key, held ONLY in memory for the process lifetime.
 *   - If safeStorage.isEncryptionAvailable() is false (rare — some Linux
 *     setups without a keyring), fall back to deriving a key from a
 *     machine-specific value via scrypt. This is weaker (no OS-backed
 *     secret, and reproducible by anyone with the same machine/user), so a
 *     clear warning is logged.
 *
 * The raw key is exposed as a hex string (getDatabaseKeyHex) because
 * SQLCipher's `PRAGMA key = "x'<hex>'"` form takes a raw hex-encoded key
 * directly, avoiding any passphrase-to-key derivation (PBKDF2) step that a
 * plain string PRAGMA key would trigger — we already have a strong random
 * key, no need to stretch a password.
 */
const { app, safeStorage } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");

const KEY_FILE_NAME = "enc.key";
const FALLBACK_SALT = "senova-gym-system-fallback-salt-v1";

let cachedKey = null;

function deriveFallbackKey() {
  console.warn(
    "[crypto] safeStorage encryption is not available on this system — " +
      "falling back to a machine-derived key (weaker: not OS-secret-backed). " +
      "The database is only as safe as this machine's OS user account.",
  );
  return crypto.scryptSync(os.hostname() || "senova-fallback-host", FALLBACK_SALT, 32);
}

/**
 * Returns the raw 32-byte database cipher key as a Buffer, generating and
 * persisting an encrypted-at-rest copy on first run. Cached in memory after
 * the first call for the lifetime of the process.
 */
function getOrCreateKey() {
  if (cachedKey) return cachedKey;

  const keyPath = path.join(app.getPath("userData"), KEY_FILE_NAME);
  const encryptionAvailable = safeStorage.isEncryptionAvailable();

  if (fs.existsSync(keyPath)) {
    const stored = fs.readFileSync(keyPath);
    if (!encryptionAvailable) {
      // Fallback mode never wrote a safeStorage blob — it isn't persisted at
      // all (the derived key is reproducible from the machine), so ignore
      // any leftover file from a prior safeStorage-available run and re-derive.
      cachedKey = deriveFallbackKey();
      return cachedKey;
    }
    try {
      const decryptedBase64 = safeStorage.decryptString(stored);
      cachedKey = Buffer.from(decryptedBase64, "base64");
      return cachedKey;
    } catch (err) {
      console.error(
        "[crypto] Failed to decrypt enc.key via safeStorage — the OS " +
          "credential store may have changed (e.g. different Windows user, " +
          "restored profile). The database cannot be opened without this key.",
        err.message,
      );
      throw new Error(
        "Could not unlock the local database encryption key. This can happen " +
          "if the app's data folder was moved to a different machine/user account.",
      );
    }
  }

  // First run: generate and persist.
  const rawKey = crypto.randomBytes(32);
  if (encryptionAvailable) {
    const encryptedBlob = safeStorage.encryptString(rawKey.toString("base64"));
    fs.writeFileSync(keyPath, encryptedBlob);
    cachedKey = rawKey;
  } else {
    // Nothing to persist safely — derive deterministically every time instead.
    cachedKey = deriveFallbackKey();
  }
  return cachedKey;
}

/**
 * Returns the raw database key as an uppercase hex string, for use with
 * SQLCipher's raw-key PRAGMA form: `PRAGMA key = "x'<hex>'"`.
 */
function getDatabaseKeyHex() {
  return getOrCreateKey().toString("hex");
}

module.exports = {
  getOrCreateKey,
  getDatabaseKeyHex,
};
