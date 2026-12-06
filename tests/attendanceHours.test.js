const { test } = require("node:test");
const assert = require("node:assert/strict");

test("hourly attendance groups ISO instants by local hour and accepts legacy clock values", () => {
  const { localAttendanceTime, summarizeAttendanceHours } = require("../shared/attendanceHours.js");
  const atSeven = new Date(2026, 11, 7, 7, 40).toISOString();
  const rows = [atSeven, "07:02", "7:12 AM", "12:15 AM", "7:00 PM", "19:00:55", "bad time", "25:01"]
    .map((checkInTime) => ({ checkInTime }));
  assert.equal(localAttendanceTime(atSeven), "07:40");
  assert.equal(localAttendanceTime("12:01 PM"), "12:01");
  const result = summarizeAttendanceHours(rows);
  assert.equal(result.counts[0], 1);
  assert.equal(result.counts[7], 3);
  assert.equal(result.counts[19], 2);
  assert.equal(result.unknown, 2);
  assert.equal(result.counts.reduce((sum, count) => sum + count, result.unknown), rows.length);
  assert.deepEqual(result.peakHours, [7]);
});

test("hourly reports keep tied hours and do not name a peak on empty days", () => {
  const { summarizeAttendanceHours } = require("../shared/attendanceHours.js");
  const report = summarizeAttendanceHours(["08:59", "16:02", "20:21"].map((checkInTime) => ({ checkInTime })));
  assert.deepEqual(report.peakHours, [8, 16, 20]);
  assert.deepEqual(summarizeAttendanceHours([]).peakHours, []);
});
