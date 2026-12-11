const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3-multiple-ciphers");
const { runMigrations } = require("../backend/migrations/index.js");
const { readMemberActivity } = require("../backend/memberActivity.js");

test("member activity returns only the selected member's latest payments and visits", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  runMigrations(db);
  const member = db.prepare("INSERT INTO members (id, name, phone) VALUES (?, ?, ?)");
  member.run(1, "Demo Member", "9000000001");
  member.run(2, "Other Member", "9000000002");
  const payment = db.prepare("INSERT INTO payments (memberId, memberName, amount, type, paidOn, createdAt) VALUES (?, 'Demo', ?, 'payment', ?, ?)");
  payment.run(1, 50, "2026-12-02", "2026-12-02T08:00:00Z");
  payment.run(1, 100, "2026-12-02", "2026-12-02T09:00:00Z");
  payment.run(2, 125, "2026-12-03", "2026-12-03T09:00:00Z");
  const visit = db.prepare("INSERT INTO attendance (memberId, memberName, phone, date, checkInTime) VALUES (?, 'Demo', '9000000001', ?, ?)");
  for (let day = 1; day <= 26; day++) {
    const date = `2026-11-${String(day).padStart(2, "0")}`;
    visit.run(1, date, `${date}T08:00:00Z`);
  }
  visit.run(2, "2026-12-01", "2026-12-01T08:00:00Z");
  const result = readMemberActivity(db, 1);
  assert.deepEqual(result.payments.map(({ amount }) => amount), [100, 50]);
  assert.equal(result.visits.length, 20);
  assert.equal(result.visits[0].date, "2026-11-26");
  assert.equal(result.visits.at(-1).date, "2026-11-07");
  assert.throws(() => readMemberActivity(db, 999), /member not found/i);
  assert.throws(() => readMemberActivity(db, 0), /invalid member/i);
});
