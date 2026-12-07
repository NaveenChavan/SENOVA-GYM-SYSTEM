const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync } = require("node:crypto");
const { signLicense } = require("../backend/license.js");

const DAY = 86_400_000;
const start = Date.UTC(2026, 11, 8, 8);
const iso = (day) => new Date(start + day * DAY).toISOString();
const machineHash = "a".repeat(64);
const payload = {
  v: 1, kind: "lease", accountId: "fixture-account", email: "owner@example.invalid", plan: "annual",
  status: "active", issuedAt: iso(0), leaseUntil: iso(35), licenseExpiresAt: iso(365),
  machineHash, features: { cloudBackup: true },
};

test("Windows MachineGuid and development identities hash consistently and stay private", () => {
  const { getMachineHash } = require("../backend/cloud/machine.js");
  const guid = "AAAAAAAA-1234-4567-ABCD-1234567890AB";
  const windows = getMachineHash({ platform: "win32", readRegistry: () => `    MachineGuid    REG_SZ    ${guid}\r\n` });
  assert.match(windows, /^[0-9a-f]{64}$/);
  assert.equal(windows, getMachineHash({ platform: "win32", readRegistry: () => `MachineGuid REG_SZ ${guid.toLowerCase()}` }));
  assert.notEqual(windows, getMachineHash({ platform: "linux", hostname: "fixture", username: "owner" }));
  assert.throws(() => getMachineHash({ platform: "win32", readRegistry: () => "MachineGuid REG_SZ unknown" }), /machine identity/i);
});

test("lease verification rejects unbound, tampered, malformed and different-machine grants", () => {
  const { verifyMachineLease } = require("../backend/cloud/lease.js");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const key = signLicense(payload, privateKey);
  assert.deepEqual(verifyMachineLease(key, publicKey, machineHash).payload, payload);
  assert.match(verifyMachineLease(key, publicKey, "b".repeat(64)).error, /different PC/i);
  const [body, signature] = key.split(".");
  assert.ok(verifyMachineLease(`${body.slice(0, -1)}A.${signature}`, publicKey, machineHash).error);
  for (const patch of [
    { v: 2 }, { status: "unknown" }, { machineHash: null }, { leaseUntil: iso(-1) }, { licenseExpiresAt: "2026-02-30" },
  ]) {
    assert.ok(verifyMachineLease(signLicense({ ...payload, ...patch }, privateKey), publicKey, machineHash).error);
  }
});

test("the fake clock exercises unactivated, paid grace, expiry and clock rollback", () => {
  const { computeLeaseState } = require("../backend/cloud/lease.js");
  const state = (day, lease = null, lastSeen = null) => computeLeaseState({
    now: start + DAY * day, firstRunAt: start, lastSeen, lease,
  });
  assert.equal(state(6).mode, "unactivated");
  assert.equal(state(7).readOnly, true);
  assert.equal(state(35, payload).mode, "active");
  assert.equal(state(40, payload).mode, "offline-grace");
  assert.equal(state(45, payload).mode, "offline-grace");
  assert.equal(state(46, payload).readOnly, true);
  assert.equal(state(20, payload, start + 46 * DAY).readOnly, true);
  assert.equal(state(40, { ...payload, issuedAt: iso(40), leaseUntil: iso(75) }).mode, "active");
  assert.equal(state(1, { ...payload, status: "revoked" }).mode, "revoked");
  assert.equal(state(31, { ...payload, status: "trial", licenseExpiresAt: iso(30) }).mode, "expired");
  assert.equal(state(36, { ...payload, kind: "offline", licenseExpiresAt: iso(35) }).mode, "expired");
});
