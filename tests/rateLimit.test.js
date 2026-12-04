const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRateLimiter } = require("../backend/rateLimit.js");

test("allows exactly `limit` calls per window, then rejects", () => {
  let now = 0;
  const take = createRateLimiter({ limit: 3, windowMs: 1000, now: () => now });
  assert.equal(take(), true);
  assert.equal(take(), true);
  assert.equal(take(), true);
  assert.equal(take(), false);
  assert.equal(take(), false);
});

test("the window slides: calls become allowed again after windowMs", () => {
  let now = 0;
  const take = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.equal(take(), true);
  now = 500;
  assert.equal(take(), true);
  assert.equal(take(), false);

  now = 1000; // first call (t=0) has left the window
  assert.equal(take(), true);
  now = 1499;
  assert.equal(take(), false); // t=500 still inside
  now = 1500;
  assert.equal(take(), true);
});

test("rate limiter validates its configuration", () => {
  assert.throws(() => createRateLimiter({}), /limit/i);
  assert.throws(() => createRateLimiter({ limit: 0, windowMs: 1 }), /limit/i);
  assert.throws(() => createRateLimiter({ limit: 1, windowMs: 0 }), /window/i);
});
