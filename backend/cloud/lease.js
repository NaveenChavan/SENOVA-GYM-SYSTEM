const { verifyEnvelope } = require("../signedEnvelope.js");

const DAY_MS = 86_400_000;
const PREACTIVATION_DAYS = 7;
const LEASE_DAYS = 35;
const GRACE_DAYS = 10;
const MACHINE_HASH = /^[0-9a-f]{64}$/;
const STATES = ["active", "trial", "expired", "revoked"];

function leaseTime(value) {
  if (typeof value !== "string") return NaN;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === value ? epoch : NaN;
}

function validLease(payload) {
  if (payload.v !== 1 || !["lease", "offline"].includes(payload.kind) || !STATES.includes(payload.status)) return false;
  if (![payload.accountId, payload.email, payload.plan].every((part) => typeof part === "string" && part.length > 0 && part.length <= 320)) return false;
  if (typeof payload.machineHash !== "string" || !MACHINE_HASH.test(payload.machineHash)) return false;
  if (typeof payload.features?.cloudBackup !== "boolean") return false;
  const issued = leaseTime(payload.issuedAt);
  const until = leaseTime(payload.leaseUntil);
  return [issued, until, leaseTime(payload.licenseExpiresAt)].every(Number.isFinite)
    && until >= issued && (payload.kind === "offline" || until - issued <= LEASE_DAYS * DAY_MS);
}

function verifyMachineLease(token, publicKey, machineHash) {
  if (!publicKey) return { error: "License verification is not configured in this build." };
  const payload = verifyEnvelope(token, publicKey);
  if (!payload || !validLease(payload)) return { error: "That is not a valid signed license." };
  if (payload.machineHash !== machineHash) return { error: "This license is for a different PC." };
  return { payload };
}

function computeLeaseState({ now, firstRunAt, lastSeen, lease }) {
  const clock = Math.max(now, Number.isFinite(lastSeen) ? lastSeen : now);
  if (!lease) {
    const cutoff = firstRunAt + PREACTIVATION_DAYS * DAY_MS;
    if (!Number.isFinite(firstRunAt) || clock >= cutoff) return { mode: "read-only", readOnly: true, reason: "activation-required" };
    return { mode: "unactivated", readOnly: false, daysLeft: Math.ceil((cutoff - clock) / DAY_MS) };
  }
  const info = { plan: lease.plan, expiresAt: lease.licenseExpiresAt, features: lease.features };
  const expiry = leaseTime(lease.licenseExpiresAt);
  const until = leaseTime(lease.leaseUntil);
  if (lease.status === "revoked") return { ...info, mode: "revoked", readOnly: true, reason: "license-revoked" };
  if (lease.status === "expired" || clock > expiry) return { ...info, mode: "expired", readOnly: true, reason: "license-expired" };
  if (clock < leaseTime(lease.issuedAt)) return { ...info, mode: "read-only", readOnly: true, reason: "clock-before-license" };
  if (lease.kind === "offline" || clock <= until) {
    return { ...info, mode: lease.status, readOnly: false, daysLeft: Math.ceil((expiry - clock) / DAY_MS) };
  }
  const graceEnds = Math.min(until + GRACE_DAYS * DAY_MS, expiry);
  if (clock <= graceEnds) return { ...info, mode: "offline-grace", readOnly: false, daysLeft: Math.ceil((graceEnds - clock) / DAY_MS) };
  return { ...info, mode: "read-only", readOnly: true, reason: "lease-expired" };
}

module.exports = { DAY_MS, LEASE_DAYS, verifyMachineLease, computeLeaseState };
