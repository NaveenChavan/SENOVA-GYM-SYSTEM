/** Append within the transaction that performs the audited change (D-03). */
function appendAudit(db, {
  action, entityType = null, entityId = null, before = null, after = null,
  reason = null, actorRole = "unassigned", at = new Date().toISOString(),
}) {
  db.prepare(`INSERT INTO audit_log (at, actorRole, action, entityType, entityId, beforeJson, afterJson, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(at, actorRole, action, entityType, entityId, before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after), reason);
}

module.exports = { appendAudit };
