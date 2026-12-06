const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizeUpiVpa } = require("../shared/upi.js");

test("an optional UPI address is trimmed, while malformed values are rejected", () => {
  assert.equal(normalizeUpiVpa("  Example.Gym-1@bank  "), "Example.Gym-1@bank");
  assert.equal(normalizeUpiVpa("   "), "");
  for (const invalid of ["gym", "@bank", "gym@", "gym@@bank", "gym@bank?am=1", "gym name@bank", 42, null]) {
    assert.equal(normalizeUpiVpa(invalid), null);
  }
});
