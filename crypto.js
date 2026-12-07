/** D-32 database key custody. The active key is kept in memory by the caller. */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { decideKeyMode } = require("./backend/keyCustody.js");

const FALLBACK_SALT = "senova-gym-system-fallback-salt-v1";
const KEY_WARNING = "Database protection is weaker on this PC. The fallback key does not provide reliable at-rest protection.";

class KeyStorageUnavailableError extends Error {
  constructor() {
    super("Windows could not provide protected storage for the database key. Sign in to a normal Windows user account and try again. Contact support if the app still cannot start.");
    this.name = "KeyStorageUnavailableError";
    this.code = "KEY_STORAGE_UNAVAILABLE";
  }
}

function inspectSafeStorage(safeStorage) {
  const available = safeStorage.isEncryptionAvailable();
  const basicText = available && safeStorage.getSelectedStorageBackend?.() === "basic_text";
  return { osProtected: available && !basicText, basicText };
}

function createKeyCustody({ app, safeStorage, warn = console.warn } = require("electron")) {
  if (!app.isReady()) throw new Error("Database key storage must be checked after Electron is ready.");
  const keyPath = path.join(app.getPath("userData"), "enc.key");
  const stagedPath = `${keyPath}.pending`;
  const { osProtected, basicText } = inspectSafeStorage(safeStorage);

  function readKey(file) {
    if (!fs.existsSync(file)) return null;
    const key = Buffer.from(safeStorage.decryptString(fs.readFileSync(file)), "base64");
    if (key.length !== 32) throw new Error("The stored database key is invalid.");
    return key;
  }

  return {
    decide(hasDb) {
      return decideKeyMode({ isPackaged: app.isPackaged, safeStorageAvailable: osProtected, hasKeyFile: fs.existsSync(keyPath), hasDb });
    },
    readOsKey: () => readKey(keyPath),
    readStagedKey: () => readKey(stagedPath),
    canReadLegacyKey: basicText,
    fallbackKey() {
      // Keep this derivation stable so existing fallback databases can open.
      return crypto.scryptSync(os.hostname() || "senova-fallback-host", FALLBACK_SALT, 32);
    },
    stageOsKey() {
      const key = crypto.randomBytes(32);
      const blob = safeStorage.encryptString(key.toString("base64"));
      // Keep the staged key recoverable before a rekeyed database is published.
      const draft = `${stagedPath}.tmp`;
      try {
        fs.writeFileSync(draft, blob, { mode: 0o600, flush: true });
        fs.renameSync(draft, stagedPath);
      } finally {
        fs.rmSync(draft, { force: true });
      }
      return key;
    },
    commitStagedKey: () => fs.renameSync(stagedPath, keyPath),
    warnFallback() { warn(KEY_WARNING); },
    warnUpgradeFailure() { warn("The database key upgrade could not finish. SENOVA Gym reopened the fallback database."); },
    discardStagedKey() { fs.rmSync(stagedPath, { force: true }); },
  };
}

module.exports = { createKeyCustody, KeyStorageUnavailableError, inspectSafeStorage };
