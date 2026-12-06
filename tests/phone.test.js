const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizeIndianPhone, indianMobileDigits, matchesMemberSearch, toChatId } = require("../shared/phone.js");

const CASES = [
  // [input, expected]
  ["9876543210", "919876543210"],
  ["9123456789", "919123456789"], // valid 10-digit number that starts with 91
  ["919876543210", "919876543210"],
  ["+919876543210", "919876543210"],
  ["+91 98765 43210", "919876543210"],
  ["98765-43210", "919876543210"],
  ["(98765) 43210", "919876543210"],
  [" 9876543210 ", "919876543210"],
  ["91 9123456789", "919123456789"],
  [9876543210, "919876543210"],
  ["987654321", null], // 9 digits
  ["09876543210", null], // 11 digits, 0 prefix
  ["9198765432100", null], // 13 digits
  ["449876543210", null], // 12 digits, not 91
  ["98765abc10", null],
  ["", null],
  [null, null],
  [undefined, null],
  ["+", null],
];

for (const [input, expected] of CASES) {
  test(`normalizeIndianPhone(${JSON.stringify(input)}) -> ${expected}`, () => {
    assert.equal(normalizeIndianPhone(input), expected);
  });
}

test("toChatId", () => {
  assert.equal(toChatId("9123456789"), "919123456789@c.us");
  assert.equal(toChatId("12345"), null);
});

test("national storage and member lookup accept all supported phone formats without dropping a leading 91", () => {
  const member = { name: "Fixture Member", phone: "9876543210" };
  for (const query of ["+91 98765 43210", "9876543210", "919876543210"]) {
    assert.equal(indianMobileDigits(query), "9876543210");
    assert.equal(matchesMemberSearch(member, query), true);
  }
  assert.equal(indianMobileDigits("9123456789"), "9123456789");
  assert.equal(indianMobileDigits("bad"), null);
  assert.equal(matchesMemberSearch(member, "  fixture "), true);
  assert.equal(matchesMemberSearch(member, "98765", { partialPhone: false }), false);
  assert.equal(matchesMemberSearch(member, "98765"), true);
  assert.equal(matchesMemberSearch({ ...member, phone: "(98765) 43210" }, "919876543210"), true);
});
