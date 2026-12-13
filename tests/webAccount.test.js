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
