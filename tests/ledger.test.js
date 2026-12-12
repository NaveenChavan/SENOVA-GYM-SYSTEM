const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3-multiple-ciphers");
const ledger = require("../backend/ledger.js");
const { snapshotBeforeMigration } = require("../backend/snapshot.js");
const { pendingSchemaChange } = require("../backend/schema.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { makeTempDb, insertMember } = require("./helpers.js");

function setup() {
  const t = makeTempDb();
  runMigrations(t.db);
  return t;
}

function addMemberWithRegistration(db, fields, today) {
  const member = insertMember(db, fields);
  ledger.recordRegistrationPayment(db, member, member.id, today);
  return member;
}

test("renew twice: revenue is the sum of all payments, not the last renewal", () => {
  const { db, cleanup } = setup();
  const m = addMemberWithRegistration(db, { amountPaid: 1000 }, "2025-01-01");
  const renew = (amountPaid, expiryDate) =>
    ledger.renewMember(db, { id: m.id, plan: "Monthly", paymentMode: "UPI", amountPaid, amountPending: 0, expiryDate, startDate: "2025-02-01" }, "2025-02-01");
  assert.equal(renew(1200, "2025-03-03"), true);
  assert.equal(renew(900, "2025-04-02"), true);

  assert.equal(ledger.totalRevenue(db), 1000 + 1200 + 900);
  const row = db.prepare(`SELECT amountPaid FROM members WHERE id = ?`).get(m.id);
  assert.equal(row.amountPaid, 900, "current-cycle field is still overwritten");
  cleanup();
});

test("renew with unknown member returns false and writes nothing", () => {
  const { db, cleanup } = setup();
  assert.equal(ledger.renewMember(db, { id: 999, plan: "Monthly", amountPaid: 500, amountPending: 0, expiryDate: "2025-03-01" }, "2025-02-01"), false);
  assert.equal(ledger.totalRevenue(db), 0);
  cleanup();
});

test("renewal carries old dues, sets cycle start and preserves member since", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = addMemberWithRegistration(db, { amountPaid: 800, amountPending: 500 }, "2025-01-01");
  db.prepare("UPDATE members SET memberSince = ? WHERE id = ?").run("2025-01-01", member.id);
  assert.ok(ledger.renewMember(db, { id: member.id, plan: "Monthly", paymentMode: "UPI", amountPaid: 1000,
    amountPending: 200, expiryDate: "2025-03-01", startDate: "2025-02-01" }, "2025-02-01"));
  assert.deepEqual(db.prepare("SELECT amountPending, memberSince, cycleStart FROM members").get(), {
    amountPending: 700, memberSince: "2025-01-01", cycleStart: "2025-02-01",
  });
  assert.equal(ledger.totalRevenue(db), 1800);
});

test("collected and pending corrections change only their own money fields and audit each reason", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = addMemberWithRegistration(db, { amountPaid: 1000, amountPending: 500 }, "2025-01-01");
  const row = () => db.prepare("SELECT amountPaid, amountPending FROM members").get();
  assert.ok(ledger.correctCollected(db, { memberId: member.id, amount: -300, reason: "Duplicate collection" }, "2025-02-01"));
  assert.deepEqual(row(), { amountPaid: 700, amountPending: 500 });
  assert.equal(ledger.totalRevenue(db), 700);
  assert.ok(ledger.correctPending(db, { memberId: member.id, pending: 0, reason: "Waived" }));
  assert.deepEqual(row(), { amountPaid: 700, amountPending: 0 });
  assert.deepEqual(db.prepare("SELECT type, amount FROM payments ORDER BY id").all(), [
    { type: "registration", amount: 1000 }, { type: "adjustment", amount: -300 },
  ]);
  assert.deepEqual(db.prepare("SELECT action, actorRole, reason, beforeJson, afterJson FROM audit_log ORDER BY id").all(), [
    { action: "payment.adjust", actorRole: "unassigned", reason: "Duplicate collection", beforeJson: '{"amountPaid":1000,"amountPending":500}', afterJson: '{"amountPaid":700,"amountPending":500}' },
    { action: "payment.pendingCorrect", actorRole: "unassigned", reason: "Waived", beforeJson: '{"amountPaid":700,"amountPending":500}', afterJson: '{"amountPaid":700,"amountPending":0}' },
  ]);
});

