/**
 * Offline licensing.
 *
 * A license key is  base64url(JSON payload) + "." + base64url(Ed25519 signature)
 * with payload { gymName, plan, issuedAt, expiresAt } (dates YYYY-MM-DD, valid
 * THROUGH expiresAt). The app embeds only the public key; the private key
 * stays with the vendor (tools/make-license.js).
 *
 * HONEST LIMITS: this is deterrence, not DRM. Everything runs on the
 * customer's PC, so a determined person can patch the app, reset the trial by
 * deleting gym.db, or roll back the clock (we only guard against the clock
 * going backwards between runs). It stops casual sharing of keys and gives the
 * owner a clear commercial boundary. Expiry never deletes data: the app falls
 * back to a read-only mode (view and export only).
 */
const { addDays, isDateStr, isExpired, daysBetween } = require("../shared/dates.js");
const { signEnvelope: signLicense, verifyEnvelope } = require("./signedEnvelope.js");

const TRIAL_DAYS = 30;

/**
 * Verifies signature and payload shape. Returns { payload } or { error }.
 * Does not check expiry (see computeLicenseState).
 */
function verifyLicense(licenseKey, publicKeyPem) {
  if (!publicKeyPem) return { error: "License checking is not configured in this build." };
  const payload = verifyEnvelope(licenseKey, publicKeyPem);
  if (!payload) return { error: "That license key is not valid." };
  if (!payload.gymName || !payload.plan || !isDateStr(payload.issuedAt) || !isDateStr(payload.expiresAt)) {
    return { error: "That license key is incomplete." };
  }
  return { payload };
}

/** The clock may not go backwards between runs: use the later of today and the last date seen. */
function effectiveToday(today, lastSeen) {
  return isDateStr(lastSeen) && lastSeen > today ? lastSeen : today;
}

/**
 * Pure state machine.
 *  licensed: verified, unexpired license
 *  trial:    within TRIAL_DAYS of trialStart
 *  expired:  neither; the app runs read-only
 */
function computeLicenseState({ trialStart, license, today }) {
  if (license && !isExpired(license.expiresAt, today)) {
    return {
      mode: "licensed",
      readOnly: false,
      plan: license.plan,
      gymName: license.gymName,
      expiresAt: license.expiresAt,
      daysLeft: daysBetween(today, license.expiresAt),
    };
  }
  const trialEnd = isDateStr(trialStart) ? addDays(trialStart, TRIAL_DAYS) : today;
  if (!isExpired(trialEnd, today)) {
    return { mode: "trial", readOnly: false, expiresAt: trialEnd, daysLeft: daysBetween(today, trialEnd) };
  }
  return {
    mode: "expired",
    readOnly: true,
    expiresAt: license ? license.expiresAt : trialEnd,
    daysLeft: 0,
    reason: license ? "license-expired" : "trial-ended",
  };
}

// ─── Storage (app_state table: not reachable from the renderer's save-settings) ───

function ensureLicenseSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT)`);
}

function getState(db, key) {
  return db.prepare(`SELECT value FROM app_state WHERE key = ?`).get(key)?.value ?? null;
}

function setState(db, key, value) {
  db.prepare(`INSERT INTO app_state (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
    WHERE app_state.value IS NOT excluded.value`).run(key, value);
}

/** First run anchors the trial; later runs never move it. */
function ensureTrialStart(db, today) {
  if (!getState(db, "trialStart")) setState(db, "trialStart", today);
}

/** Current state for this database, advancing the "last seen" date. */
function getLicenseState(db, today, publicKeyPem) {
  const day = effectiveToday(today, getState(db, "lastSeen"));
  setState(db, "lastSeen", day);
  const stored = getState(db, "license");
  const verified = stored ? verifyLicense(stored, publicKeyPem) : null;
  return computeLicenseState({
    trialStart: getState(db, "trialStart"),
    license: verified?.payload ?? null,
    today: day,
  });
}

/** Verifies and stores a license key. Returns { error } or { success: true }. */
function activateLicense(db, licenseKey, publicKeyPem) {
  const result = verifyLicense(licenseKey, publicKeyPem);
  if (result.error) return { error: result.error };
  setState(db, "license", String(licenseKey).trim());
  return { success: true };
}

module.exports = {
  TRIAL_DAYS,
  signLicense,
  verifyLicense,
  effectiveToday,
  computeLicenseState,
  ensureLicenseSchema,
  ensureTrialStart,
  getLicenseState,
  activateLicense,
};
