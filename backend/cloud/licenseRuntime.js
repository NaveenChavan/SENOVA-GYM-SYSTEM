const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { appendAudit } = require("../audit.js");
const { requireFreshGoogleAccount } = require("./pinRecovery.js");
const { DAY_MS, verifyMachineLease, computeLeaseState } = require("./lease.js");

function createLicenseClock({ dir, now = Date.now }) {
  const file = path.join(dir, "license-clock");
  let highWater = 0;
  let saved = 0;
  try {
    saved = Number(fs.readFileSync(file, "utf8"));
    if (!Number.isSafeInteger(saved) || saved < 1) throw new Error("The license clock could not be read.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return (force = false) => {
    highWater = Math.max(now(), highWater, saved);
    if (!saved || highWater - saved >= 60_000 || (force && highWater > saved)) {
      const staged = path.join(dir, `license-clock-${randomUUID()}.pending`);
      try {
        fs.writeFileSync(staged, String(highWater), { mode: 0o600, flag: "wx" });
        fs.renameSync(staged, file);
        saved = highWater;
      } finally {
        fs.rmSync(staged, { force: true });
      }
    }
    return highWater;
  };
}

function readCloudAccount(db) {
  return db.prepare("SELECT * FROM cloud_account WHERE id = 1").get();
}

function createLicenseRuntime({
  getDb, dir, getMachineHash, offlinePublicKey, cloudPublicKey = offlinePublicKey,
  client, cloudEnabled = Boolean(client), identify, sessions, now = Date.now, legacyState,
}) {
  let clock;
  let machineHash;
  const readClock = (force) => (clock ??= createLicenseClock({ dir, now }))(force);
  const machine = () => (machineHash ??= getMachineHash());
  const offlineKey = (db) => db.prepare("SELECT value FROM app_state WHERE key = 'offlineLease'").pluck().get();

  function decode(token, key, kind) {
    const { payload, error } = verifyMachineLease(token, key, machine());
    if (!payload) throw new Error(error);
    if (payload.kind !== kind) throw new Error("This key is for a different activation method.");
    return payload;
  }

  function cachedLease(account) {
    const lease = decode(JSON.parse(account.lastLeaseJson).token, cloudPublicKey, "lease");
    if (lease.accountId !== account.accountId || lease.email !== account.email) throw new Error("The saved lease does not match this account.");
    return lease;
  }

  function status({ includeAccount = false } = {}) {
    const db = getDb();
    const account = readCloudAccount(db);
    const offline = offlineKey(db);
    const info = { cloudEnabled, ...(includeAccount && account ? { email: account.email } : {}) };
    if (!account && !offline && !cloudEnabled && legacyState) return { ...legacyState(), ...info };
    const current = readClock();
    let cloudLease;
    if (account) {
      try { cloudLease = cachedLease(account); } catch {
        return { ...info, mode: "read-only", readOnly: true, reason: "invalid-license" };
      }
    }
    let lease = cloudLease;
    if (offline && cloudLease?.status !== "revoked") {
      lease = decode(offline, offlinePublicKey, "offline");
      if (cloudLease && (lease.accountId !== cloudLease.accountId || computeLeaseState({ now: current, lease }).readOnly)) {
        lease = cloudLease;
      }
    }
    if (!lease) {
      db.prepare("INSERT OR IGNORE INTO app_state VALUES ('cloudFirstRunAt', ?)").run(String(current));
    }
    const firstRunAt = Number(db.prepare("SELECT value FROM app_state WHERE key = 'cloudFirstRunAt'").pluck().get());
    return { ...computeLeaseState({ now: current, firstRunAt, lease }), ...info };
  }

  function activateOffline(key) {
    const db = getDb();
    const token = typeof key === "string" ? key.trim() : "";
    const lease = decode(token, offlinePublicKey, "offline");
    const account = readCloudAccount(db);
    if (account) {
      const prior = cachedLease(account);
      if (prior.status === "revoked" || lease.accountId !== account.accountId) {
        throw new Error("Contact support to renew the license for this PC.");
      }
    }
    if (computeLeaseState({ now: readClock(), lease }).readOnly) throw new Error("This offline license is outside its valid dates.");
    const existing = offlineKey(db);
    if (existing === token) return;
    if (existing && Date.parse(lease.issuedAt) < Date.parse(decode(existing, offlinePublicKey, "offline").issuedAt)) {
      throw new Error("The offline license is older than the saved license.");
    }
    db.transaction(() => {
      db.prepare("INSERT OR REPLACE INTO app_state VALUES ('offlineLease', ?)").run(token);
      appendAudit(db, { action: "license.activate", entityType: "license", actorRole: "owner", after: { method: "offline" } });
    })();
  }

  function saveLease(db, { id, email }, token, sessionToken, actorRole) {
    const lease = decode(token, cloudPublicKey, "lease");
    if (lease.accountId !== id || lease.email !== email) throw new Error("The signed lease does not match this account.");
    const account = readCloudAccount(db);
    if (account && account.accountId !== id) throw new Error("Use the Google account already linked to this PC.");
    let prior;
    if (account) {
      try { prior = cachedLease(account); } catch { /* An invalid cached grant can be replaced by a verified one. */ }
    }
    if (prior && (lease.issuedAt < prior.issuedAt || (lease.issuedAt === prior.issuedAt && prior.status === "revoked" && lease.status !== "revoked"))) {
      throw new Error("The cloud returned an older lease.");
    }
    const refreshedAt = new Date(readClock()).toISOString();
    db.transaction(() => {
      db.prepare("INSERT OR REPLACE INTO cloud_account VALUES (1, ?, ?, ?, ?)").run(id, email, JSON.stringify({ token }), refreshedAt);
      if (sessionToken || prior?.status !== lease.status) {
        appendAudit(db, { action: sessionToken ? "license.activate" : "license.refresh", entityType: "license", actorRole, after: { method: "cloud", status: lease.status } });
      }
      if (sessionToken) sessions.write(sessionToken);
    })();
  }

  async function signIn(authorized) {
    if (!client || !identify) throw new Error("Cloud sign-in is unavailable.");
    if (sessions?.canWrite?.() === false) throw new Error("Google sign-in needs the operating system’s credential store.");
    const db = getDb();
    const identity = await identify();
    if (!authorized(db)) throw new Error("Unlock as Owner and try signing in again.");
    const { sessionToken, account } = await client.google({ ...identity, machineHash: machine() });
    if (!authorized(db)) throw new Error("Unlock as Owner and try signing in again.");
    if (typeof account?.id !== "string" || typeof account?.email !== "string") throw new Error("The cloud service returned an invalid account.");
    const prior = readCloudAccount(db);
    if (prior && prior.accountId !== account.id) throw new Error("Use the Google account already linked to this PC.");
    const { lease } = await client.activate(sessionToken, { machineHash: machine() });
    if (!authorized(db)) throw new Error("Unlock as Owner and try signing in again.");
    saveLease(db, account, lease, sessionToken, "owner");
  }

  async function refresh({ dueOnly = false, authorized = (db) => db === getDb(), actorRole = "system" } = {}) {
    if (!client) return false;
    const db = getDb();
    if (!authorized(db)) return false;
    const account = readCloudAccount(db);
    const token = account && sessions.read();
    if (!token) {
      if (dueOnly) return false;
      throw new Error("Sign in with Google to refresh this license.");
    }
    if (dueOnly && readClock() - Date.parse(account.lastRefreshAt) < DAY_MS) return false;
    const { lease } = await client.refresh(token, { machineHash: machine() });
    if (!authorized(db) || sessions.read() !== token) return false;
    const latest = readCloudAccount(db);
    if (latest?.lastLeaseJson !== account.lastLeaseJson) return false;
    saveLease(db, { id: account.accountId, email: account.email }, lease, null, actorRole);
    return true;
  }

  function googleRecoveryAvailable(db) {
    return Boolean(client && identify && readCloudAccount(db)?.accountId);
  }

  async function verifyGoogleRecovery(db, authorized) {
    const expectedId = readCloudAccount(db)?.accountId;
    if (!client || !identify || !expectedId) throw new Error("There is no Google account linked for PIN recovery.");
    const startedAt = now();
    const identity = await identify({ freshAuthentication: true });
    if (!authorized(db)) throw new Error("Start recovery again from the locked Owner screen.");
    const { account, sessionToken } = await client.google({ ...identity, machineHash: machine() });
    try {
      if (!authorized(db)) throw new Error("Start recovery again from the locked Owner screen.");
      requireFreshGoogleAccount(account, { expectedId, startedAt, now: now() });
    } finally {
      if (sessionToken) void client.logout(sessionToken).catch(() => {});
    }
    return (source) => {
      if (source !== db || readCloudAccount(source)?.accountId !== expectedId) throw new Error("The linked account changed. Try again.");
    };
  }

  function subscriptionAccess() {
    const account = readCloudAccount(getDb());
    const token = account && sessions.read();
    if (!token) throw new Error("Sign in with Google under License first.");
    return { token, accountId: account.accountId };
  }

  function backupAccess({ upload = false } = {}) {
    if (!client) throw new Error("Cloud backup is off in this build.");
    const account = readCloudAccount(getDb());
    const token = account && sessions.read();
    if (!token) throw new Error("Sign in with Google under License first.");
    if (upload) {
      const state = computeLeaseState({ now: readClock(), lease: cachedLease(account) });
      if (state.mode !== "active" || !state.features?.cloudBackup) throw new Error("Your current license does not include cloud backup uploads.");
    }
    return { token, accountId: account.accountId };
  }

  return { status, activateOffline, signIn, refresh, machine, readClock, googleRecoveryAvailable, verifyGoogleRecovery, backupAccess, subscriptionAccess };
}

module.exports = { createLicenseRuntime, createLicenseClock, readCloudAccount };
