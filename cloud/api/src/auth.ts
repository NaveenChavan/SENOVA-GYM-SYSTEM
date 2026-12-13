import { createHash, randomBytes, randomUUID } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import type { AccountIdentity, ActiveSession, AppEnv, Bindings } from "./env";
import type { components } from "./contract";
import { createGoogleVerifier, exchangeGoogleCode, GoogleTokenError, googleJwksUrl, type VerifiedGoogleIdentity } from "./google";
import { ApiError, jsonObject, MACHINE_HASH } from "./http";

const SESSION_MS = 90 * 86_400_000;
const AUTH_PUBLIC = new Set(["/v1/health", "/v1/auth/google", "/v1/telemetry/crash"]);

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const iso = (epoch: number) => new Date(epoch).toISOString();

function unauthorized(): never {
  throw new ApiError(401, "UNAUTHORIZED", "Sign in again to continue.");
}

export async function rateLimit(db: D1Database, scope: string, now: number, maximum: number) {
  const bucket = Math.floor(now / 60_000);
  const scopeHash = sha256(scope);
  const attempts = await db.prepare(`INSERT INTO request_limits (scopeHash, bucket, attempts) VALUES (?, ?, 1)
    ON CONFLICT(scopeHash, bucket) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`)
    .bind(scopeHash, bucket).first<number>("attempts");
  if (!attempts || attempts > maximum) throw new ApiError(429, "RATE_LIMIT", "Too many requests. Try again in a moment.");
}

async function createSession(db: D1Database, identity: VerifiedGoogleIdentity, nonce: string, now: number) {
  if (identity.expiresAt <= Math.floor(now / 1000)) throw new GoogleTokenError("INVALID_IDENTITY", "Google identity could not be verified.");
  const sessionToken = newToken();
  const nonceHash = sha256(nonce);
  const sessionId = randomUUID();
  const issuedAt = iso(now);
  try {
    await db.batch([
      db.prepare("DELETE FROM google_nonces WHERE expiresAt <= ?").bind(Math.floor(now / 1000)),
      db.prepare("DELETE FROM sessions WHERE expiresAt <= ?").bind(issuedAt),
      db.prepare("DELETE FROM request_limits WHERE bucket < ?").bind(Math.floor(now / 60_000) - 120),
      db.prepare("INSERT INTO google_nonces (nonceHash, expiresAt) VALUES (?, ?)").bind(nonceHash, identity.expiresAt),
      db.prepare(`INSERT INTO accounts (id, googleSub, email, name, createdAt, status)
        VALUES (?, ?, ?, ?, ?, 'active') ON CONFLICT(googleSub) DO UPDATE SET email = excluded.email, name = excluded.name
        WHERE accounts.status = 'active'`)
        .bind(randomUUID(), identity.sub, identity.email, identity.name, issuedAt),
      db.prepare(`INSERT INTO sessions (id, accountId, tokenHash, createdAt, expiresAt)
        SELECT ?, id, ?, ?, ? FROM accounts WHERE googleSub = ? AND status = 'active'`)
        .bind(sessionId, sha256(sessionToken), issuedAt, iso(now + SESSION_MS), identity.sub),
    ]);
  } catch (error) {
    if (await db.prepare("SELECT 1 FROM google_nonces WHERE nonceHash = ? AND expiresAt > ?").bind(nonceHash, Math.floor(now / 1000)).first()) {
      throw new ApiError(409, "NONCE_USED", "This Google sign-in was already completed. Start a new sign-in.");
    }
    throw error;
  }
  const account = await db.prepare(`SELECT accounts.id, accounts.email, accounts.name FROM accounts
    JOIN sessions ON sessions.accountId = accounts.id WHERE sessions.id = ? AND accounts.status = 'active'`)
    .bind(sessionId).first<Pick<AccountIdentity, "id" | "email" | "name">>();
  if (!account) unauthorized();
  return {
    sessionToken,
    account: { ...account, ...(identity.authTime !== undefined ? { authTime: identity.authTime } : {}) },
  } satisfies components["schemas"]["Session"];
}

