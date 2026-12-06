const { appendAudit } = require("./audit.js");

const ERASED_NAME = "Former member";

function eraseMember(db, memberId, actorRole) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) throw new Error("Invalid member.");
  return db.transaction(() => {
    const member = db.prepare("SELECT id FROM members WHERE id = ?").get(memberId);
    if (!member) return false;
    const triggerSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger'
      AND name = 'pay_no_update' AND tbl_name = 'payments'`).pluck().get();
    if (!triggerSql) throw new Error("Payment history protection is missing. Contact support before erasing this member.");

    // D-28 permits only this member-name change. The write transaction keeps
    // the trigger and all data changes atomic, including on failure.
    db.exec("DROP TRIGGER pay_no_update");
    db.prepare("UPDATE payments SET memberName = ? WHERE memberId = ?").run(ERASED_NAME, memberId);
    db.exec(triggerSql);
    db.prepare("UPDATE attendance SET memberName = ?, phone = '' WHERE memberId = ?").run(ERASED_NAME, memberId);
    db.prepare(`UPDATE message_log SET memberName = NULL, phone = NULL, body = NULL, error = NULL,
      status = CASE WHEN status = 'queued' THEN 'erased' ELSE status END WHERE memberId = ?`).run(memberId);
    db.prepare("DELETE FROM reminder_log WHERE memberId = ?").run(memberId);
    db.prepare("DELETE FROM enquiries WHERE convertedMemberId = ?").run(memberId);
    db.prepare("DELETE FROM measurements WHERE memberId = ?").run(memberId);
    db.prepare("DELETE FROM members WHERE id = ?").run(memberId);
    appendAudit(db, { action: "member.erase", entityType: "member", entityId: memberId, actorRole });
    return true;
  }).immediate();
}

module.exports = { eraseMember };
