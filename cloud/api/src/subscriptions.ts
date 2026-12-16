import { randomUUID } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import { createAdminAuthorizer } from "./adminAuth";
import { rateLimit } from "./auth";
import type { components } from "./contract";
import type { AppEnv, Bindings } from "./env";
import { ApiError, jsonObject } from "./http";

type Order = components["schemas"]["SubscriptionOrder"];
type ReviewOrder = components["schemas"]["SubscriptionReviewOrder"];
type OrderRow = Pick<Order, "id" | "plan" | "amountPaise" | "recipient" | "createdAt" | "licenseExpiresAt"> & {
  accountId: string;
  recipientVpa: string;
  claimedReference: string | null;
  approvedReference: string | null;
};
type LicenseSnapshot = { id: string; plan: string; status: string; expiresAt: string };

const prices = { monthly: 50000, annual: 500000 } as const;
const orderPath = "/v1/subscriptions/orders";
const adminPath = "/admin/subscriptions/orders";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rrn = /^[0-9]{12}$/;
const orderSelect = `SELECT o.id, o.accountId, o.plan, o.amountPaise, o.recipientVpa, o.recipient,
  o.createdAt, o.claimedReference, a.reference AS approvedReference, a.licenseExpiresAt
  FROM subscription_orders AS o LEFT JOIN subscription_approvals AS a ON a.orderId = o.id`;
const latestLicense = `SELECT id, plan, status, expiresAt FROM licenses WHERE accountId = ?
  ORDER BY startsAt DESC, CASE WHEN plan = 'trial' THEN 1 ELSE 0 END, rowid DESC LIMIT 1`;
const approvalGate = "EXISTS (SELECT 1 FROM subscription_approvals WHERE orderId = ? AND auditId = ?)";

function invalid(): never {
  throw new ApiError(400, "INVALID_INPUT", "Check the subscription request and try again.");
}
function notFound(): never {
  throw new ApiError(404, "ORDER_NOT_FOUND", "Subscription order not found.");
}
function conflict(): never {
  throw new ApiError(409, "SUBSCRIPTION_CONFLICT", "The order cannot be updated. Review the order and bank credit.");
}
function orderId(id: string | undefined) {
  if (!id || !uuid.test(id)) return notFound();
  return id.toLowerCase();
}
function configuredPayee(env: Bindings) {
  const { SUBSCRIPTION_UPI_VPA: vpa, SUBSCRIPTION_UPI_RECIPIENT: recipient } = env;
  if (!vpa || !/^[a-z0-9.\-_]{1,128}@[a-z0-9]{1,64}$/i.test(vpa) ||
      !recipient || recipient.length > 100 || recipient !== recipient.trim() || /[\p{Cc}\p{Cf}]/u.test(recipient)) {
    throw new ApiError(503, "CHECKOUT_UNAVAILABLE", "Subscription checkout is unavailable.");
  }
  return { vpa, recipient };
}
function publicOrder(row: OrderRow): Order {
  const { id, plan, amountPaise, recipient, recipientVpa, claimedReference, approvedReference, createdAt, licenseExpiresAt } = row;
  const status = approvedReference ? "approved" : claimedReference ? "pending_review" : "awaiting_payment";
  const fields = new URLSearchParams({ pa: recipientVpa, pn: recipient, am: (amountPaise / 100).toFixed(2), cu: "INR", tn: id });
  return { id, plan, amountPaise, recipient, createdAt, status, licenseExpiresAt,
    upiUri: status === "awaiting_payment" ? "upi://pay?" + fields.toString() : null };
}
async function ownedOrder(db: D1Database, id: string, accountId: string) {
  const row = await db.prepare(orderSelect + " WHERE o.id = ? AND o.accountId = ?").bind(id, accountId).first<OrderRow>();
  if (!row) return notFound();
  return row;
}

// Extend in UTC and clamp dates such as January 31 or February 29 to the target month.
function extendExpiry(base: number, plan: Order["plan"]) {
  const date = new Date(base);
  const day = date.getUTCDate();
  const months = plan === "annual" ? 12 : 1;
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.toISOString();
}

