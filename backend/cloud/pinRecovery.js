const { verifyEnvelope } = require("../signedEnvelope.js");
const { DAY_MS } = require("./lease.js");

const USED_KEY = "pinResetUsed";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function parseInstant(value) {
  if (typeof value !== "string") return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

function validateResetCode(code, { publicKey, machineHash, now }) {
  if (!publicKey) throw new Error("Offline PIN recovery is unavailable in this build. Contact support.");
  const grant = verifyEnvelope(code, publicKey);
  if (grant?.v !== 1 || grant.kind !== "owner-pin-reset" || typeof grant.jti !== "string" || !UUID_V4.test(grant.jti)) {
    throw new Error("This is not a valid Owner PIN reset code.");
  }
  if (grant.machineHash !== machineHash) throw new Error("This reset code is for a different PC.");
  const issued = parseInstant(grant.issuedAt);
  const expires = parseInstant(grant.expiresAt);
  if (expires - issued !== DAY_MS || now < issued || now >= expires) {
    throw new Error("This reset code is outside its 24-hour window. Check the PC clock or request a new code.");
  }
  return { jti: grant.jti, expires };
}

// Runs within the transaction that changes the PIN. Keep redeemed codes until
// their signed expiry and store the replay history only in this installation.
function consumeResetCode(db, { jti, expires }, now) {
  const raw = db.prepare("SELECT value FROM app_state WHERE key = ?").pluck().get(USED_KEY);
  const used = (raw ? JSON.parse(raw) : []).filter((entry) => entry.expires > now);
  if (used.some((entry) => entry.jti === jti)) throw new Error("This reset code has already been used.");
  used.push({ jti, expires });
  db.prepare("INSERT OR REPLACE INTO app_state VALUES (?, ?)").run(USED_KEY, JSON.stringify(used));
}

function requireFreshGoogleAccount(account, { expectedId, startedAt, now }) {
  if (!expectedId || account?.id !== expectedId) throw new Error("Use the Google account already linked to this PC.");
  const authenticated = account.authTime;
  if (!Number.isSafeInteger(authenticated) || authenticated < Math.floor(startedAt / 1000) || authenticated > Math.floor(now / 1000) + 5) {
    throw new Error("Google did not confirm a fresh sign-in. Sign out of that Google account in your browser, then try again.");
  }
}

module.exports = { validateResetCode, consumeResetCode, requireFreshGoogleAccount };
