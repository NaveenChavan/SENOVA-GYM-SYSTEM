const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations, DEFAULT_MIGRATIONS } = require("../backend/migrations");
const { createTrainerMembership } = require("../backend/trainerMemberships.js");
const { recordAttendance } = require("../backend/attendance.js");
const { collectDues, correctPending, renewMember } = require("../backend/ledger.js");

test("trainer memberships share the member and attendance tables with no monetary activity", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  db.pragma("foreign_keys = ON");
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 12) });
  const member = insertMember(db, { phone: "9000000022" });
  const trainerId = db.prepare("INSERT INTO trainers (name, phone) VALUES ('Trainer Demo', '9000000022')").run().lastInsertRowid;
  runMigrations(db);
  const options = { trainerId, plan: "Staff", startDate: "2026-12-12", endDate: "" };
  const id = createTrainerMembership(db, options, [], "owner");
  assert.equal(db.prepare("SELECT member_type FROM members WHERE id=?").pluck().get(member.id), "member");
  assert.deepEqual(db.prepare("SELECT name, phone, member_type, trainerId, expiryDate, amountPaid, amountPending, remindersEnabled FROM members WHERE id=?").get(id), {
    name: "Trainer Demo", phone: "9000000022", member_type: "trainer", trainerId, expiryDate: null,
    amountPaid: 0, amountPending: 0, remindersEnabled: 0,
  });
  assert.throws(() => createTrainerMembership(db, options, [], "owner"), /already/i);
  assert.throws(() => collectDues(db, { memberId: id, amount: 50, mode: "Cash" }, "2026-12-12"), /trainer/i);
  assert.throws(() => correctPending(db, { memberId: id, pending: 50, reason: "fixture" }, "owner"), /trainer/i);
  assert.throws(() => renewMember(db, { id, plan: "Monthly", expiryDate: "2027-01-01", amountPaid: 50 }, "2026-12-12"), /trainer/i);
  assert.equal(db.prepare("SELECT COUNT(*) FROM payments").pluck().get(), 0);
  assert.equal(recordAttendance(db, { memberId: id, source: "phone", now: new Date(2026, 11, 12) }).success, true);
  db.prepare("DELETE FROM trainers WHERE id=?").run(trainerId);
  assert.equal(db.prepare("SELECT trainerId FROM members WHERE id=?").pluck().get(id), null);
  assert.equal(db.prepare("SELECT COUNT(*) FROM attendance WHERE memberId=?").pluck().get(id), 1);
});

test("a future staff membership cannot check in before its start date", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const trainerId = db.prepare("INSERT INTO trainers (name, phone) VALUES ('Fixture Trainer', '9000000022')").run().lastInsertRowid;
  assert.throws(() => createTrainerMembership(db, { trainerId, plan: "Staff", startDate: "2026-12-17", endDate: "2026-12-16" }, [], "owner"), /end date/i);
  const id = createTrainerMembership(db, { trainerId, plan: "Staff", startDate: "2026-12-17" }, [], "owner");
  assert.equal(recordAttendance(db, { memberId: id, source: "phone", now: new Date(2026, 11, 12) }).success, false);
});
