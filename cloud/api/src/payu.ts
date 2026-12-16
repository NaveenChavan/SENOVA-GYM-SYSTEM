import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import { indianMobileDigits } from "../../../shared/phone.js";
import { rateLimit } from "./auth";
import type { components } from "./contract";
import type { ActiveSession, AppEnv, Bindings } from "./env";
import { ApiError, jsonObject } from "./http";
import { latestLicense, prepareSubscriptionGrant, prices, unchangedLicense } from "./subscriptionLicense";

type Order = components["schemas"]["PayuTestOrder"];
type Row = Omit<Order, "status"> & { accountId: string; merchantTransactionId: string; providerPaymentId: string | null; failedAt: string | null };
const path = "/v1/subscriptions/payu/orders";
const webhook = "/webhooks/payu";
const checkoutAction = "https://test.payu.in/_payment";
const verifyEndpoint = "https://test.payu.in/merchant/postservice?form=2";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const txnidPattern = /^[0-9a-f]{24}$/;
const select = `SELECT o.id, o.accountId, o.merchantTransactionId, o.plan, o.amountPaise, o.failedAt, p.providerPaymentId, p.licenseExpiresAt
  FROM payu_test_orders AS o LEFT JOIN payu_test_payments AS p ON p.orderId = o.id`;
const digest = (fields: string[]) => createHash("sha512").update(fields.join("|")).digest("hex");

function unavailable(): never {
  throw new ApiError(503, "PAYU_TEST_UNAVAILABLE", "PayU sandbox checkout is unavailable.");
}
function notFound(): never {
  throw new ApiError(404, "ORDER_NOT_FOUND", "Sandbox order not found.");
}
function invalid(): never {
  throw new ApiError(400, "INVALID_INPUT", "Check the sandbox checkout details.");
}
function conflict(): never {
  throw new ApiError(409, "PAYU_PAYMENT_CONFLICT", "This sandbox payment could not be applied. Review the order.");
}
function config(env: Bindings) {
  if (env.APP_ENVIRONMENT !== "local") return notFound();
  const { PAYU_TEST_KEY: key, PAYU_TEST_SALT: salt, PAYU_TEST_RETURN_ORIGIN: origin } = env;
  if (!key || !/^[a-z0-9]{3,50}$/i.test(key) || !salt || salt.length < 16 || salt.length > 256 || salt.includes("|") || !origin) {
    return unavailable();
  }
  let url: URL;
  try { url = new URL(origin); } catch { return unavailable(); }
  const loopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if ((!loopback && url.protocol !== "https:") || (origin !== url.origin && origin !== url.origin + "/")) return unavailable();
  return { key, salt, returnUrl: url.origin + webhook };
}
type Configuration = ReturnType<typeof config>;

function publicOrder(row: Row): Order {
  const { id, plan, amountPaise, licenseExpiresAt } = row;
  return { id, plan, amountPaise, licenseExpiresAt, status: row.providerPaymentId ? "paid" : row.failedAt ? "failed" : "pending" };
}
async function ownedOrder(db: D1Database, id: string | undefined, accountId: string) {
  if (!id || !uuid.test(id)) return notFound();
  const row = await db.prepare(select + " WHERE o.id = ? AND o.accountId = ?").bind(id.toLowerCase(), accountId).first<Row>();
  if (!row) return notFound();
  return row;
}

