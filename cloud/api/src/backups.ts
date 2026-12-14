import { createHash } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Context, Hono } from "hono";
import type { components } from "./contract";
import type { AppEnv } from "./env";
import { ApiError, jsonObject } from "./http";
import { permitsCloudBackup } from "./licenses";
import { r2Signer } from "./r2Transfers";

const MAX_SIZE = 500_000_000;
const QUOTA = 2_000_000_000;
const PILOT_STORAGE_LIMIT = 4_000_000_000;
const PILOT_MONTHLY_TICKETS = 128;
const TICKET_MS = 15 * 60_000;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
type Backup = components["schemas"]["Backup"];
type BackupRow = Backup & { objectKey: string; sha256: string; appVersion: string; schemaVersion: number; tier: string | null; deletedAt: string | null };

function missing(): never {
  throw new ApiError(404, "BACKUP_NOT_FOUND", "Backup not found.");
}

function publicBackup({ id, sizeBytes, createdAt }: BackupRow): Backup {
  return { id, sizeBytes, createdAt };
}

async function findBackup(context: Context<AppEnv>, value: string, byKey = false) {
  const accountId = context.get("session").accountId;
  return context.env.DB.prepare(
    byKey ? "SELECT * FROM backups WHERE accountId = ? AND objectKey = ?" : "SELECT * FROM backups WHERE accountId = ? AND id = ?",
  ).bind(accountId, value).first<BackupRow>();
}

function objectMatches(backup: BackupRow, object: R2Object | null) {
  const hash = object?.checksums.sha256;
  return object?.size === backup.sizeBytes && hash && Buffer.from(hash).toString("hex") === backup.sha256;
}

async function verifyUpload(bucket: R2Bucket, row: BackupRow, production: boolean) {
  const object = await bucket.head(row.objectKey);
  if (!object || object.size !== row.sizeBytes) return false;
  if (object.checksums.sha256 || !production) return Boolean(objectMatches(row, object));
  // S3 PutObject on R2 may not supply a full-object SHA-256. Verify actual bytes.
  const file = await bucket.get(row.objectKey, { onlyIf: { etagMatches: object.etag } });
  if (!file || !("body" in file)) return false;
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of file.body) {
    bytes += chunk.byteLength;
    if (bytes > row.sizeBytes) return false;
    hash.update(chunk);
  }
  return bytes === row.sizeBytes && hash.digest("hex") === row.sha256;
}

