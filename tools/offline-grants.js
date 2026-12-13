const { randomUUID } = require("node:crypto");
const { signEnvelope } = require("../backend/signedEnvelope.js");
const { DAY_MS } = require("../backend/cloud/lease.js");

function checkedPcId(machineHash) {
  const pcId = String(machineHash ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pcId)) throw new Error("Use the 64-character PC ID shown by SENOVA.");
  return pcId;
}

function issueOwnerPinReset({ machineHash, privateKey, now = Date.now() }) {
  return signEnvelope({
    v: 1,
    kind: "owner-pin-reset",
    jti: randomUUID(),
    machineHash: checkedPcId(machineHash),
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + DAY_MS).toISOString(),
  }, privateKey);
}

function issueOfflineLicense({ machineHash, accountId, email, plan, days, privateKey, now = Date.now() }) {
  if (!Number.isSafeInteger(days) || days < 1) throw new Error("Enter a positive whole number of days.");
  if (![accountId, email, plan].every((value) => typeof value === "string" && value.trim() && value.length <= 320)) {
    throw new Error("Provide an account ID, owner email and plan.");
  }
  const expiry = new Date(now + days * DAY_MS).toISOString();
  return signEnvelope({
    v: 1,
    kind: "offline",
    accountId: accountId.trim(),
    email: email.trim(),
    plan: plan.trim(),
    status: "active",
    machineHash: checkedPcId(machineHash),
    issuedAt: new Date(now).toISOString(),
    leaseUntil: expiry,
    licenseExpiresAt: expiry,
    features: { cloudBackup: false },
  }, privateKey);
}

module.exports = { issueOwnerPinReset, issueOfflineLicense };
