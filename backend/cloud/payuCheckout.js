const { randomUUID, createPublicKey } = require("node:crypto");
const { indianMobileDigits } = require("../../shared/phone.js");
const { openPayuTestCheckout } = require("./payuBrowser.js");

const STATE_KEY = "payuTestOrder";
const prices = { monthly: 50000, annual: 500000 };
const orderIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ownerError = () => new Error("Unlock as Owner and try again.");

function sandboxLicenseKey({ mode, packaged, pem }) {
  if (mode !== "local" || packaged || !pem) return undefined;
  const publicPem = pem.replaceAll("\\n", "\n").trim();
  if (!publicPem.startsWith("-----BEGIN PUBLIC KEY-----")) throw new Error("Use the sandbox public key.");
  const key = createPublicKey(publicPem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("The local sandbox signing key must be Ed25519.");
  return key.export({ format: "pem", type: "spki" });
}

function safeOrder(order, expected) {
  if (!order || !orderIdPattern.test(order.id) || order.plan !== expected.plan ||
      order.amountPaise !== prices[order.plan] || (expected.id && expected.id !== order.id) ||
      !["pending", "failed", "paid"].includes(order.status) ||
      (order.status === "paid" && (typeof order.licenseExpiresAt !== "string" || !Number.isFinite(Date.parse(order.licenseExpiresAt))))) {
    throw new Error("The sandbox returned an invalid order.");
  }
  const { id, plan, amountPaise, status, licenseExpiresAt } = order;
  return { id, plan, amountPaise, status, licenseExpiresAt: status === "paid" ? licenseExpiresAt : null };
}

function createPayuCheckout({ client, accountAccess, refresh, returnOrigin, openExternal }) {
  let active = false;
  return async function run({ source, authorized, action, plan, phone }) {
    if (!authorized()) throw ownerError();
    if (active) throw new Error("Checkout is already updating.");
    active = true;
    try {
      const { token, accountId } = accountAccess();
      const canContinue = () => {
        if (!authorized()) return false;
        try {
          const current = accountAccess();
          return current.accountId === accountId && current.token === token;
        } catch { return false; }
      };
      const stored = source.prepare("SELECT value FROM app_state WHERE key = ?").pluck().get(STATE_KEY);
      const last = stored ? JSON.parse(stored) : null;
      let record = last?.accountId === accountId && last.returnOrigin === returnOrigin ? last : null;
      const save = () => source.prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)")
        .run(STATE_KEY, JSON.stringify(record));
      if (action === "check") {
        if (!record?.id) return { order: null };
        const order = safeOrder(await client.payuVerifyOrder(token, record.id), record);
        if (!canContinue()) throw ownerError();
        if (order.status !== "paid") return { order };
        try {
          const updated = await refresh({ authorized: canContinue, actorRole: "owner" });
          if (!canContinue()) throw ownerError();
          return { order, licenseUpdated: updated };
        } catch {
          if (!canContinue()) throw ownerError();
          return { order, licenseUpdated: false };
        }
      }
      const previous = record?.id ? safeOrder(await client.payuGetOrder(token, record.id), record) : null;
      if (!canContinue()) throw ownerError();
      if (action === "load") return previous || !record ? { order: previous } : { order: null, incompletePlan: record.plan };
      if (action !== "start" || (plan !== "monthly" && plan !== "annual")) throw new Error("Choose a subscription plan.");
      const mobile = typeof phone === "string" && phone.length <= 32 ? indianMobileDigits(phone) : null;
      if (!mobile || !/^[6-9]\d{9}$/.test(mobile)) throw new Error("Enter a valid Indian mobile number for the sandbox.");

      if (previous?.status === "pending" || (!previous && record)) {
        if (record.plan !== plan) throw new Error("Check the existing test order before changing plans.");
      } else {
        record = { accountId, returnOrigin, plan, requestKey: randomUUID() };
        save();
      }
      const response = await client.payuCreateOrder(token, { plan, phone: mobile }, record.requestKey);
      if (!canContinue()) throw ownerError();
      const order = safeOrder(response.order, record);
      record.id = order.id;
      save();
      if (order.status !== "pending") return { order };
      await openPayuTestCheckout(response.checkout, { openExternal, authorized: canContinue, returnOrigin });
      return { order, browserOpened: true };
    } finally {
      active = false;
    }
  };
}

module.exports = { createPayuCheckout, sandboxLicenseKey };
