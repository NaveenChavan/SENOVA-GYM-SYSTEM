const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizePlans, planDays, planPrice, validatePlans, DEFAULT_PLANS } = require("../shared/plans.js");
const { addDays, isExpired, localDateStr } = require("../shared/dates.js");

test("old default string array migrates to the right days, nothing flagged", () => {
  const plans = normalizePlans(["Monthly", "3 Months", "6 Months", "1 Year"]);
  assert.deepEqual(plans.map((p) => [p.name, p.days, p.price]), [["Monthly", 30, 0], ["3 Months", 90, 0], ["6 Months", 180, 0], ["1 Year", 365, 0]]);
  assert.equal(plans.some((p) => p.needsReview), false);
});

test("custom plan names are 30 days and flagged, never guessed from digits ('Gold 1500' is not a year)", () => {
  const plans = normalizePlans(["Monthly", "Gold 1500", "Quarterly", "Student 6"]);
  const byName = Object.fromEntries(plans.map((p) => [p.name, p]));
  assert.equal(byName["Gold 1500"].days, 30);
  assert.equal(byName["Gold 1500"].needsReview, true);
  assert.equal(byName["Quarterly"].needsReview, true);
  assert.equal(byName["Student 6"].days, 30);
  assert.equal(byName["Monthly"].needsReview, undefined);
});

test("missing / empty / garbage settings fall back to the defaults", () => {
  assert.deepEqual(normalizePlans(undefined), DEFAULT_PLANS);
  assert.deepEqual(normalizePlans([]), DEFAULT_PLANS);
  assert.deepEqual(normalizePlans([null, 5, ""]), DEFAULT_PLANS);
});

test("object plans are kept; bad days are repaired and flagged; duplicates dropped", () => {
  const plans = normalizePlans([
    { name: "Gold", days: 45, price: 2500 },
    { name: "Bad", days: -3, price: -1 },
    { name: "Gold", days: 10, price: 1 },
    "  Monthly ",
  ]);
  assert.deepEqual(plans[0], { name: "Gold", days: 45, price: 2500 });
  assert.deepEqual(plans[1], { name: "Bad", days: 30, price: 0, needsReview: true });
  assert.equal(plans.length, 3);
  assert.equal(plans[2].name, "Monthly");
});

test("mixed old and new entries are accepted", () => {
  const plans = normalizePlans(["Monthly", { name: "Gold", days: 45, price: 1800 }]);
  assert.deepEqual(plans.map((p) => p.days), [30, 45]);
});

test("planDays / planPrice look up by name, default 30 days / 0", () => {
  const plans = normalizePlans([{ name: "Gold 1500", days: 45, price: 1500 }]);
  assert.equal(planDays(plans, "Gold 1500"), 45);
  assert.equal(planPrice(plans, "Gold 1500"), 1500);
  assert.equal(planDays(plans, "Unknown"), 30);
  assert.equal(planPrice(plans, "Unknown"), 0);
});

test("expiry from a plan's days: valid through join + days", () => {
  const plans = normalizePlans([{ name: "Gold 1500", days: 45, price: 1500 }]);
  assert.equal(addDays("2025-01-01", planDays(plans, "Gold 1500")), "2025-02-15");
});

test("validatePlans", () => {
  assert.equal(validatePlans([{ name: "A", days: 30, price: 0 }]), null);
  assert.match(validatePlans([]), /at least one/);
  assert.match(validatePlans([{ name: "", days: 30, price: 0 }]), /name/);
  assert.match(validatePlans([{ name: "A", days: 30, price: 0 }, { name: "a", days: 30, price: 0 }]), /twice/);
  assert.match(validatePlans([{ name: "A", days: 0, price: 0 }]), /days/);
  assert.match(validatePlans([{ name: "A", days: 30.5, price: 0 }]), /days/);
  assert.match(validatePlans([{ name: "A", days: 30, price: -1 }]), /price/);
});

// ─── Expiry-day boundary in IST (the reported defect) ─────────

// The old check was `new Date() > new Date("2025-01-31")`, which parses the date as UTC midnight
// (05:30 IST). Simulate the instants 05:29 and 05:31 IST on the expiry day.
const IST_0529 = new Date("2025-01-31T05:29:00+05:30");
const IST_0531 = new Date("2025-01-31T05:31:00+05:30");

test("old logic denied a member on the LAST day after 05:30 IST (documents the bug)", () => {
  const expiry = "2025-01-31";
  assert.equal(IST_0529 > new Date(expiry), false);
  assert.equal(IST_0531 > new Date(expiry), true, "bug: expired on its last valid day");
});

test("new logic: valid through the expiry date at 05:29 and 05:31 IST, expired the next day", () => {
  // localDateStr uses the process timezone, so derive the IST calendar date explicitly.
  const istDate = (d) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  assert.equal(isExpired("2025-01-31", istDate(IST_0529)), false);
  assert.equal(isExpired("2025-01-31", istDate(IST_0531)), false);
  assert.equal(isExpired("2025-01-31", istDate(new Date("2025-02-01T00:01:00+05:30"))), true);
});

test("localDateStr gives the local calendar day just after local midnight (toISOString would not)", () => {
  const justAfterMidnight = new Date(2025, 0, 31, 0, 10);
  assert.equal(localDateStr(justAfterMidnight), "2025-01-31");
});
