const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync } = require("node:crypto");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { createMockCloud } = require("../backend/cloud/mockCloud.js");
const { createLicenseRuntime, createLicenseClock } = require("../backend/cloud/licenseRuntime.js");
const { signEnvelope } = require("../backend/signedEnvelope.js");
const { DAY_MS } = require("../backend/cloud/lease.js");

const machineHash = "a".repeat(64);
const start = Date.UTC(2026, 0, 1);

test("signed cloud grants are checked, retained offline and cannot roll back a revocation", async (t) => {
  const { db, dir, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  let time = start;
  let session;
  const cloud = createMockCloud({ now: () => time });
  const options = {
    getDb: () => db, dir, getMachineHash: () => machineHash, cloudPublicKey: cloud.publicKey,
    now: () => time, client: cloud.client, identify: cloud.mockIdentity,
    sessions: { read: () => session, write: (token) => { session = token; } },
  };
  const runtime = createLicenseRuntime(options);
  assert.equal(runtime.status().mode, "unactivated");
  await runtime.signIn(() => true);
  assert.equal(runtime.status().mode, "trial");
  const original = db.prepare("SELECT lastLeaseJson FROM cloud_account").pluck().get();
  time += DAY_MS;
  cloud.setLicense({ status: "revoked" });
  await runtime.refresh();
  assert.equal(runtime.status().mode, "revoked");
  cloud.client.refresh = async () => ({ lease: JSON.parse(original).token });
  await assert.rejects(runtime.refresh(), /older/);
  const restarted = createLicenseRuntime({ ...options, client: null });
  time = start;
  assert.equal(restarted.status().mode, "revoked");
  assert.equal(createLicenseClock({ dir, now: () => time })(), start + DAY_MS);
});

test("offline activation checks machine and expiry before replacing a key", (t) => {
  const { db, dir, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const keys = generateKeyPairSync("ed25519");
  const runtime = createLicenseRuntime({
    getDb: () => db, dir, getMachineHash: () => machineHash, offlinePublicKey: keys.publicKey, now: () => start,
  });
  const claims = {
    v: 1, kind: "offline", accountId: "fixture", email: "owner@example.invalid", plan: "annual", status: "active",
    machineHash, features: { cloudBackup: false }, issuedAt: new Date(start).toISOString(),
    leaseUntil: new Date(start + DAY_MS).toISOString(), licenseExpiresAt: new Date(start + DAY_MS).toISOString(),
  };
  assert.throws(() => runtime.activateOffline(signEnvelope({ ...claims, machineHash: "b".repeat(64) }, keys.privateKey)), /different PC/);
  runtime.activateOffline(signEnvelope(claims, keys.privateKey));
  assert.equal(runtime.status().mode, "active");
  assert.equal(db.prepare("SELECT action FROM audit_log").pluck().get(), "license.activate");
});

test("sign-in stops before activation if the Owner locks while Google sign-in is pending", async (t) => {
  const { db, dir, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const cloud = createMockCloud({ now: () => start });
  let authorized = true;
  const runtime = createLicenseRuntime({
    getDb: () => db, dir, getMachineHash: () => machineHash, client: cloud.client, cloudPublicKey: cloud.publicKey,
    identify: async () => { authorized = false; return cloud.mockIdentity(); }, now: () => start,
  });
  await assert.rejects(runtime.signIn(() => authorized), /Unlock as Owner/);
  assert.equal(db.prepare("SELECT COUNT(*) FROM cloud_account").pluck().get(), 0);
  assert.equal(db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
});