export async function requireSession(db: D1Database, authorization: string | undefined, now: number): Promise<ActiveSession> {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? "");
  if (!match) return unauthorized();
  const context = await db.prepare(`SELECT sessions.id, sessions.tokenHash, sessions.accountId, accounts.email, accounts.name FROM sessions
    JOIN accounts ON accounts.id = sessions.accountId
    WHERE sessions.tokenHash = ? AND sessions.revokedAt IS NULL AND sessions.expiresAt > ? AND accounts.status = 'active'`)
    .bind(sha256(match[1]), iso(now)).first<ActiveSession>();
  if (!context) return unauthorized();
  return context;
}

function clientAddress(environment: Bindings["APP_ENVIRONMENT"], clientIp: string | undefined) {
  if (environment === "local") return "loopback";
  return clientIp && /^[\dA-Fa-f:.]{1,45}$/.test(clientIp) ? clientIp : "unknown";
}

export function attachAuth(app: Hono<AppEnv>, { now, fetchImpl }: { now: () => number; fetchImpl?: typeof fetch }) {
  const verifiers = new Map<string, ReturnType<typeof createGoogleVerifier>>();
  app.use("/v1/*", async (context, next) => {
    if (!AUTH_PUBLIC.has(context.req.path)) {
      const timestamp = now();
      const ip = clientAddress(context.env.APP_ENVIRONMENT, context.req.header("CF-Connecting-IP"));
      await rateLimit(context.env.DB, `private-ip:${ip}`, timestamp, 180);
      const session = await requireSession(context.env.DB, context.req.header("Authorization"), timestamp);
      await rateLimit(context.env.DB, `account:${session.accountId}`, timestamp, 120);
      context.set("session", session);
    }
    await next();
  });
  app.post("/v1/auth/google", bodyLimit({ maxSize: 24_000, onError: (context) =>
    context.json({ error: { code: "BODY_TOO_LARGE", message: "The sign-in request is too large." } }, 413) }), async (context) => {
    const timestamp = now();
    const ip = clientAddress(context.env.APP_ENVIRONMENT, context.req.header("CF-Connecting-IP"));
    await rateLimit(context.env.DB, `google-ip:${ip}`, timestamp, 12);
    const { idToken, code, codeVerifier, redirectUri, nonce, machineHash } = await jsonObject(context.req.raw);
    if (typeof machineHash !== "string" || !MACHINE_HASH.test(machineHash) ||
        typeof nonce !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(nonce)) {
      throw new ApiError(400, "INVALID_INPUT", "Send a valid PC identifier and sign-in nonce.");
    }
    const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = context.env;
    const localFixture = context.env.APP_ENVIRONMENT === "local" && typeof idToken === "string" &&
      code === undefined && codeVerifier === undefined && redirectUri === undefined;
    let token: string;
    if (localFixture) {
      token = idToken;
    } else {
      const port = typeof redirectUri === "string" ? /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/callback$/.exec(redirectUri)?.[1] : undefined;
      if (!port || Number(port) > 65_535 || typeof redirectUri !== "string" || idToken !== undefined ||
          typeof code !== "string" || !/^[!-~]{1,2048}$/.test(code) ||
          typeof codeVerifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
        throw new ApiError(400, "INVALID_INPUT", "Send a valid desktop code and loopback redirect.");
      }
      if (!clientId) throw new GoogleTokenError("IDENTITY_UNAVAILABLE", "Google sign-in has not been configured.");
      token = await exchangeGoogleCode({ code, codeVerifier, redirectUri }, clientId, clientSecret, fetchImpl);
    }
    if (!clientId) throw new GoogleTokenError("IDENTITY_UNAVAILABLE", "Google sign-in has not been configured.");
    const jwksUrl = googleJwksUrl(context.env.APP_ENVIRONMENT, context.env.GOOGLE_JWKS_URL);
    const cacheKey = `${clientId}\0${jwksUrl}`;
    let verify = verifiers.get(cacheKey);
    if (!verify) {
      verify = createGoogleVerifier({ clientId, jwksUrl, fetchImpl, now });
      verifiers.set(cacheKey, verify);
    }
    const identity = await verify(token, nonce);
    return context.json(await createSession(context.env.DB, identity, nonce, now()));
  });
  app.post("/v1/auth/logout", async (context) => {
    const { id, tokenHash } = context.get("session");
    await context.env.DB.prepare("UPDATE sessions SET revokedAt = ? WHERE id = ? AND tokenHash = ? AND revokedAt IS NULL")
      .bind(iso(now()), id, tokenHash).run();
    return context.body(null, 204);
  });
}
