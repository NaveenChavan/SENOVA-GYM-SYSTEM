const { test } = require("node:test");
const assert = require("node:assert/strict");
const { memberStatus } = require("../shared/dates.js");
const { runMigrations } = require("../backend/migrations/index.js");
const ledger = require("../backend/ledger.js");
const { makeTempDb, insertMember } = require("./helpers.js");

const members = () => require("../backend/members.js");

function fixture(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { amountPending: 400, expiryDate: "2025-06-15" });
  return { db, member };
}

test("shared status expires the day after expiry and gives frozen status priority", () => {
  assert.equal(memberStatus({ status: "Active", expiryDate: "2025-06-12" }, "2025-06-12"), "Active");
  assert.equal(memberStatus({ status: "Active", expiryDate: "2025-06-12" }, "2025-06-13"), "Expired");
  assert.equal(memberStatus({ status: "Frozen", expiryDate: "2025-06-12" }, "2025-06-13"), "Frozen");
  assert.equal(memberStatus({ status: "Active", expiryDate: null }, "2025-06-13"), "Active");
});

test("freeze extends expiry by ten calendar days, and retries do not extend it again", (t) => {
  const { db, member } = fixture(t);
  const row = () => db.prepare("SELECT status, expiryDate, frozenOn FROM members").get();
  assert.equal(members().setMemberFrozen(db, member.id, true, "2025-06-01"), true);
  assert.equal(members().setMemberFrozen(db, member.id, true, "2025-06-02"), false);
  assert.deepEqual(row(), { status: "Frozen", expiryDate: "2025-06-15", frozenOn: "2025-06-01" });
  assert.throws(() => members().setMemberFrozen(db, member.id, false, "2025-05-30"), /date/i);
  assert.equal(members().setMemberFrozen(db, member.id, false, "2025-06-11"), true);
  assert.equal(members().setMemberFrozen(db, member.id, false, "2025-06-12"), false);
  assert.deepEqual(row(), { status: "Active", expiryDate: "2025-06-25", frozenOn: null });
  assert.deepEqual(db.prepare("SELECT action FROM audit_log ORDER BY id").pluck().all(), ["member.freeze", "member.unfreeze"]);
});

test("profile edit strips money and audits tracked changes; lifecycle changes use the dedicated action", (t) => {
  const { db, member } = fixture(t);
  const edit = { ...member, age: null, sex: "", assignedTrainerId: "None" };
  assert.throws(() => members().updateMember(db, { ...edit, status: "Frozen" }), /freeze/i);
  members().updateMember(db, { ...edit, name: "Renamed" });
  assert.equal(db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
  members().updateMember(db, { ...edit, expiryDate: "2025-07-01", amountPaid: 0, amountPending: 0 });
  assert.deepEqual(db.prepare("SELECT amountPaid, amountPending FROM members").get(), { amountPaid: 1000, amountPending: 400 });
  const audit = db.prepare("SELECT action, beforeJson, afterJson FROM audit_log").get();
  assert.equal(audit.action, "member.update");
  assert.equal(JSON.parse(audit.beforeJson).expiryDate, "2025-06-15");
  assert.equal(JSON.parse(audit.afterJson).expiryDate, "2025-07-01");
});

test("deletion audits the before-state without face data and preserves ledger history", (t) => {
  const { db, member } = fixture(t);
  ledger.recordRegistrationPayment(db, member, member.id, "2025-01-01");
  db.prepare("UPDATE members SET photo = ?, faceDescriptor = ? WHERE id = ?").run("synthetic-photo", "synthetic-descriptor", member.id);
  assert.equal(members().deleteMember(db, member.id), true);
  assert.equal(members().deleteMember(db, member.id), false);
  assert.equal(ledger.totalRevenue(db), 1000);
  const audit = db.prepare("SELECT action, beforeJson FROM audit_log").get();
  assert.equal(audit.action, "member.delete");
  const before = JSON.parse(audit.beforeJson);
  assert.equal(before.amountPending, 400);
  assert.equal(Object.hasOwn(before, "photo"), false);
  assert.equal(Object.hasOwn(before, "faceDescriptor"), false);
  assert.equal(Object.hasOwn(before, "phone"), false);
});

test("an unconsented photo retake leaves existing member data and consent unchanged", (t) => {
  const { db, member } = fixture(t);
  db.prepare("UPDATE members SET photo = 'old-photo', consentAt = '2025-01-01T00:00:00.000Z', consentVersion = 'fixture' WHERE id = ?").run(member.id);
  const edit = { ...member, age: null, sex: "", assignedTrainerId: "None", photoChanged: true, photo: "replacement-photo" };
  assert.throws(() => members().updateMember(db, edit), /consent/i);
  assert.deepEqual(db.prepare("SELECT photo, consentAt, consentVersion FROM members WHERE id = ?").get(member.id), {
    photo: "old-photo", consentAt: "2025-01-01T00:00:00.000Z", consentVersion: "fixture",
  });
});
