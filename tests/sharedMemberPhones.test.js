const { test } = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const { DEFAULT_MIGRATIONS, runMigrations } = require("../backend/migrations");
const { ensurePhoneIndexes } = require("../backend/phoneRules");
const { recordAttendance } = require("../backend/attendance");

test("three members can share a number after migration while attendance remains keyed by member ID", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 11) });
  db.exec("CREATE UNIQUE INDEX idx_members_phone_unique ON members(phone)");
  const add = db.prepare("INSERT INTO members (name, phone, expiryDate) VALUES (?, '9000000001', '2027-01-04')");
  add.run("Mira Rao");
  assert.throws(() => add.run("Dev Rao"), /unique/i);
  let snapshot = false;
  runMigrations(db, { snapshot: () => { snapshot = true; } });
  assert.ok(snapshot);
  ensurePhoneIndexes(db);
  add.run("Dev Rao");
  add.run("Anika Rao");
  const ids = db.prepare("SELECT id FROM members WHERE phone = ? ORDER BY id").pluck().all("9000000001");
  assert.deepEqual(ids, [1, 2, 3]);
  for (const memberId of ids) {
    assert.equal(recordAttendance(db, { memberId, source: "phone", now: new Date(2026, 11, 12, 12) }).success, true);
  }
  assert.equal(db.prepare("SELECT COUNT(*) FROM attendance").pluck().get(), 3);
});