test("invalid corrections and audit write errors leave the ledger and balances unchanged", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = addMemberWithRegistration(db, { amountPaid: 500, amountPending: 300 }, "2025-01-01");
  assert.throws(() => ledger.correctCollected(db, { memberId: member.id, amount: -100, reason: " " }, "2025-01-02"), /reason/i);
  assert.throws(() => ledger.correctPending(db, { memberId: member.id, pending: "", reason: "Waive" }), /pending/i);
  db.exec("CREATE TRIGGER synthetic_audit_error BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'fixture audit failure'); END");
  assert.throws(() => ledger.correctCollected(db, { memberId: member.id, amount: 100, reason: "Correction" }, "2025-01-02"), /fixture audit failure/);
  assert.deepEqual(db.prepare("SELECT amountPaid, amountPending FROM members").get(), { amountPaid: 500, amountPending: 300 });
  assert.equal(ledger.totalRevenue(db), 500);
});

test("renew rejects negative or non-finite amounts", () => {
  const { db, cleanup } = setup();
  const m = insertMember(db);
  assert.throws(() => ledger.renewMember(db, { id: m.id, plan: "Monthly", amountPaid: -5, amountPending: 0, expiryDate: "2025-03-01" }, "2025-02-01"));
  assert.throws(() => ledger.renewMember(db, { id: m.id, plan: "Monthly", amountPaid: "abc", amountPending: 0, expiryDate: "2025-03-01" }, "2025-02-01"));
  cleanup();
});

test("deleting a member does not change revenue", () => {
  const { db, cleanup } = setup();
  const m = addMemberWithRegistration(db, { amountPaid: 1500 }, "2025-01-01");
  assert.equal(ledger.totalRevenue(db), 1500);
  db.prepare(`DELETE FROM members WHERE id = ?`).run(m.id);
  assert.equal(ledger.totalRevenue(db), 1500);
  const row = db.prepare(`SELECT memberName FROM payments`).get();
  assert.equal(row.memberName, "Test Member", "name snapshot survives deletion");
  cleanup();
});

test("collectDues reduces pending, records a 'dues' row, never goes below zero", () => {
  const { db, cleanup } = setup();
  const m = addMemberWithRegistration(db, { amountPaid: 500, amountPending: 700 }, "2025-01-01");

  assert.equal(ledger.collectDues(db, { memberId: m.id, amount: 200, mode: "Cash" }, "2025-01-10"), 500);
  assert.equal(ledger.collectDues(db, { memberId: m.id, amount: 900, mode: "UPI" }, "2025-01-11"), 0);

  const pending = db.prepare(`SELECT amountPending FROM members WHERE id = ?`).get(m.id).amountPending;
  assert.equal(pending, 0);
  const dues = db.prepare(`SELECT amount, type, paidOn FROM payments WHERE type = 'dues' ORDER BY id`).all();
  assert.deepEqual(dues.map((d) => d.amount), [200, 900]);
  assert.equal(ledger.totalRevenue(db), 500 + 200 + 900);
  cleanup();
});

test("collectDues rejects zero, negative, junk amounts and unknown members", () => {
  const { db, cleanup } = setup();
  const m = insertMember(db, { amountPending: 100 });
  for (const amount of [0, -1, "x", NaN, null]) {
    assert.throws(() => ledger.collectDues(db, { memberId: m.id, amount, mode: "Cash" }, "2025-01-10"));
  }
  assert.throws(() => ledger.collectDues(db, { memberId: 999, amount: 10, mode: "Cash" }, "2025-01-10"), /not found/i);
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM payments`).get().c, 0);
  cleanup();
});

test("a deposit outside the safe cent range is refused without touching dues or revenue", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = insertMember(db, { amountPending: 125 });
  assert.throws(() => ledger.collectDues(db, { memberId: member.id, amount: "1e308", mode: "Cash" }, "2025-01-10"), /amount/i);
  assert.equal(db.prepare("SELECT amountPending FROM members").pluck().get(), 125);
  assert.equal(ledger.totalRevenue(db), 0);
});

test("registration with zero paid writes no payment row; future joinDate counts as today", () => {
  const { db, cleanup } = setup();
  addMemberWithRegistration(db, { amountPaid: 0 }, "2025-01-01");
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM payments`).get().c, 0);
  assert.equal(ledger.registrationPaidOn("2025-02-01", "2025-01-15"), "2025-01-15");
  assert.equal(ledger.registrationPaidOn("2025-01-10", "2025-01-15"), "2025-01-10");
  assert.equal(ledger.registrationPaidOn("", "2025-01-15"), "2025-01-15");
  cleanup();
});

