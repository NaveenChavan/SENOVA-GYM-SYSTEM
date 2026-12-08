const { addDays, isDateStr } = require("../shared/dates.js");
const { localAttendanceTime, summarizeAttendanceHours } = require("../shared/attendanceHours.js");
const { PAGE_SIZE, pageRange } = require("../shared/pagination.js");

const BY_RANGE = "FROM attendance WHERE date BETWEEN ? AND ?";
const ORDER = "ORDER BY date DESC, id DESC";

function dates({ startDate, endDate } = {}) {
  if (![startDate, endDate].every((date) => isDateStr(date) && addDays(date, 0) === date) || startDate > endDate) {
    throw new Error("Choose a valid attendance date range.");
  }
  return [startDate, endDate];
}

function readAttendancePage(db, options) {
  const [startDate, endDate] = dates(options);
  const params = [startDate, endDate];
  let summary;
  if (options?.includeSummary !== false) {
    const days = db.prepare(`SELECT date, COUNT(*) AS count ${BY_RANGE} GROUP BY date ORDER BY date DESC`).all(...params);
    const timeGroups = db.prepare(`SELECT checkInTime, COUNT(*) AS count ${BY_RANGE} GROUP BY checkInTime`).iterate(...params);
    summary = { days, total: days.reduce((total, day) => total + day.count, 0), hours: summarizeAttendanceHours(timeGroups) };
  }
  const total = summary?.total ?? db.prepare(`SELECT COUNT(*) ${BY_RANGE}`).pluck().get(...params);
  const pagination = pageRange(total, options?.page);
  const data = db.prepare(`SELECT id, date, memberName, phone, checkInTime ${BY_RANGE} ${ORDER} LIMIT ? OFFSET ?`)
    .all(...params, PAGE_SIZE, pagination.start);
  return { data, range: { startDate, endDate }, pagination, summary };
}

function readAttendanceExport(db, range) {
  return db.prepare(`SELECT date, memberName, phone, checkInTime ${BY_RANGE} ${ORDER}`).all(...dates(range))
    .map(({ date, memberName, phone, checkInTime }) => [date, memberName, phone, localAttendanceTime(checkInTime) || "Unknown"]);
}

module.exports = { readAttendancePage, readAttendanceExport };
