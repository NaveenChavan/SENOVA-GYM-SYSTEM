const { escapeHtml } = require("../shared/html.js");

function readMemberExport(db, memberId, now = new Date()) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) throw new Error("Invalid member.");
  return db.transaction(() => {
    const member = db.prepare("SELECT * FROM members WHERE id = ?").get(memberId);
    if (!member) throw new Error("Member not found.");
    return {
      exportedAt: now.toISOString(),
      member,
      attendance: db.prepare("SELECT * FROM attendance WHERE memberId = ? ORDER BY date, id").all(memberId),
      payments: db.prepare("SELECT * FROM payments WHERE memberId = ? ORDER BY paidOn, id").all(memberId),
      messages: db.prepare("SELECT * FROM message_log WHERE memberId = ? ORDER BY id").all(memberId),
      reminders: db.prepare("SELECT * FROM reminder_log WHERE memberId = ? ORDER BY id").all(memberId),
      enquiries: db.prepare("SELECT * FROM enquiries WHERE convertedMemberId = ? ORDER BY id").all(memberId),
      diet: {
        localEntries: db.prepare("SELECT * FROM diet_local_entries WHERE member_id=?").all(memberId),
        progress: db.prepare("SELECT * FROM diet_progress WHERE member_id=? ORDER BY taken_on,id").all(memberId),
        supplements: db.prepare("SELECT * FROM diet_supplements WHERE member_id=?").all(memberId),
        receipts: db.prepare("SELECT * FROM (SELECT * FROM diet_consent_receipts UNION ALL SELECT * FROM diet_staff_withdrawals) WHERE member_id=? ORDER BY version").all(memberId),
        intakeCheckpoints: db.prepare("SELECT * FROM diet_intake_checkpoints WHERE member_id=?").all(memberId),
        reviews: db.prepare("SELECT * FROM diet_plan_reviews WHERE member_id=?").all(memberId),
        approvals: db.prepare("SELECT * FROM diet_approval_receipts WHERE member_id=?").all(memberId),
        pdfExports: db.prepare("SELECT * FROM diet_pdf_exports WHERE member_id=?").all(memberId),
        revisions: db.prepare("SELECT * FROM diet_plan_revisions WHERE member_id=? ORDER BY plan_id, revision").all(memberId),
      },
      measurements: db.prepare("SELECT * FROM measurements WHERE memberId = ? ORDER BY takenOn, id").all(memberId),
      audit: db.prepare("SELECT * FROM audit_log WHERE entityType = 'member' AND entityId = ? ORDER BY id").all(String(memberId)),
    };
  })();
}

function memberExportHtml(data) {
  const { photo, faceDescriptor, ...profile } = data.member;
  const sections = [["Member details", profile], ["Attendance", data.attendance], ["Payments", data.payments],
    ["Messages", data.messages], ["Reminders", data.reminders], ["Enquiries", data.enquiries || []],
    ["Measurements", data.measurements || []], ["Audit history", data.audit], ["Diet plans", data.diet || {}]];
  const content = sections.map(([label, records]) => `<section><h2>${label}</h2>
    <pre>${escapeHtml(JSON.stringify(records, null, 2))}</pre></section>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>body{font:11pt sans-serif;margin:24px;color:#101828}h1{font-size:20pt}h2{font-size:13pt;break-after:avoid}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:9pt}</style>
    </head><body><h1>Member data export</h1><p>Exported ${escapeHtml(data.exportedAt)}</p>
    ${(photo || faceDescriptor) ? "<p>The JSON export includes the photo and face-matching measurements when available.</p>" : ""}
    ${content}</body></html>`;
}

module.exports = { readMemberExport, memberExportHtml };
