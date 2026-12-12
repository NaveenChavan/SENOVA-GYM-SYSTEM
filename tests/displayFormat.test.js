const assert = require("node:assert/strict");
const { test } = require("node:test");
const { formatDate, formatDateTime, formatMoney, formatMonth, formatTime } = require("../src/utils/displayFormat.js");

test("calendar display keeps date-only values and treats invalid dates as missing", () => {
  assert.equal(formatDate("2027-01-04"), "4 Jan 2027");
  assert.equal(formatDate("2027-02-30"), "—");
  assert.equal(formatDate(null), "—");
  assert.equal(formatMonth("2027-01"), "Jan 2027");
  assert.equal(formatMonth("2027-13"), "—");
});

test("date and time display accepts recorded local clocks and timestamp values", () => {
  assert.equal(formatDateTime("2026-12-05", "14:55"), "5 Dec 2026, 2:55 pm");
  assert.equal(formatTime("00:00"), "12:00 am");
  assert.equal(formatTime("1:15 PM"), "1:15 pm");
  const instant = new Date(2026, 11, 5, 14, 55);
  assert.equal(formatDateTime(instant.toISOString()), "5 Dec 2026, 2:55 pm");
});

test("rupee display groups Indian numbers and shows paise only when non-zero", () => {
  assert.equal(formatMoney(3000), "₹3,000");
  assert.equal(formatMoney("7452.5"), "₹7,452.50");
  assert.equal(formatMoney(-123456), "-₹1,23,456");
  assert.equal(formatMoney("not available"), "—");
});
