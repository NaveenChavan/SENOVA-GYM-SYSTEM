const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { recordRegistrationPayment, totalRevenue } = require("../backend/ledger.js");
const { eraseMember } = require("../backend/memberPrivacy.js");
const { retryMessage } = require("../backend/messageLog.js");

function fixture(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { name: "Erase Fixture", phone: "9000000001" });
  const other = insertMember(db, { name: "Keep Fixture", phone: "9000000002" });
  for (const row of [member, other]) {
    recordRegistrationPayment(db, row, row.id, "2025-01-01");
    db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, '09:00', '2025-01-01')").run(row.id, row.name, row.phone);
    db.prepare("INSERT INTO message_log (memberId, memberName, phone, type, status, createdAt, body) VALUES (?, ?, ?, 'bill', 'queued', '2025-01-01', 'fixture body')").run(row.id, row.name, row.phone);
  }
  db.prepare("UPDATE members SET photo = ?, faceDescriptor = ? WHERE id = ?").run("synthetic-photo", "synthetic-descriptor", member.id);
  return { db, member, other };
}

test("member erasure removes identifying records and keeps immutable payment values and other members", (t) => {
  const { db, member, other } = fixture(t);
  const revenue = totalRevenue(db);
  assert.equal(eraseMember(db, member.id, "owner"), true);
  assert.equal(eraseMember(db, member.id, "owner"), false);
  assert.equal(db.prepare("SELECT id FROM members").pluck().get(), other.id);
  assert.equal(db.prepare("SELECT memberName FROM payments WHERE memberId = ?").pluck().get(member.id), "Former member");
  assert.equal(db.prepare("SELECT memberName FROM payments WHERE memberId = ?").pluck().get(other.id), other.name);
  assert.equal(totalRevenue(db), revenue);
  assert.equal(db.prepare("SELECT COUNT(*) FROM payments").pluck().get(), 2);
  assert.deepEqual(db.prepare("SELECT memberName, phone FROM attendance WHERE memberId = ?").get(member.id), { memberName: "Former member", phone: "" });
  assert.deepEqual(db.prepare("SELECT memberName, phone, body, status FROM message_log WHERE memberId = ?").get(member.id),
    { memberName: null, phone: null, body: null, status: "erased" });
  assert.equal(db.prepare("SELECT status FROM message_log WHERE memberId = ?").pluck().get(other.id), "queued");
  assert.equal(db.prepare("SELECT action FROM audit_log").pluck().get(), "member.erase");
  assert.throws(() => db.exec("UPDATE payments SET amount = 0"), /append-only/);
});

test("a failed erasure restores the original data and ledger update trigger", (t) => {
  const { db, member } = fixture(t);
  db.exec("CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
  assert.throws(() => eraseMember(db, member.id, "owner"), /fixture failure/);
  assert.equal(db.prepare("SELECT name FROM members WHERE id = ?").pluck().get(member.id), member.name);
  assert.equal(db.prepare("SELECT memberName FROM payments WHERE memberId = ?").pluck().get(member.id), member.name);
  assert.throws(() => db.exec("UPDATE payments SET amount = 0"), /append-only/);
});

test("erasure removes the body of a previous failed message so it cannot be retried", (t) => {
  const { db, member } = fixture(t);
  db.prepare("UPDATE message_log SET status = 'failed' WHERE memberId = ?").run(member.id);
  const id = db.prepare("SELECT id FROM message_log WHERE memberId = ?").pluck().get(member.id);
  eraseMember(db, member.id, "owner");
  assert.equal(retryMessage(db, id), false);
  assert.equal(db.prepare("SELECT body FROM message_log WHERE id = ?").pluck().get(id), null);
});
