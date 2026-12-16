import { randomUUID } from "node:crypto";
import { ApiError } from "./http";

export const prices = { monthly: 50000, annual: 500000 } as const;
export type SubscriptionPlan = keyof typeof prices;
export const latestLicense = `SELECT id, plan, status, expiresAt FROM licenses WHERE accountId = ?
  ORDER BY startsAt DESC, CASE WHEN plan = 'trial' THEN 1 ELSE 0 END, rowid DESC LIMIT 1`;
export const unchangedLicense = `latest.id IS ? AND latest.plan IS ? AND latest.status IS ? AND latest.expiresAt IS ?`;
type Snapshot = { id: string; plan: string; status: string; expiresAt: string };

function extendExpiry(base: number, plan: SubscriptionPlan) {
  const date = new Date(base);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + (plan === "annual" ? 12 : 1) + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.toISOString();
}

export async function prepareSubscriptionGrant(db: D1Database, order: {
  id: string; accountId: string; plan: SubscriptionPlan; amountPaise: number;
}, timestamp: number, source: "manual" | "payu-test", actor: string) {
  const { id, accountId, plan, amountPaise } = order;
  const asOf = new Date(timestamp).toISOString();
  const current = await db.prepare(latestLicense).bind(accountId).first<Snapshot>();
  if (current?.status === "revoked") {
    throw new ApiError(409, "SUBSCRIPTION_CONFLICT", "The subscription needs support review.");
  }
  const newLicense = !current || current.plan === "trial";
  const expiry = newLicense ? timestamp : Date.parse(current.expiresAt);
  const expiresAt = extendExpiry(Math.max(timestamp, expiry), plan);
  const auditId = randomUUID();
  const licenseId = newLicense ? randomUUID() : current.id;
  const table = source === "manual" ? "subscription_approvals" : "payu_test_payments";
  // Only the successful insert for this specific attempt may mutate licence state.
  const gate = `EXISTS (SELECT 1 FROM ${table} WHERE orderId = ? AND auditId = ?)`;
  const grant = newLicense
    ? db.prepare(`INSERT INTO licenses (id, accountId, plan, status, startsAt, expiresAt, maxMachines, features)
      SELECT ?, ?, 'subscription', 'active', ?, ?, 2, '{"cloudBackup":false}' WHERE ${gate}`)
      .bind(licenseId, accountId, asOf, expiresAt, id, auditId)
    : db.prepare(`UPDATE licenses SET status = 'active', expiresAt = ? WHERE id = ? AND ${gate}`)
      .bind(expiresAt, licenseId, id, auditId);
  const writes = [grant];
  if (newLicense && current) {
    writes.push(db.prepare(`INSERT INTO activations (id, licenseId, machineHash, firstSeen, lastSeen, appVersion)
      SELECT lower(hex(randomblob(16))), ?, machineHash, firstSeen, lastSeen, appVersion
      FROM activations WHERE licenseId = ? AND lastSeen IS NOT NULL AND ${gate}`)
      .bind(licenseId, current.id, id, auditId));
  }
  const action = source === "manual" ? "subscription.approve" : "subscription.payu-test.capture";
  writes.push(db.prepare(`INSERT INTO audit (id, at, actor, action, detail) SELECT ?, ?, ?, ?, ? WHERE ${gate}`)
    .bind(auditId, asOf, actor, action, JSON.stringify({ orderId: id, licenseId, amountPaise, expiresAt }), id, auditId));
  const snapshot = [current?.id ?? null, current?.plan ?? null, current?.status ?? null, current?.expiresAt ?? null];
  return { asOf, expiresAt, auditId, snapshot, writes };
}