async function approveOrder(db: D1Database, order: OrderRow, actor: string, timestamp: number) {
  const account = order.accountId;
  const asOf = new Date(timestamp).toISOString();
  const current = await db.prepare(latestLicense).bind(account).first<LicenseSnapshot>();
  if (current?.status === "revoked") return conflict();
  const newLicense = !current || current.plan === "trial";
  const previousExpiry = newLicense ? timestamp : Date.parse(current.expiresAt);
  const expiresAt = extendExpiry(Math.max(timestamp, previousExpiry), order.plan);
  const auditId = randomUUID();
  const licenseId = newLicense ? randomUUID() : current.id;

  // Record the credit only against the same account, reference and licence state we reviewed.
  // Every following write is gated by this attempt's audit ID, including on a concurrent retry.
  const insertApproval = db.prepare(`INSERT INTO subscription_approvals (orderId, reference, approvedAt, licenseExpiresAt, auditId)
    SELECT o.id, o.claimedReference, ?, ?, ? FROM subscription_orders AS o
    JOIN accounts AS account ON account.id = o.accountId AND account.status = 'active'
    LEFT JOIN (${latestLicense}) AS latest ON 1 = 1
    WHERE o.id = ? AND o.claimedReference = ?
    AND latest.id IS ? AND latest.plan IS ? AND latest.status IS ? AND latest.expiresAt IS ?
    AND NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = o.accountId AND startsAt > ?)
    ON CONFLICT DO NOTHING`).bind(asOf, expiresAt, auditId, account, order.id, order.claimedReference,
      current?.id ?? null, current?.plan ?? null, current?.status ?? null, current?.expiresAt ?? null, asOf);

  const writeLicense = newLicense
    ? db.prepare(`INSERT INTO licenses (id, accountId, plan, status, startsAt, expiresAt, maxMachines, features)
        SELECT ?, ?, 'subscription', 'active', ?, ?, 2, '{"cloudBackup":false}' WHERE ${approvalGate}`)
        .bind(licenseId, account, asOf, expiresAt, order.id, auditId)
    : db.prepare(`UPDATE licenses SET status = 'active', expiresAt = ? WHERE id = ? AND ${approvalGate}`)
        .bind(expiresAt, licenseId, order.id, auditId);

  const writes = [insertApproval, writeLicense];
  if (newLicense && current) {
    writes.push(db.prepare(`INSERT INTO activations (id, licenseId, machineHash, firstSeen, lastSeen, appVersion)
      SELECT lower(hex(randomblob(16))), ?, machineHash, firstSeen, lastSeen, appVersion
      FROM activations WHERE licenseId = ? AND lastSeen IS NOT NULL AND ${approvalGate}`)
      .bind(licenseId, current.id, order.id, auditId));
  }
  writes.push(db.prepare(`INSERT INTO audit (id, at, actor, action, detail)
    SELECT ?, ?, ?, 'subscription.approve', ? WHERE ${approvalGate}`)
    .bind(auditId, asOf, actor, JSON.stringify({ orderId: order.id, licenseId, amountPaise: order.amountPaise, expiresAt }),
      order.id, auditId));
  await db.batch(writes);
  const confirmed = await ownedOrder(db, order.id, account);
  if (confirmed.approvedReference !== order.claimedReference) return conflict();
  return confirmed;
}

