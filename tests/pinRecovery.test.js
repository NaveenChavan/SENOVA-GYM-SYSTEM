const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, generateKeyPairSync } = require("node:crypto");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { signEnvelope } = require("../backend/signedEnvelope.js");
const { createRoleSession } = require("../backend/roleSession.js");
const { validateResetCode, consumeResetCode, requireFreshGoogleAccount } = require("../backend/cloud/pinRecovery.js");

const hash = "a".repeat(64);
const start = Date.UTC(2026, 11, 8);
const keys = generateKeyPairSync("ed25519");
const day = 86_400_000;

function issue(change = {}) {
  return signEnvelope({
    v: 1, kind: "owner-pin-reset", jti: randomUUID(), machineHash: hash, issuedAt: new Date(start).toISOString(),
    expiresAt: new Date(start + day).toISOString(), ...change,
  }, keys.privateKey);
}

test("offline recovery requires a valid 24-hour reset signature on this machine", () => {
  const verify = (token, now = start) => validateResetCode(token, { publicKey: keys.publicKey, machineHash: hash, now });
  for (const [token, now] of [
    [issue({ kind: "offline" })], [issue({ machineHash: "b".repeat(64) })], [issue({ jti: "bad" })],
    [issue({ expiresAt: new Date(start + day + 1).toISOString() })],
    [issue(), start - 1], [issue(), start + day], [issue().split(".")[0] + ".invalid"],
  ]) assert.throws(() => verify(token, now));
  assert.ok(verify(issue(), start + day - 1).jti);
});

test("reset replaces the PIN, clears lockout and consumes the code with the PIN change", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const roles = createRoleSession({ getDb: () => db, now: () => start });
  t.after(roles.lock);
  roles.setupOwner("123456");
  roles.setStaffPin("345678");
  const token = issue();
  const authorize = (source) => consumeResetCode(source, validateResetCode(token, {
    publicKey: keys.publicKey, machineHash: hash, now: start,
  }), start);
  assert.equal(roles.recoverOwnerPin("456789", authorize, "offline").success, false);
  roles.lock();
  for (let attempt = 0; attempt < 5; attempt += 1) roles.unlock("owner", "999999");
  assert.ok(roles.status().retryAfterMs > 0);
  assert.equal(roles.recoverOwnerPin("345678", authorize, "offline").success, false);
  db.exec(`CREATE TRIGGER fail_reset_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'fixture'); END`);
  assert.throws(() => roles.recoverOwnerPin("456789", authorize, "offline"), /fixture/);
  assert.equal(roles.getRole(), null);
  assert.ok(roles.status().retryAfterMs > 0);
  db.exec("DROP TRIGGER fail_reset_audit");
  assert.equal(roles.recoverOwnerPin("456789", authorize, "offline").success, true);
  assert.equal(roles.status().retryAfterMs, 0);
  assert.equal(db.prepare("SELECT action FROM audit_log").pluck().get(), "session.recoverOwner");
  roles.lock();
  assert.throws(() => roles.recoverOwnerPin("567890", authorize, "offline"), /already been used/);
  assert.equal(roles.unlock("owner", "123456").success, false);
  assert.equal(roles.unlock("owner", "456789").success, true);
});

test("Google recovery accepts only fresh authenticated time for the enrolled account", () => {
  const input = { expectedId: "linked", startedAt: start, now: start + 50_000 };
  for (const account of [
    { id: "another", authTime: start / 1000 + 1 }, { id: "linked" }, { id: "linked", authTime: start / 1000 - 60 },
    { id: "linked", authTime: start / 1000 + 120 }, { id: "linked", authTime: "1893350000" },
  ]) assert.throws(() => requireFreshGoogleAccount(account, input));
  assert.doesNotThrow(() => requireFreshGoogleAccount({ id: "linked", authTime: start / 1000 + 1 }, input));
});

test("Google recovery links to the saved identity, requests fresh auth and leaves the app token alone", async (t) => {
  const { createLicenseRuntime } = require("../backend/cloud/licenseRuntime.js");
  const { db, dir, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  db.prepare("INSERT INTO cloud_account VALUES (1, ?, ?, ?, ?)").run("fixture", "owner@example.invalid", "fixture", "fixture");
  const released = [];
  let account = { id: "fixture" };
  const runtime = createLicenseRuntime({
    getDb: () => db, dir, getMachineHash: () => hash, now: () => start,
    async identify(options) {
      assert.deepEqual(options, { freshAuthentication: true });
      return { idToken: "fixture", nonce: "nonce" };
    },
    client: {
      async google(input) {
        assert.deepEqual(input, { idToken: "fixture", nonce: "nonce", machineHash: hash });
        return { account, sessionToken: "temporary-recovery" };
      },
      async logout(token) { released.push(token); },
    },
    sessions: { write: () => assert.fail("PIN recovery cannot replace the app token") },
  });
  const authorized = (source) => source === db;
  assert.equal(runtime.googleRecoveryAvailable(db), true);
  await assert.rejects(runtime.verifyGoogleRecovery(db, authorized), /fresh sign-in/);
  account = { id: "fixture", authTime: start / 1000 };
  const authorizePin = await runtime.verifyGoogleRecovery(db, authorized);
  assert.deepEqual(released, ["temporary-recovery", "temporary-recovery"]);
  db.prepare("UPDATE cloud_account SET accountId = ?").run("changed");
  assert.throws(() => authorizePin(db), /linked account changed/);
});
