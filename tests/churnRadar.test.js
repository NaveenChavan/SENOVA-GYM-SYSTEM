const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");

const today = "2026-12-07";
const row = { memberSince: "2026-10-01", expiryDate: "2027-01-01", status: "Active",
  lastVisit: "2026-12-07", recentWeek: 6, previousFourWeeks: 40, recentTwoWeeks: 8 };

test("flags a full seven-day gap and a weekly drop of at least 50 percent", () => {
  const { churnReasons } = require("../backend/churnRadar.js");
  assert.deepEqual(churnReasons({ ...row, lastVisit: "2026-11-30", recentWeek: 5 }, today), ["no-visit", "visits-down"]);
  assert.deepEqual(churnReasons({ ...row, lastVisit: "2026-12-01" }, today), []);
  assert.deepEqual(churnReasons({ ...row, memberSince: "2026-12-05", lastVisit: null, previousFourWeeks: 0 }, today), []);
});

test("flags expiry within ten days only below two recent visits and excludes inactive rows", () => {
  const { churnReasons } = require("../backend/churnRadar.js");
  assert.deepEqual(churnReasons({ ...row, expiryDate: "2026-12-17", recentTwoWeeks: 1 }, today), ["expiring"]);
  assert.deepEqual(churnReasons({ ...row, expiryDate: "2026-12-18", recentTwoWeeks: 1 }, today), []);
  assert.deepEqual(churnReasons({ ...row, expiryDate: "2026-12-17", recentTwoWeeks: 2 }, today), []);
  for (const member of [{ ...row, expiryDate: "2026-12-06" }, { ...row, status: "Frozen" }]) {
    assert.deepEqual(churnReasons({ ...member, lastVisit: null }, today), []);
  }
});

test("report uses attendance date windows, ignores future visits, and omits phone and face data", (t) => {
  const { readChurnRadar } = require("../backend/churnRadar.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { joinDate: "2026-10-01", expiryDate: "2026-12-17" });
  const visit = db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, '10:00', ?)");
  for (const date of ["2026-11-24", "2026-11-24", "2026-11-23", "2026-12-08"]) visit.run(member.id, member.name, member.phone, date);
  const rows = readChurnRadar(db, today);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lastVisit, "2026-11-24");
  assert.equal(rows[0].recentTwoWeeks, 1);
  assert.deepEqual(rows[0].reasons, ["no-visit", "visits-down", "expiring"]);
  assert.equal(Object.hasOwn(rows[0], "phone"), false);
  assert.equal(Object.hasOwn(rows[0], "faceDescriptor"), false);
});
