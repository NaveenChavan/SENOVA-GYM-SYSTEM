const { addDays, daysBetween, isDateStr } = require("../shared/dates.js");

function isCalendarDate(date) {
  return isDateStr(date) && addDays(date, 0) === date;
}

function duesAge(expiry, today) {
  if (!isCalendarDate(expiry)) return { days: null, band: "Unknown" };
  const days = Math.max(0, daysBetween(expiry, today));
  return { days, band: days <= 7 ? "0–7" : days <= 30 ? "8–30" : "31+" };
}

function readDailyClosing(db, date) {
  if (!isCalendarDate(date)) throw new Error("Choose a valid date for daily closing.");
  const groups = db.prepare(`SELECT CASE
    WHEN type = 'adjustment' THEN 'adjustments'
    WHEN LOWER(TRIM(mode)) = 'cash' THEN 'cash'
    WHEN LOWER(TRIM(mode)) IN ('upi', 'google pay', 'phonepe') THEN 'upi'
    ELSE 'other' END AS bucket, SUM(amount) AS total, COUNT(*) AS entries
    FROM payments WHERE paidOn = ? GROUP BY bucket`).all(date);
  const closing = { date, cash: 0, upi: 0, other: 0, collected: 0, adjustments: 0, net: 0, entries: 0 };
  for (const { bucket, total, entries } of groups) {
    closing[bucket] = total;
    closing.entries += entries;
  }
  closing.collected = closing.cash + closing.upi + closing.other;
  closing.net = closing.collected + closing.adjustments;
  for (const key of ["cash", "upi", "other", "collected", "adjustments", "net"]) {
    closing[key] = Number(closing[key].toFixed(2));
  }
  return closing;
}

module.exports = { duesAge, readDailyClosing };
