import { createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import type { components } from "./contract";
import type { ActiveSession, AppEnv } from "./env";
import { ApiError, jsonObject, MACHINE_HASH } from "./http";

const DAY = 86_400_000;
const TRIAL_MS = 30 * DAY;
const LEASE_MS = 35 * DAY;
const iso = (epoch: number) => new Date(epoch).toISOString();
type License = components["schemas"]["License"] & { startsAt: string; features: string };

const currentLicenseQuery = `SELECT * FROM licenses WHERE accountId = ? AND startsAt <= ?
  ORDER BY startsAt DESC, CASE WHEN plan = 'trial' THEN 1 ELSE 0 END, rowid DESC LIMIT 1`;

function licenseUnavailable(): never {
  throw new ApiError(403, "LICENSE_REQUIRED", "An active license is required for this PC.");
}

function configuredSigner(pem: string | undefined) {
  let key: KeyObject | undefined;
  try { if (pem) key = createPrivateKey(pem); } catch { /* Return a generic configuration error. */ }
  if (key?.asymmetricKeyType !== "ed25519") {
    throw new ApiError(503, "LICENSE_SIGNING_UNAVAILABLE", "License signing is unavailable.");
  }
  return key;
}

function licenseStatus(license: License, now: number): License["status"] {
  if (license.status === "revoked") return "revoked";
  if (Date.parse(license.expiresAt) <= now || license.status === "expired") return "expired";
  return license.status;
}

function cloudBackupEnabled(license: License, now: number) {
  return licenseStatus(license, now) === "active" && JSON.parse(license.features).cloudBackup === true;
}

export async function permitsCloudBackup(db: D1Database, accountId: string, now: number) {
  const license = await db.prepare(currentLicenseQuery).bind(accountId, iso(now)).first<License>();
  return license !== null && cloudBackupEnabled(license, now);
}

function issueLease(license: License, session: ActiveSession, machineHash: string, now: number, key: KeyObject) {
  const status = licenseStatus(license, now);
  const working = status === "active" || status === "trial";
  const payload = {
    v: 1, kind: "lease", accountId: session.accountId, email: session.email, plan: license.plan, status,
    issuedAt: iso(now), leaseUntil: iso(working ? Math.min(now + LEASE_MS, Date.parse(license.expiresAt)) : now),
    licenseExpiresAt: license.expiresAt, machineHash,
    features: { cloudBackup: cloudBackupEnabled(license, now) },
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { lease: body + "." + sign(null, Buffer.from(body), key).toString("base64url") };
}

async function machineRequest(request: Request) {
  const { machineHash, appVersion } = await jsonObject(request);
  if (typeof machineHash !== "string" || !MACHINE_HASH.test(machineHash) ||
      (appVersion !== undefined && (typeof appVersion !== "string" || appVersion.length > 64))) {
    throw new ApiError(400, "INVALID_INPUT", "Send a valid PC identifier and app version.");
  }
  return { machineHash, appVersion: appVersion ?? null };
}

export function attachLicenses(app: Hono<AppEnv>, now: () => number) {
  const limitBody = bodyLimit({ maxSize: 4096, onError: (context) =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "The license request is too large." } }, 413) });

  app.post("/v1/license/activate", limitBody, async (context) => {
    const { DB, ED25519_PRIVATE_KEY } = context.env;
    const session = context.get("session");
    const { machineHash, appVersion } = await machineRequest(context.req.raw);
    const signer = configuredSigner(ED25519_PRIVATE_KEY);
    const timestamp = now();
    const asOf = iso(timestamp);
    const trialId = randomUUID();
    // D1 executes these writes in one transaction. The slot count and trial history
    // are checked again in SQL so concurrent activations cannot bypass either cap.
    await DB.batch([
      DB.prepare(`INSERT INTO licenses (id, accountId, plan, status, startsAt, expiresAt, maxMachines, features)
        SELECT ?, ?, 'trial', 'trial', ?, ?, 2, '{"cloudBackup":false}'
        WHERE NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = ?)
        AND NOT EXISTS (SELECT 1 FROM activations AS a JOIN licenses AS l ON l.id = a.licenseId
          WHERE a.machineHash = ? AND l.plan = 'trial')`)
        .bind(trialId, session.accountId, asOf, iso(timestamp + TRIAL_MS), session.accountId, machineHash),
      DB.prepare(`WITH selected AS (${currentLicenseQuery})
        INSERT INTO activations (id, licenseId, machineHash, firstSeen, lastSeen, appVersion)
        SELECT ?, selected.id, ?, ?, ?, ? FROM selected
        WHERE selected.status IN ('active','trial') AND selected.expiresAt > ?
        AND (selected.plan <> 'trial' OR NOT EXISTS (
          SELECT 1 FROM activations AS a JOIN licenses AS l ON l.id = a.licenseId
          WHERE a.machineHash = ? AND l.plan = 'trial' AND l.id <> selected.id
        ))
        AND ((SELECT COUNT(*) FROM activations WHERE licenseId = selected.id AND lastSeen IS NOT NULL) < min(2, selected.maxMachines)
          OR EXISTS (SELECT 1 FROM activations WHERE licenseId = selected.id AND machineHash = ? AND lastSeen IS NOT NULL))
        ON CONFLICT(licenseId, machineHash) DO UPDATE SET
          lastSeen = excluded.lastSeen, appVersion = COALESCE(excluded.appVersion, activations.appVersion)`)
        .bind(session.accountId, asOf, randomUUID(), machineHash, asOf, asOf, appVersion, asOf, machineHash, machineHash),
    ]);
    const license = await DB.prepare(currentLicenseQuery).bind(session.accountId, asOf).first<License>();
    if (!license) throw new ApiError(409, "TRIAL_ALREADY_USED", "This PC has already used a trial. Contact support for activation.");
    if (licenseStatus(license, timestamp) === "expired" || license.status === "revoked") return licenseUnavailable();
    const isBound = await DB.prepare("SELECT 1 FROM activations WHERE licenseId = ? AND machineHash = ? AND lastSeen IS NOT NULL")
      .bind(license.id, machineHash).first();
    if (!isBound) throw new ApiError(409, "ACTIVATION_LIMIT", "This PC is ineligible for a trial or the license has no free PC slots.");
    return context.json(issueLease(license, session, machineHash, timestamp, signer));
  });

  app.post("/v1/license/refresh", limitBody, async (context) => {
    const { DB, ED25519_PRIVATE_KEY } = context.env;
    const session = context.get("session");
    const { machineHash, appVersion } = await machineRequest(context.req.raw);
    const signer = configuredSigner(ED25519_PRIVATE_KEY);
    const timestamp = now();
    const license = await DB.prepare(currentLicenseQuery).bind(session.accountId, iso(timestamp)).first<License>();
    if (!license) return licenseUnavailable();
    const updated = await DB.prepare(`UPDATE activations SET lastSeen = ?, appVersion = COALESCE(?, appVersion)
      WHERE licenseId = ? AND machineHash = ? AND lastSeen IS NOT NULL`)
      .bind(iso(timestamp), appVersion, license.id, machineHash).run();
    if (!updated.meta.changes) return licenseUnavailable();
    return context.json(issueLease(license, session, machineHash, timestamp, signer));
  });

  app.get("/v1/license/status", async (context) => {
    const timestamp = now();
    const { DB } = context.env;
    const license = await DB.prepare(currentLicenseQuery).bind(context.get("session").accountId, iso(timestamp)).first<License>();
    if (!license) return context.json({ license: null, machineCount: 0 });
    const machineCount = await DB.prepare("SELECT COUNT(*) AS count FROM activations WHERE licenseId = ? AND lastSeen IS NOT NULL")
      .bind(license.id).first<number>("count");
    const { id, plan, expiresAt, maxMachines } = license;
    return context.json({ license: { id, plan, expiresAt, maxMachines, status: licenseStatus(license, timestamp) }, machineCount });
  });

  app.post("/v1/license/deactivate", limitBody, async (context) => {
    const { machineHash } = await machineRequest(context.req.raw);
    await context.env.DB.prepare(`UPDATE activations SET lastSeen = NULL
      WHERE licenseId = (SELECT id FROM (${currentLicenseQuery})) AND machineHash = ?`)
      .bind(context.get("session").accountId, iso(now()), machineHash).run();
    return context.body(null, 204);
  });
}
