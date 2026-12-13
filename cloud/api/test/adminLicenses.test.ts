import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/index";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const now = Date.parse("2026-12-13T12:00:00Z");
const expiry = "2027-01-12T12:00:00.000Z";
const adminToken = "local-test-admin-token-from-fixtures";
const issuer = "https://sample-team.cloudflareaccess.com";
const audience = "a".repeat(64);
const accountId = randomUUID();
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "fixture", use: "sig", alg: "RS256" };
const issuePath = "/admin/licenses";

function accessToken(changes: Record<string, unknown> = {}) {
  const body = [{ alg: "RS256", kid: "fixture" }, {
    iss: issuer, aud: [audience], exp: now / 1000 + 3600, nbf: now / 1000 - 30,
    sub: "admin-fixture", email: "owner@example.test", type: "app", ...changes,
  }].map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return body + "." + sign("RSA-SHA256", Buffer.from(body), pair.privateKey).toString("base64url");
}

function fixture(environment: Bindings["APP_ENVIRONMENT"], overrides: Partial<Bindings> = {}) {
  const { sqlite, DB } = databaseFixture();
  sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Synthetic Gym', ?, 'active')")
    .run(accountId, "gym-google-sub", "gym@example.test", new Date(now).toISOString());
  const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => Response.json({ keys: [jwk] }));
  const app = createApp({ now: () => now, fetchImpl });
  const env = {
    DB, APP_ENVIRONMENT: environment, UPLOAD_MODE: "proxy", ADMIN_TOKEN: adminToken,
    ACCESS_TEAM_DOMAIN: issuer, ACCESS_AUD: audience, ACCESS_ADMIN_EMAILS: "owner@example.test", ...overrides,
  } as Bindings;
  const request = (path: string, method = "GET", body?: object, headers: Record<string, string> = {}) => app.request(path, {
    method, headers: { "Content-Type": "application/json", ...headers },
    ...(body && { body: JSON.stringify(body) }),
  }, env);
  return { sqlite, request, fetchImpl };
}

test("local admin can issue one audited backup entitlement, retry and revoke it", async () => {
  const { sqlite, request } = fixture("local");
  const headers = { "X-Admin-Token": adminToken, "Idempotency-Key": randomUUID() };
  const body = { accountId, plan: "pilot", expiresAt: expiry, cloudBackup: true };
  expect((await request(issuePath, "POST", body, { Authorization: "Bearer " + "a".repeat(43) })).status).toBe(403);
  const first = await request(issuePath, "POST", body, headers);
  expect(first.status).toBe(200);
  const issued = await first.json() as { id: string };
  expect(await (await request(issuePath, "POST", body, headers)).json()).toEqual(issued);
  expect((await request(issuePath, "POST", { ...body, plan: "other" }, headers)).status).toBe(409);
  expect((await request(issuePath, "POST", body, { ...headers, "Idempotency-Key": randomUUID() })).status).toBe(409);
  expect(sqlite.prepare("SELECT features FROM licenses WHERE id = ?").get(issued.id)).toEqual({ features: '{"cloudBackup":true}' });
  const edited = await request(issuePath + "/" + issued.id, "PATCH", { status: "revoked" }, headers);
  expect(edited.status).toBe(200);
  expect(await edited.json()).toMatchObject({ status: "revoked" });
  expect(sqlite.prepare("SELECT action, actor FROM audit ORDER BY rowid").all()).toEqual([
    { action: "license.issue", actor: "local-admin" }, { action: "license.update", actor: "local-admin" },
  ]);
  sqlite.close();
});

test("hosted admin accepts only an allowed user with a valid Access app JWT", async () => {
  const { sqlite, request, fetchImpl } = fixture("production");
  const path = "/admin/accounts?email=gym%40example.test";
  expect((await request(path, "GET", undefined, { "X-Admin-Token": adminToken })).status).toBe(403);
  for (const bad of [{ aud: ["wrong"] }, { email: "other@example.test" }, { exp: now / 1000 - 1 }]) {
    expect((await request(path, "GET", undefined, { "Cf-Access-Jwt-Assertion": accessToken(bad) })).status).toBe(403);
  }
  const token = accessToken();
  const parts = token.split(".");
  parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  expect((await request(path, "GET", undefined, { "Cf-Access-Jwt-Assertion": parts.join(".") })).status).toBe(403);
  const result = await request(path, "GET", undefined, { "Cf-Access-Jwt-Assertion": token });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ accounts: [{ id: accountId, email: "gym@example.test", name: "Synthetic Gym" }] });
  expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(issuer + "/cdn-cgi/access/certs");
  sqlite.close();
});


test("production admin cannot read or mutate licenses when Access is deferred", async () => {
  const { sqlite, request, fetchImpl } = fixture("production", {
    ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined, ACCESS_ADMIN_EMAILS: undefined,
  });
  try {
    const headers = { "Cf-Access-Jwt-Assertion": accessToken(), "X-Admin-Token": adminToken };
    expect((await request("/admin/accounts", "GET", undefined, headers)).status).toBe(403);
    expect((await request(issuePath, "POST", { accountId, plan: "pilot", expiresAt: expiry }, headers)).status).toBe(403);
    expect((await request(issuePath + "/" + randomUUID(), "PATCH", { status: "active" }, headers)).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get()?.count).toBe(0);
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM audit").get()?.count).toBe(0);
  } finally { sqlite.close(); }
});
