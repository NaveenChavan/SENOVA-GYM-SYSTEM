import { createHash, randomUUID } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import type { AppEnv } from "./env";
import type { components } from "./contract";
import { createAdminAuthorizer } from "./adminAuth";
import { rateLimit } from "./auth";
import { ApiError, jsonObject } from "./http";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const iso = (epoch: number) => new Date(epoch).toISOString();
type License = components["schemas"]["License"];

function invalid(): never {
  throw new ApiError(400, "INVALID_INPUT", "Send valid license details.");
}

function conflict(): never {
  throw new ApiError(409, "LICENSE_CONFLICT", "A license or request already exists. Refresh the account before retrying.");
}

function expiry(value: unknown, now: number) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return invalid();
  const parsed = Date.parse(value);
  const canonical = value.length === 20 ? value.replace("Z", ".000Z") : value;
  if (!Number.isFinite(parsed) || parsed <= now || iso(parsed) !== canonical) return invalid();
  return canonical;
}

const licenseById = "SELECT id, plan, expiresAt, status, maxMachines FROM licenses WHERE id = ?";

export function attachAdminLicenses(app: Hono<AppEnv>, now: () => number, fetchImpl: typeof fetch = fetch) {
  const authorize = createAdminAuthorizer(fetchImpl, now);
  app.use("/admin/*", async (context, next) => {
    const actor = await authorize(context.env, context.req.raw);
    await rateLimit(context.env.DB, "admin:" + actor, now(), 60);
    context.set("adminActor", actor);
    await next();
  });
  const limit = bodyLimit({ maxSize: 4096, onError: (context) =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "The admin request is too large." } }, 413) });

  app.get("/admin/accounts", async (context) => {
    const { DB } = context.env;
    const email = context.req.query("email");
    if (email !== undefined && (email.length > 320 || !EMAIL.test(email))) return invalid();
    const statement = email === undefined
      ? DB.prepare("SELECT id, email, name FROM accounts ORDER BY createdAt DESC, id DESC LIMIT 50")
      : DB.prepare("SELECT id, email, name FROM accounts WHERE email = ? COLLATE NOCASE ORDER BY id LIMIT 50").bind(email);
    const { results } = await statement.all<components["schemas"]["Account"]>();
    return context.json({ accounts: results });
  });

  app.post("/admin/licenses", limit, async (context) => {
    const request = await jsonObject(context.req.raw);
    const { accountId, plan, cloudBackup = false } = request;
    const key = context.req.header("Idempotency-Key");
    if (Object.keys(request).some(field => !["accountId", "plan", "expiresAt", "cloudBackup"].includes(field)) ||
        typeof accountId !== "string" || !UUID.test(accountId) || typeof plan !== "string" || plan === "trial" ||
        !/^[a-z][a-z0-9-]{0,63}$/.test(plan) || typeof cloudBackup !== "boolean" || !key || !UUID.test(key)) return invalid();

    const timestamp = now();
    const startsAt = iso(timestamp);
    const expiresAt = expiry(request.expiresAt, timestamp);
    const actor = context.get("adminActor");
    const { DB } = context.env;
    const hash = createHash("sha256").update(actor + "\0" + key).digest("hex");
    const id = [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
    const detail = JSON.stringify({ id, accountId, plan, expiresAt, cloudBackup });

    await DB.batch([
      DB.prepare(`INSERT INTO licenses (id, accountId, plan, status, startsAt, expiresAt, maxMachines, features)
        SELECT ?, id, ?, 'active', ?, ?, 2, ? FROM accounts WHERE id = ? AND status = 'active'
        AND NOT EXISTS (SELECT 1 FROM licenses WHERE accountId = ? AND status = 'active' AND expiresAt > ?)
        ON CONFLICT(id) DO NOTHING`).bind(id, plan, startsAt, expiresAt, JSON.stringify({ cloudBackup }), accountId, accountId, startsAt),
      DB.prepare(`INSERT INTO audit (id, at, actor, action, detail)
        SELECT ?, ?, ?, 'license.issue', ? WHERE EXISTS (SELECT 1 FROM licenses WHERE id = ? AND accountId = ?)
        ON CONFLICT(id) DO NOTHING`).bind(id, startsAt, actor, detail, id, accountId),
    ]);
    const original = await DB.prepare("SELECT detail FROM audit WHERE id = ? AND action = 'license.issue'").bind(id).first<string>("detail");
    if (original !== detail) return conflict();
    const issued = await DB.prepare(licenseById).bind(id).first<License>();
    if (!issued) return conflict();
    return context.json(issued);
  });

  app.patch("/admin/licenses/:id", limit, async (context) => {
    const id = context.req.param("id");
    if (!UUID.test(id)) return invalid();
    const request = await jsonObject(context.req.raw);
    if (!Object.keys(request).length || Object.keys(request).some(field => !["expiresAt", "status"].includes(field)) ||
        (request.status !== undefined && request.status !== "active" && request.status !== "revoked")) return invalid();
    const { DB } = context.env;
    const current = await DB.prepare(licenseById).bind(id).first<License>();
    if (!current) throw new ApiError(404, "LICENSE_NOT_FOUND", "License not found.");
    if (current.plan === "trial" && (request.status !== "revoked" || request.expiresAt !== undefined)) return invalid();
    const timestamp = now();
    const expiresAt = request.expiresAt === undefined ? current.expiresAt : expiry(request.expiresAt, timestamp);
    const status = request.status ?? current.status;
    if (request.status === "active" && Date.parse(expiresAt) <= timestamp) return invalid();
    if (status === current.status && expiresAt === current.expiresAt) return context.json(current);

    const auditId = randomUUID();
    const [audit] = await DB.batch([
      DB.prepare(`INSERT INTO audit (id, at, actor, action, detail)
        SELECT ?, ?, ?, 'license.update', ? FROM licenses
        WHERE id = ? AND status = ? AND expiresAt = ?
          AND id = (
            SELECT latest.id FROM licenses AS latest WHERE latest.accountId = licenses.accountId
            ORDER BY latest.startsAt DESC, CASE WHEN latest.plan = 'trial' THEN 1 ELSE 0 END, latest.rowid DESC LIMIT 1
          )`).bind(auditId, iso(timestamp), context.get("adminActor"),
        JSON.stringify({ id, status, expiresAt, previousStatus: current.status, previousExpiry: current.expiresAt }),
        id, current.status, current.expiresAt),
      DB.prepare("UPDATE licenses SET status = ?, expiresAt = ? WHERE id = ? AND EXISTS (SELECT 1 FROM audit WHERE id = ?)")
        .bind(status, expiresAt, id, auditId),
    ]);
    if (!audit.meta.changes) return conflict();
    return context.json({ ...current, status, expiresAt });
  });
}