test("registration stores the original cycle dates and rolls back the member if posting fails", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const first = { name: "Fixture", phone: "9000000001", age: null, sex: "", plan: "Monthly",
    paymentMode: "Cash", amountPaid: 500, amountPending: 100, joinDate: "2025-01-01", expiryDate: "2025-02-01", descriptorJson: null };
  const id = ledger.registerMember(db, first, "2025-01-01");
  assert.deepEqual(db.prepare("SELECT memberSince, cycleStart FROM members WHERE id = ?").get(id), {
    memberSince: "2025-01-01", cycleStart: "2025-01-01",
  });
  db.exec("CREATE TRIGGER synthetic_post_error BEFORE INSERT ON payments BEGIN SELECT RAISE(ABORT, 'fixture posting failure'); END");
  assert.throws(() => ledger.registerMember(db, { ...first, phone: "9000000002" }, "2025-01-01"), /fixture posting failure/);
  assert.equal(db.prepare("SELECT COUNT(*) FROM members").pluck().get(), 1);
  assert.equal(ledger.totalRevenue(db), 500);
});

test("registration requires consent for new face data and records the notice with a server timestamp", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const form = { name: "Fixture", phone: "9000000001", age: null, sex: "", plan: "Monthly",
    paymentMode: "Cash", amountPaid: 500, amountPending: 0, joinDate: "2025-01-01", expiryDate: "2025-02-01",
    photo: "data:image/jpeg;base64,AAAA", descriptorJson: null };
  const clock = new Date(Date.UTC(2026, 11, 6, 10));
  assert.throws(() => ledger.registerMember(db, { ...form, consentAt: "forged", consentVersion: "forged" }, "2026-12-06", clock), /consent/i);
  assert.equal(ledger.totalRevenue(db), 0);
  const id = ledger.registerMember(db, { ...form, consentGranted: true }, "2026-12-06", clock);
  const row = db.prepare("SELECT consentAt, consentVersion FROM members WHERE id = ?").get(id);
  assert.equal(row.consentAt, clock.toISOString());
  assert.match(row.consentVersion, /^draft-/);
});

test("migration: one 'migrated' row per paying member, dated joinDate, idempotent", () => {
  const { db, cleanup } = setup();
  insertMember(db, { name: "A", phone: "9000000001", amountPaid: 1000, joinDate: "2024-11-05" });
  insertMember(db, { name: "B", phone: "9000000002", amountPaid: 0, joinDate: "2024-12-01" });
  insertMember(db, { name: "C", phone: "9000000003", amountPaid: 2500, joinDate: "2025-01-02" });

  assert.equal(ledger.needsLedgerMigration(db), true);
  const first = ledger.migrateMembersToLedger(db, "2025-02-01");
  assert.deepEqual(first, { ran: true, inserted: 2 });
  const second = ledger.migrateMembersToLedger(db, "2025-02-01");
  assert.deepEqual(second, { ran: false, inserted: 0 });

  const rows = db.prepare(`SELECT memberName, amount, type, paidOn FROM payments ORDER BY memberName`).all();
  assert.deepEqual(rows, [
    { memberName: "A", amount: 1000, type: "migrated", paidOn: "2024-11-05" },
    { memberName: "C", amount: 2500, type: "migrated", paidOn: "2025-01-02" },
  ]);
  assert.equal(ledger.needsLedgerMigration(db), false);
  cleanup();
});

test("migration is idempotent even if the settings flag is lost", () => {
  const { db, cleanup } = setup();
  insertMember(db, { amountPaid: 800 });
  ledger.migrateMembersToLedger(db, "2025-02-01");
  db.prepare(`DELETE FROM settings WHERE key = ?`).run(ledger.MIGRATION_FLAG);
  const again = ledger.migrateMembersToLedger(db, "2025-02-01");
  assert.equal(again.inserted, 0);
  assert.equal(ledger.totalRevenue(db), 800);
  cleanup();
});

