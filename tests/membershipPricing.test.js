const { test } = require("node:test");
const assert = require("node:assert/strict");
const { membershipCharge, outstandingFor, pricedTrainingOptions } = require("../shared/membershipPricing.js");

test("each configured price fills the amount and discounts change the actual charge", () => {
  const plans = [3000, 8000, 15000, 25000].map((price, i) => ({ name: String(i), price }));
  for (const plan of plans) {
    assert.equal(membershipCharge(plans, plan.name, 0, ""), plan.price);
  }
  assert.equal(membershipCharge(plans, "0", 5000, ""), 8000);
  assert.equal(membershipCharge(plans, "0", 5000, "7500"), 7500);
  assert.equal(outstandingFor(7500, 7100), 400);
  assert.equal(outstandingFor(3000, 3500), 0);
  assert.equal(outstandingFor(0.3, 0.1), 0.2);
  assert.equal(outstandingFor(3000, ""), 3000);
});

test("only identifiable configured PT charges are offered", () => {
  assert.deepEqual(pricedTrainingOptions(["PT Monthly - ₹5,000", "Custom", "PT short - ₹100.50"]), [
    { name: "PT Monthly", price: 5000 }, { name: "PT short", price: 100.5 },
  ]);
});

test("main computes new dues from the entered charge independently of a supplied pending figure", () => {
  const { validateRenewalInput } = require("../backend/validation.js");
  const result = validateRenewalInput({ plan: "Monthly", expiryDate: "2027-01-04", cycleCharge: "2800", amountPaid: "1000", amountPending: "999" });
  assert.equal(result.value.cycleCharge, 2800);
  assert.equal(result.value.amountPending, 1800);
  assert.match(validateRenewalInput({ plan: "Monthly", expiryDate: "2027-01-04", cycleCharge: -1 }).error, /price charged/i);
});
