const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  selectReminderStage, planReminderBatch, resolveDailyCap, DEFAULT_DAILY_CAP,
  OVERDUE_MAX_DAYS_AFTER_EXPIRY, buildReminderMessage, buildBillMessage,
} = require("../shared/reminders.js");

const stage = (expiryDate, today, sent = {}) => selectReminderStage({ expiryDate, today, sent });

test("before expiry: only exactly 2 days before gets 'upcoming'", () => {
  assert.equal(stage("2025-02-10", "2025-02-08"), "upcoming");
  assert.equal(stage("2025-02-10", "2025-02-07"), null);
  assert.equal(stage("2025-02-10", "2025-02-09"), null);
  assert.equal(stage("2025-02-10", "2025-02-08", { upcoming: "2025-02-08" }), null);
});

test("expiry day gets 'due_today' once", () => {
  assert.equal(stage("2025-02-10", "2025-02-10"), "due_today");
  assert.equal(stage("2025-02-10", "2025-02-10", { due_today: "2025-02-10" }), null);
});

test("after expiry: overdue_1 immediately, overdue_2/3 only 3+ days after the previous one", () => {
  assert.equal(stage("2025-02-10", "2025-02-11"), "overdue_1");
  assert.equal(stage("2025-02-10", "2025-02-12", { overdue_1: "2025-02-11" }), null);
  assert.equal(stage("2025-02-10", "2025-02-13", { overdue_1: "2025-02-11" }), null);
  assert.equal(stage("2025-02-10", "2025-02-14", { overdue_1: "2025-02-11" }), "overdue_2");
  assert.equal(stage("2025-02-10", "2025-02-16", { overdue_1: "2025-02-11", overdue_2: "2025-02-14" }), null);
  assert.equal(stage("2025-02-10", "2025-02-17", { overdue_1: "2025-02-11", overdue_2: "2025-02-14" }), "overdue_3");
});

test("at most 3 overdue reminders per cycle", () => {
  const sent = { overdue_1: "2025-02-11", overdue_2: "2025-02-14", overdue_3: "2025-02-17" };
  assert.equal(stage("2025-02-10", "2025-02-27", sent), null);
});

test("nothing more than 30 days after expiry", () => {
  assert.equal(stage("2025-01-01", "2025-01-31"), "overdue_1"); // day 30
  assert.equal(stage("2025-01-01", "2025-02-01"), null); // day 31
  assert.equal(OVERDUE_MAX_DAYS_AFTER_EXPIRY, 30);
  assert.equal(stage("2024-01-01", "2025-06-01"), null);
});

test("renewal (new expiryDate, empty sent map) re-arms the sequence", () => {
  assert.equal(stage("2025-03-12", "2025-03-10", {}), "upcoming");
});

test("missing expiry never produces a stage", () => {
  assert.equal(stage("", "2025-02-10"), null);
  assert.equal(stage(null, "2025-02-10"), null);
});

const cand = (id, expiryDate) => ({ member: { id, expiryDate }, stage: "overdue_1" });

test("planReminderBatch: oldest expiry first, limited to the available slots", () => {
  const batch = planReminderBatch([cand(1, "2025-02-05"), cand(2, "2025-01-20"), cand(3, "2025-02-01"), cand(4, "2025-01-20")], 3);
  assert.deepEqual(batch.map((c) => c.member.id), [2, 4, 3]);
});

test("planReminderBatch: no slots, no batch; input is not mutated", () => {
  const input = [cand(1, "2025-02-05"), cand(2, "2025-01-20")];
  assert.deepEqual(planReminderBatch(input, 0), []);
  assert.deepEqual(planReminderBatch(input, -4), []);
  assert.equal(input[0].member.id, 1);
});

test("a 500-member backlog yields at most the cap on the first run", () => {
  const backlog = Array.from({ length: 500 }, (_, i) => cand(i + 1, `2025-01-${String((i % 28) + 1).padStart(2, "0")}`));
  assert.equal(planReminderBatch(backlog, 150).length, 150);
});

test("resolveDailyCap: default 150, clamps to 1..500", () => {
  assert.equal(DEFAULT_DAILY_CAP, 150);
  assert.equal(resolveDailyCap(undefined), 150);
  assert.equal(resolveDailyCap("abc"), 150);
  assert.equal(resolveDailyCap(0), 150);
  assert.equal(resolveDailyCap(-5), 150);
  assert.equal(resolveDailyCap(40), 40);
  assert.equal(resolveDailyCap("80"), 80);
  assert.equal(resolveDailyCap(99999), 500);
});

test("message builders mention plan, expiry and gym", () => {
  const member = { name: "Asha Rao", plan: "Monthly", expiryDate: "2025-02-10" };
  assert.match(buildReminderMessage("upcoming", member, "Fit Zone", "9000000000"), /Hi Asha[\s\S]*Monthly[\s\S]*2025-02-10[\s\S]*Fit Zone/);
  assert.match(buildReminderMessage("overdue_2", member, "Fit Zone", ""), /Membership Expired/);
  const bill = buildBillMessage({ name: "Asha", plan: "Monthly", amountPaid: 1000, amountPending: 200, expiryDate: "2025-02-10", gymName: "fit zone", type: "bill" }, "01/01/2025");
  assert.match(bill, /FIT ZONE[\s\S]*Amount Paid: ₹1000[\s\S]*Amount Pending: ₹200[\s\S]*Issued On: 01\/01\/2025/);
  const due = buildBillMessage({ name: "Asha", plan: "Monthly", amountPending: 200, expiryDate: "2025-02-10", gymName: "x", type: "reminder" }, "");
  assert.match(due, /PAYMENT REMINDER[\s\S]*Amount Due: ₹200/);
});
