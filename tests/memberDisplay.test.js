const assert = require("node:assert/strict");
const { test } = require("node:test");
const { membersNeedingAttention, membershipRemaining } = require("../src/utils/memberDisplay.js");

test("attention includes expiry on both seven-day boundaries and dues without duplicate rows", () => {
  const member = (id, expiryDate, amountPending = 0, status = "Active") => ({ id, expiryDate, amountPending, status });
  const items = membersNeedingAttention([
    member(1, "2027-01-11"),
    member(2, "2026-12-28", 50),
    member(3, "2026-12-27"),
    member(4, "2027-01-12"),
    member(5, "2027-01-05", 50, "Frozen"),
    member(6, "2027-01-05", 0, "Frozen"),
  ], "2027-01-04");
  assert.deepEqual(items.map(({ member, expiry, hasDues }) => [member.id, expiry, hasDues]), [
    [2, "expired", true], [1, "expiring", false], [5, null, true],
  ]);
});

test("remaining progress includes the last valid day and uses the current cycle boundaries", () => {
  const member = { joinDate: "2026-01-01", cycleStart: "2027-01-01", expiryDate: "2027-01-10" };
  assert.equal(membershipRemaining(member, "2027-01-01"), 100);
  assert.equal(membershipRemaining(member, "2027-01-10"), 10);
  assert.equal(membershipRemaining(member, "2027-01-11"), 0);
  assert.equal(membershipRemaining({ ...member, status: "Frozen" }, "2027-01-04"), null);
});