export function attachSubscriptions(app: Hono<AppEnv>, now: () => number, fetchImpl = fetch) {
  const authorize = createAdminAuthorizer(fetchImpl, now);
  const limitBody = bodyLimit({ maxSize: 1024, onError: (context) =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "The subscription request is too large." } }, 413) });

  app.post(orderPath, limitBody, async (context) => {
    const accountId = context.get("session").accountId;
    const { DB } = context.env;
    const key = context.req.header("Idempotency-Key")?.toLowerCase();
    const body = await jsonObject(context.req.raw);
    const { plan } = body;
    if (!key || !uuid.test(key) || Object.keys(body).length !== 1 || (plan !== "monthly" && plan !== "annual")) return invalid();

    const timestamp = now();
    await rateLimit(DB, "subscription:create:" + accountId, timestamp, 12);
    let row = await DB.prepare(orderSelect + " WHERE o.accountId = ? AND o.requestKey = ?").bind(accountId, key).first<OrderRow>();
    if (!row) {
      const { vpa, recipient } = configuredPayee(context.env);
      const asOf = new Date(timestamp).toISOString();
      const since = new Date(timestamp - 86_400_000).toISOString();
      await DB.prepare(`INSERT INTO subscription_orders (id, accountId, requestKey, plan, amountPaise, recipientVpa, recipient, createdAt)
        SELECT ?, account.id, ?, ?, ?, ?, ?, ? FROM accounts AS account
        LEFT JOIN (${latestLicense}) AS latest ON 1 = 1
        WHERE account.id = ? AND account.status = 'active' AND latest.status IS NOT 'revoked'
        AND NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = account.id AND startsAt > ?)
        AND (SELECT count(*) FROM subscription_orders WHERE accountId = account.id AND createdAt > ?) < 20
        ON CONFLICT(accountId, requestKey) DO NOTHING`)
        .bind(randomUUID(), key, plan, prices[plan], vpa, recipient, asOf, accountId, accountId, asOf, since).run();
      row = await DB.prepare(orderSelect + " WHERE o.accountId = ? AND o.requestKey = ?").bind(accountId, key).first<OrderRow>();
    }
    if (!row || row.plan !== plan) return conflict();
    return context.json(publicOrder(row));
  });

  app.get(orderPath + "/:id", async (context) => {
    const { accountId } = context.get("session");
    return context.json(publicOrder(await ownedOrder(context.env.DB, orderId(context.req.param("id")), accountId)));
  });

  app.put(orderPath + "/:id/reference", limitBody, async (context) => {
    const { accountId } = context.get("session");
    const id = orderId(context.req.param("id"));
    const body = await jsonObject(context.req.raw);
    const { reference } = body;
    if (Object.keys(body).length !== 1 || typeof reference !== "string" || !rrn.test(reference)) return invalid();
    const timestamp = now();
    const { DB } = context.env;
    await rateLimit(DB, "subscription:reference:" + accountId, timestamp, 12);
    await DB.prepare(`UPDATE subscription_orders SET claimedReference = ?, submittedAt = ?
      WHERE id = ? AND accountId = ? AND claimedReference IS NOT ?
      AND NOT EXISTS (SELECT 1 FROM subscription_approvals WHERE orderId = ?)`)
      .bind(reference, new Date(timestamp).toISOString(), id, accountId, reference, id).run();
    const row = await ownedOrder(DB, id, accountId);
    if (row.claimedReference !== reference) return conflict();
    return context.json(publicOrder(row));
  });

  app.get(adminPath, async (context) => {
    const actor = await authorize(context.env, context.req.raw);
    const { DB } = context.env;
    await rateLimit(DB, "subscription:admin-read:" + actor, now(), 60);
    const after = context.req.query("after");
    if (after !== undefined && !uuid.test(after)) return invalid();
    const { results } = await DB.prepare(`SELECT o.id, o.accountId, o.amountPaise, o.plan, o.claimedReference AS reference,
      o.recipientVpa, o.submittedAt FROM subscription_orders AS o JOIN accounts AS account ON account.id = o.accountId
      WHERE o.id > ? AND o.submittedAt IS NOT NULL AND account.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM subscription_approvals WHERE orderId = o.id)
      ORDER BY o.id LIMIT 51`).bind(after?.toLowerCase() ?? "").all<ReviewOrder>();
    const orders = results.slice(0, 50);
    return context.json({ orders, nextCursor: results.length === 51 ? orders[49].id : null });
  });

  app.put(adminPath + "/:id/approve", limitBody, async (context) => {
    const actor = await authorize(context.env, context.req.raw);
    const id = orderId(context.req.param("id"));
    const body = await jsonObject(context.req.raw);
    const { reference, amountPaise, bankOrderReference } = body;
    if (Object.keys(body).length !== 3 || typeof reference !== "string" || !rrn.test(reference) ||
        typeof amountPaise !== "number" || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 ||
        typeof bankOrderReference !== "string" || !uuid.test(bankOrderReference)) return invalid();

    const { DB } = context.env;
    const timestamp = now();
    await rateLimit(DB, "subscription:approve:" + actor, timestamp, 30);
    const row = await DB.prepare(orderSelect + " WHERE o.id = ?").bind(id).first<OrderRow>();
    if (!row) return notFound();
    if (row.amountPaise !== amountPaise || row.claimedReference !== reference ||
        bankOrderReference.toLowerCase() !== row.id) return conflict();
    if (row.approvedReference === reference) return context.json(publicOrder(row));
    return context.json(publicOrder(await approveOrder(DB, row, actor, timestamp)));
  });
}
