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

test("UPI QR encodes a validated payee, amount in rupees, and a plain payment note", () => {
  const { buildUpiPaymentUrl } = require("../shared/upi.js");
  const url = new URL(buildUpiPaymentUrl({ vpa: " gym@bank ", gymName: "A&B Gym", amount: "125.5", note: "Dues + July" }));
  assert.equal(url.protocol, "upi:");
  assert.equal(url.hostname, "pay");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    pa: "gym@bank", pn: "A&B Gym", am: "125.50", cu: "INR", tn: "Dues + July",
  });
  for (const amount of ["", "-1", "0", "1.005", "1e6"]) {
    assert.equal(buildUpiPaymentUrl({ vpa: "gym@bank", amount }), null);
  }
  assert.equal(buildUpiPaymentUrl({ vpa: "https://invalid", amount: 150 }), null);
});