export function attachBackups(app: Hono<AppEnv>, now: () => number) {
  app.use("/v1/backups/*", async (context, next) => {
    const { APP_ENVIRONMENT, UPLOAD_MODE } = context.env;
    const local = APP_ENVIRONMENT === "local" && UPLOAD_MODE === "proxy";
    const production = APP_ENVIRONMENT === "production" && UPLOAD_MODE === "presigned";
    if (!local && !production) {
      throw new ApiError(503, "BACKUP_UNAVAILABLE", "Cloud backup transfers are unavailable.");
    }
    await next();
  });
  const limitJson = bodyLimit({ maxSize: 4096, onError: (context) =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "The backup request is too large." } }, 413) });

  app.post("/v1/backups/upload-url", limitJson, async (context) => {
    const { DB } = context.env;
    const { accountId } = context.get("session");
    const { size, sha256, appVersion, schemaVersion } = await jsonObject(context.req.raw);
    const key = context.req.header("Idempotency-Key");
    if (!key || !UUID.test(key) || typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > MAX_SIZE ||
        typeof sha256 !== "string" || !HASH.test(sha256) || typeof appVersion !== "string" || appVersion.length > 64 || !appVersion ||
        typeof schemaVersion !== "number" || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
      throw new ApiError(400, "INVALID_INPUT", "Send valid backup details and an idempotency key.");
    }

    const sign = context.env.UPLOAD_MODE === "presigned" ? r2Signer(context.env) : null;
    const timestamp = now();
    const createdAt = new Date(timestamp).toISOString();
    if (!await permitsCloudBackup(DB, accountId, timestamp)) {
      throw new ApiError(403, "BACKUP_LICENSE_REQUIRED", "An active cloud backup plan is required.");
    }

    const hash = createHash("sha256").update(accountId + "\0" + key).digest("hex");
    const id = [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join("-");
    const stamp = createdAt.slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const objectKey = `backups/${accountId}/${createdAt.slice(0, 4)}/${createdAt.slice(5, 7)}/${stamp}-${sha256.slice(0, 12)}-${id}.senovabackup`;

    // Include pending reservations in storage use and keep deleted tickets in the monthly count.
    const monthStart = createdAt.slice(0, 7) + "-01T00:00:00.000Z";
    await DB.prepare(`INSERT INTO backups (id, accountId, objectKey, sizeBytes, sha256, appVersion, schemaVersion, createdAt)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COALESCE(SUM(sizeBytes), 0) FROM backups WHERE accountId = ? AND deletedAt IS NULL) + ? <= ?
      AND (? = 0 OR (
        (SELECT COALESCE(SUM(sizeBytes), 0) FROM backups WHERE deletedAt IS NULL) + ? <= ?
        AND (SELECT COUNT(*) FROM backups WHERE createdAt >= ?) < ?
      ))
      ON CONFLICT(id) DO NOTHING`).bind(id, accountId, objectKey, size, sha256, appVersion, schemaVersion,
      createdAt, accountId, size, QUOTA, sign ? 1 : 0, size, PILOT_STORAGE_LIMIT, monthStart, PILOT_MONTHLY_TICKETS).run();
    const row = await findBackup(context, id);
    if (!row) throw new ApiError(409, "BACKUP_QUOTA", "The cloud backup storage or monthly upload limit has been reached.");
    if (row.sizeBytes !== size || row.sha256 !== sha256 || row.appVersion !== appVersion || row.schemaVersion !== schemaVersion) {
      throw new ApiError(409, "BACKUP_REQUEST_CONFLICT", "This request key was already used with different backup details.");
    }
    const expiry = Date.parse(row.createdAt) + TICKET_MS;
    if (row.deletedAt || timestamp >= expiry) throw new ApiError(410, "BACKUP_TICKET_EXPIRED", "Start a new backup upload.");
    const headers: Record<string, string> = { "content-type": "application/octet-stream" };
    if (sign) Object.assign(headers, {
      "content-length": String(row.sizeBytes), "if-none-match": "*", "x-amz-meta-sha256": row.sha256,
    });
    const url = sign ? await sign("PUT", row.objectKey, headers, now(), expiry)
      : "/v1/backups/dev-upload/" + encodeURIComponent(row.objectKey);
    return context.json({
      objectKey: row.objectKey, url, method: "PUT", headers, expiresAt: new Date(expiry).toISOString(),
    } satisfies components["schemas"]["UploadTicket"]);
  });

  app.put("/v1/backups/dev-upload/:key", async (context) => {
    if (context.env.APP_ENVIRONMENT !== "local") return missing();
    const row = await findBackup(context, context.req.param("key"), true);
    if (!row || row.deletedAt) return missing();
    if (row.tier) throw new ApiError(409, "BACKUP_COMPLETE", "This backup is already complete.");
    if (now() >= Date.parse(row.createdAt) + TICKET_MS) throw new ApiError(410, "BACKUP_TICKET_EXPIRED", "Start a new backup upload.");

    const body = context.req.raw.body;
    if (!body || context.req.header("Content-Type") !== "application/octet-stream" ||
        context.req.header("Content-Length") !== String(row.sizeBytes)) {
      throw new ApiError(422, "BACKUP_MISMATCH", "The upload must match its reserved size and checksum.");
    }
    const stream = new FixedLengthStream(row.sizeBytes);
    const pipe = body.pipeTo(stream.writable);
    try {
      await Promise.all([
        pipe,
        context.env.BACKUPS.put(row.objectKey, stream.readable, {
          sha256: row.sha256, onlyIf: new Headers({ "If-None-Match": "*" }),
        }),
      ]);
    } catch (error) {
      if (objectMatches(row, await context.env.BACKUPS.head(row.objectKey))) return context.body(null, 204);
      if (error instanceof TypeError || (error instanceof Error && /checksum|sha.?256|length/i.test(error.message))) {
        throw new ApiError(422, "BACKUP_MISMATCH", "The upload did not match the reserved size and checksum.");
      }
      throw error;
    }
    return context.body(null, 204);
  });

  app.post("/v1/backups/complete", limitJson, async (context) => {
    const { objectKey } = await jsonObject(context.req.raw);
    const row = typeof objectKey === "string" && objectKey.length <= 512 ? await findBackup(context, objectKey, true) : null;
    if (!row || row.deletedAt) return missing();
    if (row.tier) return context.json(publicBackup(row));
    if (now() >= Date.parse(row.createdAt) + TICKET_MS) throw new ApiError(410, "BACKUP_TICKET_EXPIRED", "Start a new backup upload.");
    if (!await verifyUpload(context.env.BACKUPS, row, context.env.UPLOAD_MODE === "presigned")) {
      throw new ApiError(422, "BACKUP_MISMATCH", "The uploaded backup failed verification.");
    }
    const cutoff = new Date(now() - TICKET_MS).toISOString();
    const completed = await context.env.DB.prepare(`UPDATE backups SET tier = 'daily'
      WHERE id = ? AND tier IS NULL AND deletedAt IS NULL AND createdAt > ?`).bind(row.id, cutoff).run();
    if (!completed.meta.changes) {
      const latest = await findBackup(context, row.id);
      if (!latest || latest.deletedAt) return missing();
      if (!latest.tier) throw new ApiError(410, "BACKUP_TICKET_EXPIRED", "Start a new backup upload.");
    }
    return context.json(publicBackup(row));
  });

  app.get("/v1/backups", async (context) => {
    const { results } = await context.env.DB.prepare(`SELECT id, sizeBytes, createdAt FROM backups
      WHERE accountId = ? AND tier IS NOT NULL AND deletedAt IS NULL ORDER BY createdAt DESC, id DESC`)
      .bind(context.get("session").accountId).all<Backup>();
    return context.json({ backups: results });
  });

  app.post("/v1/backups/download-url", limitJson, async (context) => {
    const { id } = await jsonObject(context.req.raw);
    const row = typeof id === "string" && UUID.test(id) ? await findBackup(context, id) : null;
    if (!row?.tier || row.deletedAt) return missing();
    const timestamp = now();
    const url = context.env.UPLOAD_MODE === "presigned"
      ? await r2Signer(context.env)("GET", row.objectKey, {}, timestamp, timestamp + 300_000)
      : "/v1/backups/dev-download/" + row.id;
    return context.json({
      url, method: "GET", headers: {}, size: row.sizeBytes, sha256: row.sha256,
    } satisfies components["schemas"]["DownloadTicket"]);
  });

  app.get("/v1/backups/dev-download/:id", async (context) => {
    if (context.env.APP_ENVIRONMENT !== "local") return missing();
    const row = await findBackup(context, context.req.param("id"));
    if (!row?.tier || row.deletedAt) return missing();
    const file = await context.env.BACKUPS.get(row.objectKey);
    if (!file) return missing();
    return context.body(file.body, 200, { "Content-Type": "application/octet-stream", "Content-Length": String(file.size) });
  });

  app.delete("/v1/backups/:id", async (context) => {
    const row = await findBackup(context, context.req.param("id"));
    if (row?.tier && !row.deletedAt) {
      if (context.env.UPLOAD_MODE === "presigned" && now() < Date.parse(row.createdAt) + TICKET_MS) {
        throw new ApiError(409, "BACKUP_UPLOAD_WINDOW", "Wait for the upload window to close before deleting the backup.");
      }
      await context.env.BACKUPS.delete(row.objectKey);
      await context.env.DB.prepare("UPDATE backups SET deletedAt = ? WHERE id = ? AND deletedAt IS NULL")
        .bind(new Date(now()).toISOString(), row.id).run();
    }
    return context.body(null, 204);
  });
}
