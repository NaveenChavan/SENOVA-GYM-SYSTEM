/**
 * A0-T7: app data identity.
 *
 * Pure path helpers, no Electron dependency, so tests can use temp directories.
 * The pinned name must never change: gym.db, enc.key, logs and the WhatsApp
 * session all live under userData. Renaming or moving that folder orphans a
 * customer's data and the safeStorage-encrypted database key.
 */
const path = require("path");

const APP_DATA_DIR_NAME = "senova-gym";
const LEGACY_DATA_DIR_NAMES = ["frontend", "Electron", "SENOVA Gym", "senova-pos"];
const LEGACY_WARNING_KEY_PREFIX = "legacyDataWarningDismissed:";

function resolveUserDataDir(appDataDir) {
  return path.join(appDataDir, APP_DATA_DIR_NAME);
}

/**
 * Old Electron profiles are only interesting when they contain a real database.
 * `exists` is injected so tests do not touch the machine's real ~/.config.
 */
function findLegacyDataDirs(appDataDir, exists) {
  if (typeof exists !== "function") throw new TypeError("findLegacyDataDirs requires exists(path).");
  return LEGACY_DATA_DIR_NAMES.map((name) => path.join(appDataDir, name)).filter((dir) =>
    exists(path.join(dir, "gym.db")),
  );
}

function legacyWarningSettingKey(dirPath) {
  return `${LEGACY_WARNING_KEY_PREFIX}${dirPath}`;
}

/**
 * Returns the legacy folders that still need a warning. A current gym.db wins:
 * the owner is already using this profile, so nothing is orphaned and no
 * warning is shown. Dismissed paths are filtered out so each path warns once.
 */
function findLegacyDataDirsToWarn({
  appDataDir,
  userDataDir,
  exists,
  isDismissed = () => false,
  currentHadGymDb = exists(path.join(userDataDir, "gym.db")),
}) {
  if (typeof exists !== "function") {
    throw new TypeError("findLegacyDataDirsToWarn requires exists(path).");
  }
  if (currentHadGymDb) return [];
  return findLegacyDataDirs(appDataDir, exists).filter((dir) => !isDismissed(dir));
}

module.exports = {
  APP_DATA_DIR_NAME,
  LEGACY_DATA_DIR_NAMES,
  LEGACY_WARNING_KEY_PREFIX,
  resolveUserDataDir,
  findLegacyDataDirs,
  findLegacyDataDirsToWarn,
  legacyWarningSettingKey,
};
