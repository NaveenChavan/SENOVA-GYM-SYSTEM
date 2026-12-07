const { appendAudit } = require("./audit.js");

function readBackupHealth(db) {
  const value = db.prepare("SELECT value FROM app_state WHERE key = 'localBackupHealth'").pluck().get();
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function recordBackupHealth(db, { kind, verified, verificationFailed = false, actorRole, at = new Date() }) {
  db.transaction(() => {
    const previous = readBackupHealth(db);
    const attemptedAt = at.toISOString();
    const status = {
      result: verified ? "verified" : "failed", kind, attemptedAt,
      verifiedAt: verified ? attemptedAt : previous?.verifiedAt ?? null,
    };
    db.prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES ('localBackupHealth', ?)").run(JSON.stringify(status));
    if (!verified) {
      appendAudit(db, {
        action: verificationFailed ? "backup.verifyFailed" : "backup.failed", entityType: "backup",
        after: { kind }, actorRole, at: attemptedAt,
        reason: verificationFailed ? "The output did not pass backup verification." : "The local backup could not be completed.",
      });
    }
  }).immediate();
}

module.exports = { readBackupHealth, recordBackupHealth };
