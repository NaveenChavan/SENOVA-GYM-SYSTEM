import { createHash, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import type { Bindings } from "./env";
import { ApiError } from "./http";

function denied(): never {
  throw new ApiError(403, "ADMIN_ACCESS_REQUIRED", "Administrator access is required.");
}

export function createAdminAuthorizer(fetchImpl: typeof fetch, now: () => number) {
  const jwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return async (env: Bindings, request: Request) => {
    if (env.APP_ENVIRONMENT === "local") {
      const token = request.headers.get("X-Admin-Token");
      if (!token || token.length > 512 || !env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32 ||
          !timingSafeEqual(digest(token), digest(env.ADMIN_TOKEN))) return denied();
      return "local-admin";
    }

    const { ACCESS_TEAM_DOMAIN: issuer, ACCESS_AUD: audience, ACCESS_ADMIN_EMAILS: emails } = env;
    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (env.APP_ENVIRONMENT !== "production" || !issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
        !audience || !/^[a-f0-9]{64}$/.test(audience) || !emails || !token || token.length > 16_384) return denied();

    let keys = jwks.get(issuer);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"), {
        timeoutDuration: 5000,
        [customFetch]: (url, options) => fetchImpl(url, { ...options, redirect: "error" }),
      });
      jwks.set(issuer, keys);
    }

    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer, audience, algorithms: ["RS256"], currentDate: new Date(now()),
        requiredClaims: ["exp", "nbf", "sub", "email"],
      });
      const allowed = emails.split(",").map(email => email.trim().toLowerCase());
      if (payload.type === "app" && typeof payload.email === "string" && allowed.includes(payload.email.toLowerCase()) &&
          typeof payload.sub === "string" && /^\S{1,255}$/.test(payload.sub)) return payload.sub;
    } catch { /* Avoid disclosing token and configuration details. */ }
    return denied();
  };
}
