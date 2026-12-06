const { addDays, daysBetween, isDateStr, memberStatus } = require("../shared/dates.js");

function churnReasons(member, today) {
  if (memberStatus(member, today) !== "Active" || !isDateStr(member.expiryDate)) return [];
  const reasons = [];
  const lastSeen = [member.lastVisit, member.memberSince].filter(isDateStr).sort().at(-1);
  if (lastSeen && daysBetween(lastSeen, today) >= 7) reasons.push("no-visit");
  if (member.previousFourWeeks > 0 && member.recentWeek * 8 <= member.previousFourWeeks) reasons.push("visits-down");
  if (daysBetween(today, member.expiryDate) <= 10 && member.recentTwoWeeks < 2) reasons.push("expiring");
  return reasons;
}

function readChurnRadar(db, today) {
  const rows = db.prepare(`
    WITH visits AS (
      SELECT memberId, MAX(date) AS lastVisit,
        COUNT(DISTINCT CASE WHEN date >= @week THEN date END) AS recentWeek,
        COUNT(DISTINCT CASE WHEN date >= @prior AND date < @week THEN date END) AS previousFourWeeks,
        COUNT(DISTINCT CASE WHEN date >= @fortnight THEN date END) AS recentTwoWeeks
      FROM attendance WHERE date <= @today GROUP BY memberId
    )
    SELECT m.id, m.name, m.expiryDate, m.status, m.remindersEnabled,
      COALESCE(m.memberSince, m.joinDate) AS memberSince, v.lastVisit,
      COALESCE(v.recentWeek, 0) AS recentWeek,
      COALESCE(v.previousFourWeeks, 0) AS previousFourWeeks,
      COALESCE(v.recentTwoWeeks, 0) AS recentTwoWeeks
    FROM members m LEFT JOIN visits v ON v.memberId = m.id
    WHERE m.expiryDate >= @today ORDER BY m.expiryDate, m.id
  `).all({ today, week: addDays(today, -6), prior: addDays(today, -34), fortnight: addDays(today, -13) });
  return rows.map((member) => ({ ...member, reasons: churnReasons(member, today) })).filter(({ reasons }) => reasons.length);
}

module.exports = { churnReasons, readChurnRadar };