function hostedForm(settings: Configuration, order: Row, session: ActiveSession, phone: string) {
  const { key, salt, returnUrl } = settings;
  const txnid = order.merchantTransactionId;
  const amount = (order.amountPaise / 100).toFixed(2);
  const productinfo = "LiftRoster " + (order.plan === "monthly" ? "Monthly" : "Annual") + " Sandbox";
  const firstname = session.name.trim().split(/\s+/, 1)[0]?.replace(/[^\p{L}\p{M}'-]/gu, "").slice(0, 60) || "Owner";
  const email = session.email;
  if (!/^[^\s|@]+@[^\s|@]+\.[^\s|@]+$/.test(email) || email.length > 254) return invalid();
  const hash = digest([key, txnid, amount, productinfo, firstname, email, ...Array<string>(10).fill(""), salt]);
  return { action: checkoutAction, fields: { key, txnid, amount, productinfo, firstname, email, phone, surl: returnUrl, furl: returnUrl, hash } };
}

function signedTransaction(form: URLSearchParams, { key, salt }: Configuration) {
  const required = ["status", "email", "firstname", "productinfo", "amount", "txnid", "key", "hash"];
  const optional = ["udf5", "udf4", "udf3", "udf2", "udf1", "additionalCharges", "additional_charges", "splitInfo"];
  if (required.some(field => form.getAll(field).length !== 1 || !form.get(field)) ||
      optional.some(field => form.getAll(field).length > 1)) return null;
  const [status, email, firstname, productinfo, amount, txnid, receivedKey, signature] = required.map(field => form.get(field)!);
  if (receivedKey !== key || !txnidPattern.test(txnid) || !/^[a-f0-9]{128}$/i.test(signature) || form.get("splitInfo")) return null;
  const extra = form.get("additionalCharges") || form.get("additional_charges");
  const udf = optional.slice(0, 5).map(field => form.get(field) ?? "");
  const fields = [salt, status, ...Array<string>(5).fill(""), ...udf, email, firstname, productinfo, amount, txnid, key];
  if (fields.some(field => field.includes("|")) || extra?.includes("|")) return null;
  const calculated = digest(extra ? [extra, ...fields] : fields);
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(calculated, "hex")) ? txnid : null;
}

function sameAmount(value: unknown, paise: number) {
  if (typeof value !== "string" && typeof value !== "number") return false;
  const parts = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(value));
  return parts !== null && Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0")) === paise;
}

