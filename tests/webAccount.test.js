const { test } = require("node:test");
const assert = require("node:assert/strict");

test("web account errors do not identify registered emails or show provider messages", async () => {
  const { authFeedback, resetFeedback } = await import("../cloud/account/public/auth-policy.mjs");
  const privateErrors = ["auth/user-not-found", "auth/wrong-password", "auth/invalid-credential", "auth/user-disabled"];
  for (const code of privateErrors) {
    assert.deepEqual(authFeedback({ code, message: "private address@example.test" }, "signin"),
      { message: "Could not sign in. Check your details and try again.", retryAfter: 0 });
  }
  assert.equal(authFeedback({ code: "auth/email-already-in-use" }, "signup").message,
    authFeedback({}, "signup").message);
  assert.deepEqual(resetFeedback({ code: "auth/user-not-found" }), resetFeedback());
});

test("provider throttling stops immediate retries and signup policy permits long passphrases", async () => {
  const { authFeedback, signupPasswordValid } = await import("../cloud/account/public/auth-policy.mjs");
  assert.equal(authFeedback({ code: "auth/too-many-requests" }, "signin").retryAfter, 60_000);
  assert.equal(authFeedback({ code: "auth/popup-closed-by-user" }, "google").retryAfter, 0);
  assert.equal(signupPasswordValid("short"), false);
  assert.equal(signupPasswordValid("a long mixed case passphrase"), true);
  assert.equal(signupPasswordValid(" ".repeat(20)), false);
});

test("five rejected passwords in a minute pause email sign-in across email edits", async () => {
  const { createEmailSignInLimit } = await import("../cloud/account/public/auth-policy.mjs");
  let now = 1_000;
  const limit = createEmailSignInLimit(() => now);
  for (const code of ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-credential"]) {
    assert.equal(limit.reject({ code }), 0);
    now += 1_000;
  }
  assert.equal(limit.reject({ code: "auth/invalid-credential" }), 60_000);
  now += 59_999;
  assert.equal(limit.remaining(), 1);
  now += 1;
  assert.equal(limit.remaining(), 0);
  assert.equal(limit.reject({ code: "auth/invalid-credential" }), 0);
});

test("email sign-in ignores network errors and forgets old or pre-success failures", async () => {
  const { createEmailSignInLimit } = await import("../cloud/account/public/auth-policy.mjs");
  let now = 1_000;
  const limit = createEmailSignInLimit(() => now);
  const invalid = { code: "auth/invalid-credential" };
  for (let attempt = 0; attempt < 4; attempt += 1) assert.equal(limit.reject(invalid), 0);
  assert.equal(limit.reject({ code: "auth/network-request-failed" }), 0);
  now += 60_000;
  for (let attempt = 0; attempt < 4; attempt += 1) assert.equal(limit.reject(invalid), 0);
  limit.clear();
  assert.equal(limit.reject(invalid), 0);
});

test("account configuration exposes only the public web API key", async () => {
  const { default: worker } = await import("../cloud/account/worker.mjs");
  const endpoint = "https://account.example.test/firebase-config.json";
  const key = "AIza" + "x".repeat(35);
  const env = { FIREBASE_WEB_API_KEY: key, UNRELATED_SECRET: "do not return" };
  const response = await worker.fetch(new Request(endpoint), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { apiKey: key });
  assert.equal((await worker.fetch(new Request(endpoint), {})).status, 503);
  assert.equal((await worker.fetch(new Request(endpoint, { method: "POST" }), env)).status, 405);
});

test("account Worker redirects public HTTP before serving login assets or config", async () => {
  const { default: worker } = await import("../cloud/account/worker.mjs");
  const env = { ASSETS: { fetch: () => { assert.fail("HTTP reached the assets binding"); } } };
  const origin = "account.example.test";
  for (const path of ["/?preview=1", "/account.mjs", "/firebase-config.json"]) {
    const response = await worker.fetch(new Request(`http://${origin}${path}`), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("location"), `https://${origin}${path}`);
  }
});

test("account Worker serves secure assets with HSTS and permits local development", async () => {
  const { default: worker } = await import("../cloud/account/worker.mjs");
  const env = {
    ASSETS: { fetch: () => new Response("login", { headers: { "Content-Security-Policy": "default-src 'none'" } }) },
    FIREBASE_WEB_API_KEY: "AIza" + "x".repeat(35),
  };
  const asset = await worker.fetch(new Request("https://account.example.test/"), env);
  assert.equal(await asset.text(), "login");
  assert.equal(asset.headers.get("content-security-policy"), "default-src 'none'");
  assert.equal(asset.headers.get("strict-transport-security"), "max-age=31536000");
  const config = await worker.fetch(new Request("https://account.example.test/firebase-config.json"), env);
  assert.equal(config.headers.get("strict-transport-security"), "max-age=31536000");
  const local = await worker.fetch(new Request("http://127.0.0.1:4179/"), env);
  assert.equal(await local.text(), "login");
  assert.equal(local.headers.get("strict-transport-security"), null);
});
