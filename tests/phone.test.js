const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizeIndianPhone, toChatId } = require("../shared/phone.js");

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
