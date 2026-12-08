const { createHash, generateKeyPairSync, randomBytes, randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const { signEnvelope } = require("../signedEnvelope.js");
const { DAY_MS, LEASE_DAYS } = require("./lease.js");
const { CloudError } = require("./client.js");

/** In-process fixture for development and tests. It has no network or production trust. */
function createMockCloud({ now = () => Date.now(), keyPair = generateKeyPairSync("ed25519") } = {}) {
  const account = { id: "fixture-account", email: "owner@example.invalid", name: "Test Owner" };
  const identity = { idToken: randomBytes(32).toString("base64url"), nonce: randomBytes(32).toString("base64url") };
  const sessions = new Map();
  const machines = new Set();
  const archives = new Map();
  let license;

  function fail(code, message, status) { throw new CloudError(message, { code, status }); }
  function authorize(token) {
    if (!sessions.has(token) || sessions.get(token) <= now()) fail("UNAUTHORIZED", "Sign in again to continue.", 401);
  }
  function checkMachine(machineHash) {
    if (typeof machineHash !== "string" || !/^[0-9a-f]{64}$/.test(machineHash)) fail("INVALID_MACHINE", "This PC’s machine identity is invalid.", 400);
  }
  function issue(machineHash) {
    const issuedAt = now();
    const status = license.status === "revoked" ? "revoked" : (license.expiresAt < issuedAt ? "expired" : license.status);
    return { lease: signEnvelope({
      v: 1, kind: "lease", accountId: account.id, email: account.email, plan: license.plan, status,
      issuedAt: new Date(issuedAt).toISOString(), leaseUntil: new Date(issuedAt + LEASE_DAYS * DAY_MS).toISOString(),
      licenseExpiresAt: new Date(license.expiresAt).toISOString(), machineHash, features: { cloudBackup: status === "active" },
    }, keyPair.privateKey) };
  }

  const client = {
    async crashReport() { return {}; },
    async google({ idToken, nonce, machineHash }) {
      checkMachine(machineHash);
      if (idToken !== identity.idToken || nonce !== identity.nonce) fail("INVALID_IDENTITY", "The mock identity did not match.", 401);
      const sessionToken = randomBytes(32).toString("base64url");
      sessions.set(sessionToken, now() + 90 * DAY_MS);
      return { sessionToken, account: { ...account, authTime: Math.floor(now() / 1000) } };
    },
    async logout(token) { authorize(token); sessions.delete(token); return {}; },
    async activate(token, { machineHash }) {
      authorize(token);
      checkMachine(machineHash);
      license ??= { plan: "trial", status: "trial", expiresAt: now() + 30 * DAY_MS };
      if (!machines.has(machineHash) && machines.size >= 2) fail("MACHINE_LIMIT", "This license already has two machines.", 409);
      machines.add(machineHash);
      return issue(machineHash);
    },
    async refresh(token, { machineHash }) {
      authorize(token);
      checkMachine(machineHash);
      if (!machines.has(machineHash)) fail("MACHINE_NOT_ACTIVE", "Activate this PC first.", 403);
      return issue(machineHash);
    },
    async status(token) {
      authorize(token);
      return { license: license ? { ...license, expiresAt: new Date(license.expiresAt).toISOString() } : null, machineCount: machines.size };
    },
    async deactivate(token, { machineHash }) { authorize(token); checkMachine(machineHash); machines.delete(machineHash); return {}; },
    async backupUploadUrl(token, info) {
      authorize(token);
      if (license?.status !== "active" || license.expiresAt < now()) fail("LICENSE_REQUIRED", "Cloud backup needs an active license.", 403);
      if (archives.size >= 8 || !Number.isSafeInteger(info.size) || info.size < 1 || info.size > 8_000_000) {
        fail("BACKUP_LIMIT", "The local mock backup limit was reached.", 409);
      }
      const objectKey = randomUUID();
      archives.set(objectKey, info);
      return { objectKey, method: "PUT" };
    },
    async putBackup(token, { objectKey }, file) {
      authorize(token);
      const archive = archives.get(objectKey);
      if (!archive || archive.createdAt) fail("BACKUP_NOT_FOUND", "This backup upload is unavailable.", 404);
      const bytes = await fs.readFile(file);
      if (bytes.length !== archive.size || createHash("sha256").update(bytes).digest("hex") !== archive.sha256) {
        fail("BACKUP_MISMATCH", "The archive verification failed.", 409);
      }
      archive.bytes = bytes;
    },
    async backupComplete(token, { objectKey }) {
      authorize(token);
      const archive = archives.get(objectKey);
      if (!archive?.bytes) fail("BACKUP_NOT_FOUND", "No verified upload was found.", 404);
      archive.createdAt ??= new Date(now()).toISOString();
    },
    async backupList(token) {
      authorize(token);
      const backups = [...archives.entries()].filter(([, archive]) => archive.createdAt)
        .map(([id, { size, createdAt }]) => ({ id, sizeBytes: size, createdAt })).reverse();
      return { backups };
    },
    async backupDownloadUrl(token, { id }) {
      authorize(token);
      const archive = archives.get(id);
      if (!archive?.createdAt) fail("BACKUP_NOT_FOUND", "The selected backup is unavailable.", 404);
      return { id, method: "GET", size: archive.size, sha256: archive.sha256 };
    },
    async getBackup(token, { id }) {
      authorize(token);
      const archive = archives.get(id);
      if (!archive?.createdAt) fail("BACKUP_NOT_FOUND", "The selected backup is unavailable.", 404);
      return new Response(archive.bytes);
    },
  };

  return {
    client, publicKey: keyPair.publicKey,
    mockIdentity: () => ({ ...identity }),
    setLicense(change) { license = { ...license, ...change }; },
  };
}

module.exports = { createMockCloud };
