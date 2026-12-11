import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/index";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const time = Date.UTC(2026, 11, 8);
const clientId = "fixture-client";
const nonce = "fixture-google-nonce-1234567890";
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "fixture", use: "sig", alg: "RS256" };

function makeBody(current = time, changes = {}) {
  const now = Math.floor(current / 1000);
  const signedClaims = { iss: "accounts.google.com", aud: clientId, sub: "fixture-subject", name: "Fixture Owner",
    email: "owner@example.invalid", email_verified: true, iat: now, exp: now + 3600, nonce, auth_time: now - 1, ...changes };
  const body = [{ alg: "RS256", kid: "fixture" }, signedClaims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return { idToken: `${body}.${sign("RSA-SHA256", Buffer.from(body), pair.privateKey).toString("base64url")}`, nonce, machineHash: "a".repeat(64) };
}

function setup() {
  const { sqlite, DB } = databaseFixture();
  let current = time;
  const fetchImpl = vi.fn(async () => Response.json({ keys: [jwk] }));
  const app = createApp({ now: () => current, fetchImpl });
  const env = { APP_ENVIRONMENT: "local", UPLOAD_MODE: "proxy", GOOGLE_CLIENT_ID: clientId,
    GOOGLE_JWKS_URL: "http://127.0.0.1:9987/keys", DB } as Bindings;
  const request = (route: string, options: RequestInit = {}) => app.request(route, options, env);
  const login = (body = makeBody()) => request("/v1/auth/google", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const logout = (sessionToken: string) => request("/v1/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${sessionToken}` } });
  return { sqlite, login, logout, fetchImpl, request, advance(ms: number) { current += ms; } };
}

describe("D1 identity and sessions", () => {
  it("stores only the token hash and rejects a second use of the signed nonce", async () => {
    const fixture = setup();
    try {
      const response = await fixture.login();
      expect(response.status).toBe(200);
      const { account, sessionToken } = await response.json<{ account: { id: string; authTime: number }; sessionToken: string }>();
      expect(account.authTime).toBe(time / 1000 - 1);
      expect(sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const expected = createHash("sha256").update(sessionToken).digest("hex");
      expect(fixture.sqlite.prepare("SELECT accountId, tokenHash FROM sessions").get()).toEqual({
        accountId: account.id, tokenHash: expected,
      });
      expect(JSON.stringify(fixture.sqlite.prepare("SELECT * FROM sessions").all())).not.toContain(sessionToken);
      const replay = await fixture.login();
      expect(replay.status).toBe(409);
      expect(await replay.text()).not.toContain(nonce);
      expect(fixture.sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get()?.count).toBe(1);
    } finally { fixture.sqlite.close(); }
  });

  it("expires sessions within 90 days and revokes a logged-out session", async () => {
    const fixture = setup();
    try {
      const { sessionToken } = await (await fixture.login()).json<{ sessionToken: string }>();
      expect((await fixture.logout(sessionToken)).status).toBe(204);
      expect((await fixture.logout(sessionToken)).status).toBe(401);
      const fresh = "fixture-google-nonce-0987654321";
      const valid = await fixture.login({ ...makeBody(time, { nonce: fresh }), nonce: fresh });
      const second = (await valid.json<{ sessionToken: string }>()).sessionToken;
      fixture.advance(90 * 86_400_000);
      expect((await fixture.logout(second)).status).toBe(401);
      expect(fixture.sqlite.prepare("SELECT COUNT(*) AS count FROM accounts").get()?.count).toBe(1);
    } finally { fixture.sqlite.close(); }
  });

  it("bounds repeated auth requests without trusting local forwarded IPs", async () => {
    const fixture = setup();
    try {
      for (let attempt = 0; attempt < 14; attempt += 1) {
        const response = await fixture.request("/v1/auth/google", {
          method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": `192.0.2.${attempt}` },
          body: JSON.stringify({ ...makeBody(), idToken: "invalid" }),
        });
        expect(response.status).toBe(attempt < 12 ? 401 : 429);
      }
      expect(fixture.fetchImpl).not.toHaveBeenCalled();
      await expect(fixture.request("/v1/private", { method: "GET" })).resolves.toMatchObject({ status: 401 });
    } finally { fixture.sqlite.close(); }
  });
});
