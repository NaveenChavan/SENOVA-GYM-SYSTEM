const { appendAudit } = require("../audit.js");
const { isDateStr, localDateStr } = require("../../shared/dates.js");

function up(db, { now }) {
  db.exec(`ALTER TABLE members ADD COLUMN memberSince TEXT;
    ALTER TABLE members ADD COLUMN cycleStart TEXT;
    ALTER TABLE members ADD COLUMN frozenOn TEXT;
    ALTER TABLE members ADD COLUMN consentAt TEXT;
    ALTER TABLE members ADD COLUMN consentVersion TEXT;`);

  const members = db.prepare(`SELECT m.id, m.joinDate, m.status,
    (SELECT MIN(p.paidOn) FROM payments p WHERE p.memberId = m.id
      AND p.paidOn GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]') AS earliestPayment
    FROM members m`).all();
  const update = db.prepare("UPDATE members SET memberSince = ?, cycleStart = ?, frozenOn = ? WHERE id = ?");
  const today = localDateStr(now);
  for (const member of members) {
    // Earlier renewals overwrote joinDate. Use the earliest date we can substantiate.
    const cycleStart = isDateStr(member.joinDate) ? member.joinDate : null;
    const memberSince = [cycleStart, member.earliestPayment].filter(isDateStr).sort()[0] ?? null;
    const frozenOn = member.status === "Frozen" ? today : null;
    update.run(memberSince, cycleStart, frozenOn, member.id);
    if (frozenOn) {
      appendAudit(db, {
        action: "freeze.backfill", entityType: "member", entityId: member.id,
        before: { frozenOn: null }, after: { frozenOn }, at: now.toISOString(),
        reason: "The original freeze date was not recorded.",
      });
    }
  }
}

module.exports = { version: 3, name: "member_lifecycle", up };
