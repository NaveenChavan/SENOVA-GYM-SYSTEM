const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const lic = require("../backend/license.js");
const { makeTempDb } = require("./helpers.js");

const pair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  return { pub: publicKey.export({ type: "spki", format: "pem" }), priv: privateKey.export({ type: "pkcs8", format: "pem" }) };
};
const payload = { gymName: "Fit Zone", plan: "ANNUAL", issuedAt: "2025-01-01", expiresAt: "2025-12-31" };

test("a signed license verifies and returns its payload", () => {
  const { pub, priv } = pair();
  const key = lic.signLicense(payload, priv);
  assert.deepEqual(lic.verifyLicense(key, pub).payload, payload);
  assert.deepEqual(lic.verifyLicense(`  ${key}\n`, pub).payload, payload, "whitespace from copy/paste is tolerated");
});

test("tampered payload, wrong key, garbage and missing public key are all rejected", () => {
  const a = pair();
  const b = pair();
  const key = lic.signLicense(payload, a.priv);
  const [body, sig] = key.split(".");

  const forged = Buffer.from(JSON.stringify({ ...payload, expiresAt: "2099-12-31" })).toString("base64url");
  assert.ok(lic.verifyLicense(`${forged}.${sig}`, a.pub).error);
  assert.ok(lic.verifyLicense(key, b.pub).error, "signed by a different key");
  for (const junk of ["", "abc", "a.b.c", null, undefined, `${body}.`]) assert.ok(lic.verifyLicense(junk, a.pub).error, String(junk));
  assert.match(lic.verifyLicense(key, null).error, /not configured/);
});

test("a correctly signed payload with missing fields is refused", () => {
  const { pub, priv } = pair();
  const key = lic.signLicense({ gymName: "X" }, priv);
  assert.match(lic.verifyLicense(key, pub).error, /incomplete/);
});

const state = (o) => lic.computeLicenseState(o);

test("trial: 30 days from first run, valid through the last day, then read-only", () => {
  assert.deepEqual(state({ trialStart: "2025-01-01", license: null, today: "2025-01-01" }), { mode: "trial", readOnly: false, expiresAt: "2025-01-31", daysLeft: 30 });
  assert.equal(state({ trialStart: "2025-01-01", license: null, today: "2025-01-31" }).mode, "trial");
  assert.equal(state({ trialStart: "2025-01-01", license: null, today: "2025-01-31" }).daysLeft, 0);
  const after = state({ trialStart: "2025-01-01", license: null, today: "2025-02-01" });
  assert.deepEqual([after.mode, after.readOnly, after.reason], ["expired", true, "trial-ended"]);
});

test("a valid license beats an ended trial; an expired license falls back to read-only", () => {
  const ok = state({ trialStart: "2024-01-01", license: payload, today: "2025-06-01" });
  assert.deepEqual([ok.mode, ok.readOnly, ok.plan], ["licensed", false, "ANNUAL"]);
  assert.equal(state({ trialStart: "2024-01-01", license: payload, today: "2025-12-31" }).mode, "licensed");
  const lapsed = state({ trialStart: "2024-01-01", license: payload, today: "2026-01-01" });
  assert.deepEqual([lapsed.mode, lapsed.readOnly, lapsed.reason], ["expired", true, "license-expired"]);
});

test("clock rollback: the later of today and the last date seen wins", () => {
  assert.equal(lic.effectiveToday("2025-01-10", "2025-03-01"), "2025-03-01");
  assert.equal(lic.effectiveToday("2025-03-02", "2025-03-01"), "2025-03-02");
  assert.equal(lic.effectiveToday("2025-03-02", null), "2025-03-02");
});

test("database flow: trial anchored once, activation stored, rollback cannot revive an ended trial", () => {
  const { pub, priv } = pair();
  const t = makeTempDb();
  lic.ensureLicenseSchema(t.db);
  lic.ensureTrialStart(t.db, "2025-01-01");
  lic.ensureTrialStart(t.db, "2025-02-15"); // a later start must not move the anchor

  assert.equal(lic.getLicenseState(t.db, "2025-01-10", pub).mode, "trial");
  assert.equal(lic.getLicenseState(t.db, "2025-02-05", pub).mode, "expired");
  assert.equal(lic.getLicenseState(t.db, "2025-01-10", pub).mode, "expired", "setting the clock back does not help");

  assert.ok(lic.activateLicense(t.db, "garbage", pub).error);
  assert.equal(lic.getLicenseState(t.db, "2025-02-05", pub).mode, "expired", "failed activation changes nothing");
  assert.deepEqual(lic.activateLicense(t.db, lic.signLicense(payload, priv), pub), { success: true });
  assert.equal(lic.getLicenseState(t.db, "2025-02-05", pub).mode, "licensed");
  t.cleanup();
});

test("tools/make-license.js: keypair init, signing from an env key path, no key = clear failure", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-lic-"));
  const tool = path.join(__dirname, "..", "tools", "make-license.js");
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  const run = (args, extraEnv = {}) =>
    execFileSync(process.execPath, [tool, ...args], { env: { ...env, ...extraEnv }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  const out = run(["--init-keypair", dir]);
  const pubPem = out.slice(out.indexOf("-----BEGIN PUBLIC KEY-----"));
  assert.ok(fs.existsSync(path.join(dir, "private.pem")));
  assert.throws(() => run(["--init-keypair", dir]), /already exists/);

  const key = run(["--gym", "Fit Zone", "--plan", "ANNUAL", "--expires", "2026-12-31", "--issued", "2026-01-01"], { SENOVA_LICENSE_PRIVATE_KEY_PATH: path.join(dir, "private.pem") }).trim();
  assert.equal(lic.verifyLicense(key, pubPem).payload.gymName, "Fit Zone");

  assert.throws(() => run(["--gym", "A", "--plan", "B", "--expires", "2026-12-31"], { SENOVA_LICENSE_PRIVATE_KEY_PATH: "" }), /SENOVA_LICENSE_PRIVATE_KEY_PATH/);
  assert.throws(() => run(["--gym", "A", "--plan", "B", "--expires", "soon"], { SENOVA_LICENSE_PRIVATE_KEY_PATH: path.join(dir, "private.pem") }), /YYYY-MM-DD/);
  fs.rmSync(dir, { recursive: true, force: true });
});
