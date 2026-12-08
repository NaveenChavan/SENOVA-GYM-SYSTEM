const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { readAttendancePage, readAttendanceExport } = require("../backend/attendanceReport.js");
const { pageRange } = require("../shared/pagination.js");

test("page limits clamp after filtering or deletion", () => {
  assert.deepEqual(pageRange(0, 99), { page: 1, pages: 1, start: 0, end: 0, total: 0 });
  assert.deepEqual(pageRange(53, 99), { page: 2, pages: 2, start: 50, end: 53, total: 53 });
  assert.equal(pageRange(120, -2).page, 1);
  assert.equal(pageRange(120, "2").page, 1);
});

test("attendance pages order rows stably and leave summaries and exports scoped to the full range", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const add = db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (1, ?, '9000000001', ?, ?)");
  db.transaction(() => {
    for (let row = 1; row <= 53; row += 1) add.run(`Member ${row}`, row <= 48 ? "08:15" : "Unknown", row <= 3 ? "2026-12-07" : "2026-12-08");
    add.run("Outside range", "10:00", "2026-12-09");
  })();
  const range = { startDate: "2026-12-07", endDate: "2026-12-08" };
  const first = readAttendancePage(db, range);
  assert.equal(first.data.length, 50);
  assert.equal(first.data[0].id, 53);
  assert.equal(first.summary.total, 53);
  assert.deepEqual(first.summary.days, [{ date: "2026-12-08", count: 50 }, { date: "2026-12-07", count: 3 }]);
  assert.equal(first.summary.hours.counts[8], 48);
  assert.equal(first.summary.hours.unknown, 5);
  const last = readAttendancePage(db, { ...range, page: 2, includeSummary: false });
  assert.deepEqual(last.data.map(({ id }) => id), [3, 2, 1]);
  assert.equal(last.summary, undefined);
  const exported = readAttendanceExport(db, range);
  assert.equal(exported.length, 53);
  assert.deepEqual(exported[0], ["2026-12-08", "Member 53", "9000000001", "Unknown"]);
  assert.throws(() => readAttendanceExport(db, { ...range, endDate: "2026-13-01" }), /valid attendance date range/);
});
