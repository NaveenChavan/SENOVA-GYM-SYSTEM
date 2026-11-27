const { test } = require("node:test");
const assert = require("node:assert/strict");
const { localDateStr, addDays, daysBetween, isExpired, daysRemaining, isDateStr } = require("../shared/dates.js");
const { parseAmount } = require("../shared/money.js");

test("localDateStr uses local calendar fields", () => {
  assert.equal(localDateStr(new Date(2025, 0, 5, 23, 59)), "2025-01-05");
  assert.equal(localDateStr(new Date(2025, 11, 31, 0, 0)), "2025-12-31");
});

test("addDays handles month, year and leap-year boundaries and negative n", () => {
  assert.equal(addDays("2025-01-01", 30), "2025-01-31");
  assert.equal(addDays("2025-01-31", 1), "2025-02-01");
  assert.equal(addDays("2025-12-31", 1), "2026-01-01");
  assert.equal(addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addDays("2025-03-01", -1), "2025-02-28");
  assert.equal(addDays("2025-01-01", 365), "2026-01-01");
  assert.throws(() => addDays("01/01/2025", 1));
});

test("daysBetween is a whole-day difference", () => {
  assert.equal(daysBetween("2025-01-01", "2025-01-31"), 30);
  assert.equal(daysBetween("2025-01-31", "2025-01-01"), -30);
  assert.equal(daysBetween("2025-03-29", "2025-03-30"), 1);
});

test("isExpired: valid through the expiry date, expired the day after", () => {
  assert.equal(isExpired("2025-01-31", "2025-01-30"), false);
  assert.equal(isExpired("2025-01-31", "2025-01-31"), false);
  assert.equal(isExpired("2025-01-31", "2025-02-01"), true);
  assert.equal(isExpired("", "2025-02-01"), false);
  assert.equal(isExpired(null, "2025-02-01"), false);
});

test("daysRemaining is 0 on the last valid day and negative after", () => {
  assert.equal(daysRemaining("2025-01-31", "2025-01-31"), 0);
  assert.equal(daysRemaining("2025-01-31", "2025-01-30"), 1);
  assert.equal(daysRemaining("2025-01-31", "2025-02-02"), -2);
  assert.equal(daysRemaining(undefined, "2025-02-02"), null);
});

test("isDateStr", () => {
  assert.equal(isDateStr("2025-01-31"), true);
  assert.equal(isDateStr("2025-1-3"), false);
  assert.equal(isDateStr(20250131), false);
});

test("parseAmount accepts blanks as 0 and rejects negatives / non-finite", () => {
  assert.equal(parseAmount(""), 0);
  assert.equal(parseAmount(undefined), 0);
  assert.equal(parseAmount("1500"), 1500);
  assert.equal(parseAmount("10.456"), 10.46);
  assert.equal(parseAmount(-1), null);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount(Infinity), null);
  assert.equal(parseAmount(NaN), null);
});
