const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const Database = require("better-sqlite3-multiple-ciphers");
const { appendAudit } = require("./audit.js");
const { runMigrations } = require("./migrations/index.js");
const { snapshotDatabase } = require("./snapshot.js");

const { readCloudAccount } = require("./cloud/licenseRuntime.js");

const LOCAL_STATE_KEYS = ["license", "trialStart", "lastSeen", "roleLockout", "ownerDailySummary", "localBackupHealth", "offlineLease", "cloudFirstRunAt", "pinResetUsed", "cloudBackupEnabled", "cloudBackupHealth", "crashTelemetryInstallId"];

function totalChanges(db) {
  return db.prepare("SELECT total_changes()").pluck().get();
}

function createImportUndo(db, snapshotPath, dataVersion = db.pragma("data_version", { simple: true })) {
  return { db, snapshotPath, dataVersion, totalChanges: totalChanges(db) };
}

function assertImportUndo(db, undo) {
  if (db !== undo.db || totalChanges(db) !== undo.totalChanges
      || db.pragma("data_version", { simple: true }) !== undo.dataVersion) {
    throw new Error("The database changed since the import. Undo is no longer available.");
  }
}

function stageImportUndo(db, undo, workDir) {
  assertImportUndo(db, undo);
  const restoredPath = path.join(workDir, `import-undo-${randomUUID()}.db`);
  fs.copyFileSync(undo.snapshotPath, restoredPath, fs.constants.COPYFILE_EXCL);
  return restoredPath;
}

async function quiesceRestoreWriters({ stopReminders, stopAutoBackup, pauseOutbound, stopWhatsApp }) {
  stopReminders();
  stopAutoBackup();
  const results = await Promise.allSettled([pauseOutbound(), stopWhatsApp()]);
  const failure = results.find(({ status }) => status === "rejected");
  if (failure) throw failure.reason;
}

/** Finish a disposable, re-keyed candidate before committing it to the live path. */
function finalizeRestoreCandidate({ liveDb, restoredPath, databaseKey, actorRole }) {
  const priorState = liveDb.prepare("SELECT value FROM app_state WHERE key = ?").pluck();
  const localAccount = readCloudAccount(liveDb);
  const localUsers = liveDb.prepare("SELECT role, pinHash, salt, updatedAt FROM app_users").all();
  const candidate = new Database(restoredPath, { fileMustExist: true });
  const priorSchema = `${restoredPath}.pre-migration`;
  try {
    candidate.key(databaseKey);
    if (candidate.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("The selected backup failed its database integrity check.");
    runMigrations(candidate, { snapshot: () => snapshotDatabase(candidate, priorSchema) });
    for (const table of ["diet_supplements", "diet_consent_receipts", "diet_plans", "diet_plan_revisions"]) {
      if (candidate.pragma("foreign_key_check(" + table + ")").length) throw new Error("Invalid diet plan references in backup.");
    }
    candidate.transaction(() => {
      const remove = candidate.prepare("DELETE FROM app_state WHERE key = ?");
      const put = candidate.prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)");
      for (const key of LOCAL_STATE_KEYS) {
        const value = priorState.get(key);
        if (value === undefined) remove.run(key);
        else put.run(key, value);
      }
      candidate.prepare("DELETE FROM cloud_account").run();
      if (localAccount) {
        candidate.prepare("INSERT INTO cloud_account VALUES (1, @accountId, @email, @lastLeaseJson, @lastRefreshAt)").run(localAccount);
      }
      candidate.prepare("DELETE FROM app_users").run();
      const addUser = candidate.prepare("INSERT INTO app_users (role, pinHash, salt, updatedAt) VALUES (@role, @pinHash, @salt, @updatedAt)");
      for (const user of localUsers) addUser.run(user);
      appendAudit(candidate, { action: "backup.restore", entityType: "backup", actorRole });
    })();
    const checkpoint = candidate.pragma("wal_checkpoint(TRUNCATE)")[0];
    if (checkpoint?.busy) throw new Error("The restored database could not be checkpointed.");
  } finally {
    candidate.close();
    fs.rmSync(priorSchema, { force: true });
  }
}

module.exports = { quiesceRestoreWriters, finalizeRestoreCandidate, createImportUndo, assertImportUndo, stageImportUndo };
