const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { collectDues, correctCollected, recordRegistrationPayment, totalRevenue } = require("../backend/ledger.js");

test("dues aging uses local dates and non-overlapping bands", () => {
  const { duesAge } = require("../backend/duesReport.js");
  const today = "2026-12-07";
  const cases = [
    ["2026-12-08", 0, "0–7"], ["2026-12-07", 0, "0–7"], ["2026-11-30", 7, "0–7"],
    ["2026-11-29", 8, "8–30"], ["2026-11-07", 30, "8–30"], ["2026-11-06", 31, "31+"],
    ["2026-11-31", null, "Unknown"], [null, null, "Unknown"],
  ];
  for (const [expiry, days, band] of cases) assert.deepEqual(duesAge(expiry, today), { days, band });
});

test("daily closing matches posted payments and signed corrections by ledger date", (t) => {
  const { readDailyClosing } = require("../backend/duesReport.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const today = "2026-12-07";
  const member = insertMember(db, { amountPending: 800 });
  for (const [amount, mode] of [[40.15, "Cash"], [100.2, "UPI"], [20, "PhonePe"], [15, "Card"]]) {
    collectDues(db, { memberId: member.id, amount, mode }, today);
  }
  correctCollected(db, { memberId: member.id, amount: -20.12, reason: "Fixture correction" }, today, "owner");
  const closing = readDailyClosing(db, today);
  assert.deepEqual(closing, {
    date: today, cash: 40.15, upi: 120.2, other: 15, collected: 175.35, adjustments: -20.12, net: 155.23, entries: 5,
  });
  assert.equal(closing.net, Number(totalRevenue(db).toFixed(2)));
  recordRegistrationPayment(db, { ...member, amountPaid: 11 }, member.id, "2026-12-06");
  assert.equal(readDailyClosing(db, today).net, 155.23);
  assert.equal(readDailyClosing(db, "2026-12-08").net, 0);
  assert.throws(() => readDailyClosing(db, "2026-02-30"), /valid date/i);
});
