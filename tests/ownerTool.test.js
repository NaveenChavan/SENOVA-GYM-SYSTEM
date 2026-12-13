const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync } = require("node:crypto");
const { validateResetCode } = require("../backend/cloud/pinRecovery.js");
const { DAY_MS, verifyMachineLease } = require("../backend/cloud/lease.js");

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const machineHash = "a".repeat(64);
const now = Date.UTC(2026, 11, 13, 12);
const inputs = { machineHash, privateKey, now };

test("owner tool issues reset codes for one PC and exactly 24 hours", () => {
  const { issueOwnerPinReset } = require("../tools/offline-grants.js");
  const code = issueOwnerPinReset(inputs);
  const target = { machineHash, publicKey, now };
  const redeemed = validateResetCode(code, target);
  assert.equal(redeemed.expires, now + DAY_MS);
  assert.notEqual(validateResetCode(issueOwnerPinReset(inputs), target).jti, redeemed.jti);
  assert.throws(() => validateResetCode(code, { ...target, machineHash: "b".repeat(64) }), /different PC/);
  assert.throws(() => validateResetCode(code, { ...target, now: now + DAY_MS }), /24-hour/);
  assert.throws(() => issueOwnerPinReset({ ...inputs, machineHash: "raw-guid" }), /PC ID/);
});

test("owner tool issues an offline licence without cloud backup access", () => {
  const { issueOfflineLicense } = require("../tools/offline-grants.js");
  const metadata = { accountId: "pilot-test", email: "owner@example.invalid", plan: "pilot" };
  const code = issueOfflineLicense({ ...inputs, ...metadata, days: 7 });
  const { payload } = verifyMachineLease(code, publicKey, machineHash);
  assert.equal(payload.kind, "offline");
  assert.deepEqual(payload.features, { cloudBackup: false });
  assert.equal(Date.parse(payload.licenseExpiresAt), now + 7 * DAY_MS);
  assert.match(verifyMachineLease(code, publicKey, "b".repeat(64)).error, /different PC/);
  assert.throws(() => issueOfflineLicense({ ...inputs, ...metadata, days: 0 }), /whole number/);
});