async function providerResult(fetchImpl: typeof fetch, settings: Configuration, row: Row) {
  const { key, salt } = settings;
  const command = "verify_payment";
  const var1 = row.merchantTransactionId;
  const body = new URLSearchParams({ key, command, var1, hash: digest([key, command, var1, salt]) });
  let payload: { status?: unknown; transaction_details?: Record<string, Record<string, unknown>> };
  try {
    const response = await fetchImpl(verifyEndpoint, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return unavailable();
    payload = await response.json() as typeof payload;
  } catch { return unavailable(); }
  const record = payload?.transaction_details?.[var1];
  if ((payload?.status === 0 || payload?.status === "0") && record?.status === "Not Found") return { status: "pending" } as const;
  if ((payload?.status !== 1 && payload?.status !== "1") || record?.txnid !== var1) return unavailable();
  if (record.status === "failure") return { status: "failed" } as const;
  if (record.status !== "success" || record.unmappedstatus !== "captured") return { status: "pending" } as const;
  const paymentId = typeof record.mihpayid === "number" && !Number.isSafeInteger(record.mihpayid) ? "" : String(record.mihpayid);
  if (!/^\d{6,32}$/.test(paymentId) || !sameAmount(record.amt, row.amountPaise) ||
      !sameAmount(record.transaction_amount, row.amountPaise) || (record.currency !== undefined && record.currency !== "INR")) {
    return conflict();
  }
  return { status: "paid", paymentId } as const;
}

async function reconcile(db: D1Database, row: Row, settings: Configuration, fetchImpl: typeof fetch, timestamp: number) {
  if (row.providerPaymentId) return publicOrder(row);
  const verified = await providerResult(fetchImpl, settings, row);
  const { accountId, id } = row;
  if (verified.status === "pending") return publicOrder(row);
  if (verified.status === "failed") {
    await db.prepare(`UPDATE payu_test_orders SET failedAt = ? WHERE id = ? AND failedAt IS NULL
      AND NOT EXISTS (SELECT 1 FROM payu_test_payments WHERE orderId = ?)`)
      .bind(new Date(timestamp).toISOString(), id, id).run();
    return publicOrder(await ownedOrder(db, id, accountId));
  }
  const { asOf, expiresAt, auditId, snapshot, writes } = await prepareSubscriptionGrant(db, row, timestamp, "payu-test", "payu-test");
  const payment = db.prepare(`INSERT INTO payu_test_payments (orderId, providerPaymentId, status, verifiedAt, licenseExpiresAt, auditId)
    SELECT o.id, ?, 'captured', ?, ?, ? FROM payu_test_orders AS o
    JOIN accounts AS account ON account.id = o.accountId AND account.status = 'active'
    LEFT JOIN (${latestLicense}) AS latest ON 1 = 1
    WHERE o.id = ? AND o.amountPaise = ? AND ${unchangedLicense}
    AND NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = o.accountId AND startsAt > ?)
    ON CONFLICT DO NOTHING`).bind(verified.paymentId, asOf, expiresAt, auditId, accountId, id, row.amountPaise, ...snapshot, asOf);
  await db.batch([payment, ...writes]);
  const updated = await ownedOrder(db, id, accountId);
  if (updated.providerPaymentId !== verified.paymentId) return conflict();
  return publicOrder(updated);
}

export function attachPayu(app: Hono<AppEnv>, now: () => number, fetchImpl = fetch) {
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: context =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "Sandbox request is too large." } }, 413) });

  app.post(path, limit(1024), async context => {
    const settings = config(context.env);
    const session = context.get("session");
    const { DB } = context.env;
    const requestKey = context.req.header("Idempotency-Key")?.toLowerCase();
    const body = await jsonObject(context.req.raw);
    const { plan } = body;
    const phone = typeof body.phone === "string" && body.phone.length <= 32 ? indianMobileDigits(body.phone) : null;
    if (!requestKey || !uuid.test(requestKey) || Object.keys(body).length !== 2 || (plan !== "monthly" && plan !== "annual") ||
        !phone || !/^[6-9]\d{9}$/.test(phone)) return invalid();
    const timestamp = now();
    const asOf = new Date(timestamp).toISOString();
    await rateLimit(DB, "payu-test:create:" + session.accountId, timestamp, 12);
    const existing = () => DB.prepare(select + " WHERE o.accountId = ? AND o.requestKey = ?").bind(session.accountId, requestKey).first<Row>();
    let row = await existing();
    if (!row) {
      await DB.prepare(`INSERT INTO payu_test_orders (id, merchantTransactionId, accountId, requestKey, plan, amountPaise, createdAt)
        SELECT ?, ?, a.id, ?, ?, ?, ? FROM accounts AS a LEFT JOIN (${latestLicense}) AS latest ON 1 = 1
        WHERE a.id = ? AND a.status = 'active' AND latest.status IS NOT 'revoked'
        AND NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = a.id AND startsAt > ?)
        AND (SELECT count(*) FROM payu_test_orders WHERE accountId = a.id AND createdAt > ?) < 20
        ON CONFLICT(accountId, requestKey) DO NOTHING`)
        .bind(randomUUID(), randomBytes(12).toString("hex"), requestKey, plan, prices[plan], asOf, session.accountId,
          session.accountId, asOf, new Date(timestamp - 86_400_000).toISOString()).run();
      row = await existing();
    }
    if (!row || row.plan !== plan) return conflict();
    return context.json({ order: publicOrder(row), checkout: row.providerPaymentId || row.failedAt ? null : hostedForm(settings, row, session, phone) });
  });

  app.get(path + "/:id", async context => {
    if (context.env.APP_ENVIRONMENT !== "local") return notFound();
    return context.json(publicOrder(await ownedOrder(context.env.DB, context.req.param("id"), context.get("session").accountId)));
  });

  app.post(path + "/:id/verify", async context => {
    const settings = config(context.env);
    const { DB } = context.env;
    const { accountId } = context.get("session");
    const timestamp = now();
    await rateLimit(DB, "payu-test:verify:" + accountId, timestamp, 12);
    const row = await ownedOrder(DB, context.req.param("id"), accountId);
    return context.json(await reconcile(DB, row, settings, fetchImpl, timestamp));
  });

  app.post(webhook, limit(16_384), async context => {
    const settings = config(context.env);
    if (context.req.header("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return invalid();
    const txnid = signedTransaction(new URLSearchParams(await context.req.text()), settings);
    if (!txnid) throw new ApiError(403, "PAYU_SIGNATURE_INVALID", "The payment notification could not be authenticated.");
    const { DB } = context.env;
    const row = await DB.prepare(select + " WHERE o.merchantTransactionId = ?").bind(txnid).first<Row>();
    if (!row) return notFound();
    if (!row.providerPaymentId) {
      const timestamp = now();
      await rateLimit(DB, "payu-test:notification:" + txnid, timestamp, 12);
      await reconcile(DB, row, settings, fetchImpl, timestamp);
    }
    return context.body(null, 200);
  });
}
