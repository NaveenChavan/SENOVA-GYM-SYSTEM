/**
 * Sliding-window rate limiter for IPC channels that must never be spammed
 * (D-06: `renderer-error` is limited to 5 per minute).
 *
 * Pure logic, no Electron: main.js creates one limiter per channel and passes
 * the result of take() to the caller. Timestamps are injected so tests never
 * sleep.
 */
function createRateLimiter({ limit, windowMs, now = () => Date.now() } = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("createRateLimiter requires a positive integer limit.");
  }
  if (!Number.isInteger(windowMs) || windowMs < 1) {
    throw new Error("createRateLimiter requires a positive integer windowMs.");
  }

  let hits = [];

  return function take() {
    const current = now();
    const cutoff = current - windowMs;
    hits = hits.filter((at) => at > cutoff);
    if (hits.length >= limit) return false;
    hits.push(current);
    return true;
  };
}

module.exports = { createRateLimiter };
