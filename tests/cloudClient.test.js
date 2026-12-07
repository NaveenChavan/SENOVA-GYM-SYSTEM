const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("local cloud requests refuse remote targets and reuse the idempotency key across retries", async () => {
  const { createHttpCloudClient } = require("../backend/cloud/client.js");
  assert.throws(() => createHttpCloudClient({ mode: "local", baseUrl: "https://remote.invalid" }), /loopback/i);
  assert.throws(() => createHttpCloudClient({ mode: "live", baseUrl: "http://remote.invalid" }), /HTTPS/i);
  const seen = [];
  const client = createHttpCloudClient({ mode: "local", baseUrl: "http://127.0.0.1:8787", sleep: async () => {},
    fetchImpl: async (url, options) => {
      seen.push([String(url), options.headers["Idempotency-Key"], options.redirect]);
      if (seen.length === 1) return new Response("", { status: 503 });
      return Response.json({ lease: "fixture" });
    },
  });
  assert.deepEqual(await client.activate("fixture-token", { machineHash: "a".repeat(64) }), { lease: "fixture" });
  assert.equal(seen.length, 2);
  assert.equal(seen[0][0], "http://127.0.0.1:8787/v1/license/activate");
  assert.equal(seen[0][1], seen[1][1]);
  assert.ok(seen[0][1]);
  assert.equal(seen[1][2], "error");
});

test("Google PKCE loopback sends just the ID token and nonce to the app", async () => {
  const { googleSignIn } = require("../backend/cloud/googleOAuth.js");
  let authorization;
  const result = await googleSignIn({
    clientId: "test-client.apps.googleusercontent.com",
    freshAuthentication: true,
    async openExternal(url) {
      authorization = new URL(url);
      const params = authorization.searchParams;
      const redirect = new URL(params.get("redirect_uri"));
      assert.equal(authorization.origin, "https://accounts.google.com");
      assert.equal(params.get("scope"), "openid email profile");
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.deepEqual(JSON.parse(params.get("claims")), { id_token: { auth_time: { essential: true } } });
      assert.equal(redirect.hostname, "127.0.0.1");
      redirect.searchParams.set("state", params.get("state"));
      redirect.searchParams.set("code", "fixture-code");
      assert.equal((await fetch(redirect)).status, 200);
    },
    async fetchImpl(url, { body, redirect }) {
      assert.equal(String(url), "https://oauth2.googleapis.com/token");
      assert.equal(redirect, "error");
      assert.equal(body.get("code"), "fixture-code");
      assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
        authorization.searchParams.get("code_challenge"));
      return Response.json({ id_token: "fixture-identity", access_token: "discard", refresh_token: "discard" });
    },
  });
  assert.deepEqual(result, { idToken: "fixture-identity", nonce: authorization.searchParams.get("nonce") });
});

test("a callback with the wrong state fails before the token exchange", async () => {
  const { googleSignIn } = require("../backend/cloud/googleOAuth.js");
  await assert.rejects(googleSignIn({
    clientId: "fixture",
    async openExternal(url) {
      const redirect = new URL(new URL(url).searchParams.get("redirect_uri"));
      redirect.searchParams.set("state", "wrong");
      redirect.searchParams.set("code", "fake-code");
      assert.equal((await fetch(redirect)).status, 400);
    },
    fetchImpl() { assert.fail("attempted to exchange a mismatched callback"); },
  }), /sign-in could not be confirmed/i);
});

test("session storage encrypts only the opaque token and refuses an unprotected credential backend", (t) => {
  const { createSessionStore } = require("../backend/cloud/sessionStore.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-session-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let storedToken;
  const token = randomBytes(32).toString("base64url");
  const adapter = {
    isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret",
    encryptString(value) { storedToken = value; return Buffer.from("sealed fixture"); },
    decryptString() { return storedToken; },
  };
  const store = createSessionStore({ dir, safeStorage: adapter });
  assert.equal(store.read(), null);
  store.write(token);
  assert.equal(storedToken, token);
  assert.equal(store.read(), token);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "session.bin"), "utf8"), new RegExp(token));
  const unprotected = createSessionStore({ dir, safeStorage: { ...adapter, getSelectedStorageBackend: () => "basic_text" } });
  assert.throws(() => unprotected.write(token), /credential store/i);
  assert.equal(unprotected.read(), null);
  store.clear();
  assert.equal(fs.existsSync(path.join(dir, "session.bin")), false);
});

test("mock cloud issues signed grants, enforces two machines and reports revocation", async () => {
  const { createMockCloud } = require("../backend/cloud/mockCloud.js");
  const { verifyMachineLease, DAY_MS } = require("../backend/cloud/lease.js");
  let now = Date.UTC(2026, 11, 8);
  const mock = createMockCloud({ now: () => now });
  const first = "1".repeat(64);
  const second = "2".repeat(64);
  const third = "3".repeat(64);
  const { sessionToken } = await mock.client.google({ ...mock.mockIdentity(), machineHash: first });
  const activate = (machineHash) => mock.client.activate(sessionToken, { machineHash, appVersion: "fixture" });
  const trial = verifyMachineLease((await activate(first)).lease, mock.publicKey, first).payload;
  assert.equal(trial.status, "trial");
  assert.equal(Date.parse(trial.licenseExpiresAt) - now, 30 * DAY_MS);
  await activate(second);
  await assert.rejects(activate(third), { code: "MACHINE_LIMIT" });
  mock.setLicense({ status: "revoked" });
  now += DAY_MS;
  const revoked = await mock.client.refresh(sessionToken, { machineHash: first });
  assert.equal(verifyMachineLease(revoked.lease, mock.publicKey, first).payload.status, "revoked");
  await mock.client.logout(sessionToken);
  await assert.rejects(mock.client.status(sessionToken), { status: 401 });
});
