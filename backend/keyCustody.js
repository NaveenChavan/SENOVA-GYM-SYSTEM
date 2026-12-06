/** D-32 startup policy. The database opener confirms the key a file accepts. */
function decideKeyMode({ isPackaged, safeStorageAvailable, hasKeyFile, hasDb }) {
  if (safeStorageAvailable) {
    return { mode: "os", reason: hasDb && !hasKeyFile ? "upgrade-needed" : "os-storage-available" };
  }
  if (!isPackaged) return { mode: "fallback-dev", reason: "development-without-os-storage" };
  if (hasDb) return { mode: "fallback-existing", reason: "existing-database-without-os-storage" };
  return { mode: "blocked", reason: "new-packaged-database-requires-os-storage" };
}

module.exports = { decideKeyMode };
