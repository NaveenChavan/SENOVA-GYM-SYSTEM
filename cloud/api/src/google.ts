import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";

const GOOGLE_KEYS = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const TOKEN_PART = /^[A-Za-z0-9_-]+$/;
const KEY_ID = /^[A-Za-z0-9_-]{1,128}$/;
const NONCE = /^[A-Za-z0-9_-]{20,128}$/;
const KEY_REFRESH_COOLDOWN = 30_000;

export class GoogleTokenError extends Error {
  constructor(
    readonly code: "INVALID_IDENTITY" | "IDENTITY_UNAVAILABLE",
    message: string,
  ) {
    super(message);
  }
}

function invalid(): never {
  throw new GoogleTokenError("INVALID_IDENTITY", "Google identity could not be verified.");
}

function unavailable(): never {
  throw new GoogleTokenError("IDENTITY_UNAVAILABLE", "Google sign-in verification is temporarily unavailable.");
}

export function googleJwksUrl(environment: "local" | "production", fixture?: string) {
  if (environment === "production") return GOOGLE_KEYS;
  if (!fixture) return unavailable();
  let url: URL;
  try { url = new URL(fixture); } catch { return unavailable(); }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
    || url.username || url.password || url.hash) return unavailable();
  return url.href;
}

type PublicRsaKey = JsonWebKey & { kid: string };

function isRsaKey(input: unknown): input is PublicRsaKey {
  if (!input || typeof input !== "object") return false;
  const key = input as Partial<PublicRsaKey>;
  return key.kty === "RSA" && (key.alg === undefined || key.alg === "RS256") && (key.use === undefined || key.use === "sig")
    && typeof key.kid === "string" && KEY_ID.test(key.kid)
    && typeof key.n === "string" && key.n.length >= 342 && key.n.length <= 2400 && TOKEN_PART.test(key.n)
    && typeof key.e === "string" && key.e.length <= 8 && TOKEN_PART.test(key.e);
}

function readObject(part: string): Record<string, unknown> {
  try {
    const bytes = Buffer.from(part, "base64url");
    if (bytes.toString("base64url") !== part) return invalid();
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
    return value as Record<string, unknown>;
  } catch {
    return invalid();
  }
}

interface DesktopCode {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

export async function exchangeGoogleCode(proof: DesktopCode, clientId: string, secret: string | undefined, fetchImpl = fetch) {
  if (!secret) return unavailable();
  const { code, codeVerifier, redirectUri } = proof;
  const form = new URLSearchParams({
    client_id: clientId, client_secret: secret, grant_type: "authorization_code",
    code, code_verifier: codeVerifier, redirect_uri: redirectUri,
  });
  let response: Response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST", body: form, headers: { "Content-Type": "application/x-www-form-urlencoded" },
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return unavailable();
  }
  if (response.status >= 500 || response.status === 429) return unavailable();
  if (!response.ok) return invalid();
  const body = await response.json<{ id_token?: unknown }>().catch(() => null);
  if (typeof body?.id_token !== "string" || !body.id_token || body.id_token.length > 16_384) return unavailable();
  return body.id_token;
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  name: string;
  expiresAt: number;
  authTime?: number;
}

interface VerifierOptions {
  clientId: string;
  jwksUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function createGoogleVerifier({ clientId, jwksUrl = GOOGLE_KEYS, fetchImpl = fetch, now = Date.now }: VerifierOptions) {
  let keys = new Map<string, PublicRsaKey>();
  let lastAttempt = -Infinity;
  let expiry = 0;
  let pending: Promise<void> | undefined;

  async function refill() {
    const response = await fetchImpl(jwksUrl, {
      headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return unavailable();
    const text = await response.text();
    if (text.length > 64_000) return unavailable();
    const body = JSON.parse(text) as { keys?: unknown[] };
    if (!Array.isArray(body?.keys) || body.keys.length > 32) return unavailable();
    const next = new Map<string, PublicRsaKey>();
    for (const key of body.keys) {
      if (!isRsaKey(key)) continue;
      if (next.has(key.kid)) return unavailable();
      next.set(key.kid, key);
    }
    if (!next.size) return unavailable();
    const cacheControl = response.headers.get("Cache-Control") ?? "";
    const seconds = Number(/\bmax-age=(\d+)\b/i.exec(cacheControl)?.[1] ?? 300);
    const age = /(?:^|,)\s*no-(?:store|cache)\b/i.test(cacheControl) ? 0 : Math.min(seconds, 86_400) * 1000;
    keys = next;
    expiry = now() + age;
  }

  async function getKey(kid: string) {
    const current = now();
    if (current < expiry && keys.has(kid)) return keys.get(kid);
    if (pending) {
      await pending;
    } else if (current >= expiry || current - lastAttempt >= KEY_REFRESH_COOLDOWN) {
      lastAttempt = current;
      pending = refill().catch(() => unavailable()).finally(() => { pending = undefined; });
      await pending;
    }
    return keys.get(kid);
  }

  return async (token: string, nonce: string): Promise<VerifiedGoogleIdentity> => {
    if (!clientId) return unavailable();
    if (typeof token !== "string" || token.length > 16_384 || typeof nonce !== "string" || !NONCE.test(nonce)) return invalid();
    const parts = token.split(".");
    if (parts.length !== 3 || !parts.every((part) => TOKEN_PART.test(part))) return invalid();
    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = readObject(encodedHeader);
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !KEY_ID.test(header.kid)
      || header.crit !== undefined || header.jku !== undefined || header.x5u !== undefined || header.b64 !== undefined) return invalid();

    const claims = readObject(encodedPayload);
    const seconds = Math.floor(now() / 1000);
    const { iss, aud, azp, exp, iat, email, sub, name, email_verified: emailVerified, nonce: signedNonce, auth_time: authTime } = claims;
    if (typeof iss !== "string" || !ISSUERS.includes(iss) || aud !== clientId || (azp !== undefined && azp !== clientId)
      || typeof iat !== "number" || !Number.isSafeInteger(iat) || iat <= 0 || iat > seconds + 60
      || typeof exp !== "number" || !Number.isSafeInteger(exp) || exp <= seconds || exp <= iat || exp - iat > 86_400
      || emailVerified !== true || typeof email !== "string" || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || typeof sub !== "string" || !/^\S{1,255}$/.test(sub)
      || typeof signedNonce !== "string" || !NONCE.test(signedNonce) || signedNonce.length !== nonce.length
      || !timingSafeEqual(Buffer.from(signedNonce), Buffer.from(nonce))) return invalid();

    const jwk = await getKey(header.kid);
    if (!jwk) return invalid();
    let verified = false;
    try {
      const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
      const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
      const signature = Buffer.from(encodedSignature, "base64url");
      const modulusLength = (key.algorithm as CryptoKeyRsaKeyAlgorithm).modulusLength;
      verified = modulusLength >= 2048 && signature.toString("base64url") === encodedSignature && await crypto.subtle.verify(
        algorithm.name, key, Uint8Array.from(signature), new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
      );
    } catch { /* Invalid material is reported as a generic verification failure. */ }
    if (!verified || exp <= Math.floor(now() / 1000)) return invalid();
    return {
      sub, email, name: typeof name === "string" ? name.replace(/\p{Cc}/gu, "").trim().slice(0, 120) || "Google account" : "Google account",
      expiresAt: exp,
      ...(typeof authTime === "number" && Number.isSafeInteger(authTime) && authTime > 0 && authTime <= iat
        ? { authTime } : {}),
    };
  };
}
