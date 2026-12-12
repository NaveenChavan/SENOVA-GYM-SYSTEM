/**
 * Date helpers shared by the renderer and the main process.
 *
 * Rule: a member is valid THROUGH the expiry date. Dates without a time
 * ("YYYY-MM-DD") are compared as strings, never as Date objects, because
 * `new Date("2025-01-31")` is parsed as UTC midnight and breaks in IST.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad(n) {
  return String(n).padStart(2, "0");
}

/** Local calendar date of `d` (default: now) as YYYY-MM-DD. */
export function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isDateStr(value) {
  return typeof value === "string" && DATE_RE.test(value);
}

// Date.UTC arithmetic on the calendar fields: no timezone or DST involved.
function toUtcMs(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Adds `n` days (may be negative) to a YYYY-MM-DD string. */
export function addDays(dateStr, n) {
  if (!isDateStr(dateStr)) throw new Error(`Invalid date: ${dateStr}`);
  const d = new Date(toUtcMs(dateStr) + n * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Whole days from `fromStr` to `toStr` (positive when `toStr` is later). */
export function daysBetween(fromStr, toStr) {
  return Math.round((toUtcMs(toStr) - toUtcMs(fromStr)) / MS_PER_DAY);
}

/** True when the membership has lapsed. The expiry date itself is still valid. */
export function isExpired(expiryStr, todayStr) {
  if (!isDateStr(expiryStr)) return false;
  return todayStr > expiryStr;
}

export function memberStatus(member, today = localDateStr()) {
  if (member.status === "Frozen") return "Frozen";
  if (member.member_type === "trainer" && isDateStr(member.joinDate) && member.joinDate > today) return "Scheduled";
  return isExpired(member.expiryDate, today) ? "Expired" : "Active";
}

/** Days left through the expiry date: 0 on the last valid day, negative once expired. */
export function daysRemaining(expiryStr, todayStr) {
  if (!isDateStr(expiryStr)) return null;
  return daysBetween(todayStr, expiryStr);
}