test("revenueByPlan filters by paidOn and keeps pre-renewal revenue under its old plan", () => {
  const { db, cleanup } = setup();
  const m = addMemberWithRegistration(db, { plan: "Monthly", amountPaid: 1000, joinDate: "2025-01-05" }, "2025-01-05");
  ledger.renewMember(db, { id: m.id, plan: "3 Months", paymentMode: "Cash", amountPaid: 2500, amountPending: 300, expiryDate: "2025-05-05", startDate: "2025-02-05" }, "2025-02-05");

  const all = ledger.revenueByPlan(db, {});
  assert.deepEqual(
    all.map((r) => [r.plan, r.totalPaid]).sort(),
    [["3 Months", 2500], ["Monthly", 1000]],
  );
  const jan = ledger.revenueByPlan(db, { year: "2025", month: "01" });
  assert.deepEqual(jan.map((r) => [r.plan, r.totalPaid, r.memberCount]), [["Monthly", 1000, 1]]);
  const plan3 = ledger.revenueByPlan(db, { plan: "3 Months" });
  assert.equal(plan3[0].totalPending, 300);
  cleanup();
});

test("snapshot is a consistent, readable copy; pendingSchemaChange detects an old database", () => {
  const key = Buffer.alloc(32, 9);
  const { db, dir, cleanup } = makeTempDb({ key });
  // Old database: has user data, no ledger table yet.
  insertMember(db, { amountPaid: 700 });
  assert.equal(pendingSchemaChange(db, ledger.needsLedgerMigration), true);

  const file = snapshotBeforeMigration(db, path.join(dir, "backups"), "pre-migration");
  assert.ok(fs.existsSync(file));

  // Copy opens with the same key and holds the data; WITHOUT the key it is unreadable.
  const copy = new Database(file);
  copy.key(key);
  assert.equal(copy.prepare(`SELECT COUNT(*) c FROM members`).get().c, 1);
  copy.close();
  const keyless = new Database(file);
  assert.throws(() => keyless.prepare(`SELECT COUNT(*) FROM members`).get());
  keyless.close();

  // After the migration nothing is pending any more.
  require("../backend/initSchema.js").applyAllSchemas(db);
  ledger.migrateMembersToLedger(db, "2025-02-01");
  assert.equal(pendingSchemaChange(db, ledger.needsLedgerMigration), false);
  cleanup();
});

test("pendingSchemaChange is false for a brand-new database", () => {
  const fs2 = require("fs");
  const os = require("os");
  const dir = fs2.mkdtempSync(path.join(os.tmpdir(), "senova-fresh-"));
  const db = new Database(path.join(dir, "gym.db"));
  assert.equal(pendingSchemaChange(db, ledger.needsLedgerMigration), false);
  db.close();
  fs2.rmSync(dir, { recursive: true, force: true });
});

test("dues collection uses the saved balance and rejects non-monetary input", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = insertMember(db, { name: "Saved member", amountPending: 400 });
  for (const amount of [true, [50]]) {
    assert.throws(() => ledger.collectDues(db, { memberId: member.id, amount }, "2025-01-10"), /amount/i);
  }
  const result = ledger.collectDues(db, { memberId: member.id, amount: 70, amountPending: 5, memberName: "Other name" }, "2025-01-10");
  assert.equal(result, 330);
  assert.equal(db.prepare("SELECT memberName FROM payments").pluck().get(), "Saved member");
});

test("a custom charge persists after collection and renewals retain previous unpaid dues", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const id = ledger.registerMember(db, {
    name: "Fixture", phone: "9000000011", age: null, sex: "", plan: "Monthly", paymentMode: "Cash",
    amountPaid: 1000, amountPending: 1800, cycleCharge: 2800, joinDate: "2026-12-12", expiryDate: "2027-01-11",
    photo: null, descriptorJson: null, remindersEnabled: 0,
  }, "2026-12-12");
  ledger.collectDues(db, { memberId: id, amount: 500, mode: "Cash" }, "2026-12-12");
  assert.deepEqual(db.prepare("SELECT cycleCharge, amountPending FROM members WHERE id=?").get(id), { cycleCharge: 2800, amountPending: 1300 });
  ledger.renewMember(db, { id, plan: "Monthly", paymentMode: "Cash", amountPaid: 1000,
    amountPending: 1600, cycleCharge: 2600, startDate: "2027-01-11", expiryDate: "2027-02-10" }, "2026-12-12");
  assert.deepEqual(db.prepare("SELECT cycleCharge, amountPending FROM members WHERE id=?").get(id), { cycleCharge: 2600, amountPending: 2900 });
});
