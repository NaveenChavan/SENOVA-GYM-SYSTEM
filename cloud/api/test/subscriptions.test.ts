import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { createApp } from "../src/index";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const base = "/v1/subscriptions/orders";
const admin = "/admin/subscriptions/orders";
const approvedAt = "2027-01-31T12:00:00.000Z";
const adminHeaders = { "X-Admin-Token": "local-subscription-fixture-token-1234" };
const bankCredit = { reference: "701234567890", amountPaise: 50000 };

function fixture() {
  const { sqlite, DB } = databaseFixture();
  const account = randomUUID();
  const other = randomUUID();
  const seed = (id: string, token: string) => {
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Test Gym', ?, 'active')")
      .run(id, id, "fixture@example.test", approvedAt);
    sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, NULL)")
      .run(randomUUID(), id, createHash("sha256").update(token).digest("hex"), approvedAt, "2028-01-01T00:00:00.000Z");
    return { Authorization: "Bearer " + token };
  };
  const customer = seed(account, "a".repeat(43));
  const stranger = seed(other, "b".repeat(43));
  const env = {
    DB, APP_ENVIRONMENT: "local", ADMIN_TOKEN: adminHeaders["X-Admin-Token"],
    SUBSCRIPTION_UPI_VPA: "fixture@testbank", SUBSCRIPTION_UPI_RECIPIENT: "Test Recipient",
  } as Bindings;
  const app = createApp({ now: () => Date.parse(approvedAt) });
  const request = (path: string, method: string, headers: Record<string, string>, body?: object) => app.request(path, {
    method, headers: { "Content-Type": "application/json", ...headers },
    ...(body && { body: JSON.stringify(body) }),
  }, env);
  const order = async (plan = "monthly", principal = customer) => {
    const response = await request(base, "POST", { ...principal, "Idempotency-Key": randomUUID() }, { plan });
    expect(response.status).toBe(200);
    return await response.json() as { id: string; amountPaise: number };
  };
  const submit = (id: string, reference = bankCredit.reference) => request(base + "/" + id + "/reference", "PUT", customer, { reference });
  const approve = (id: string, credit = bankCredit, headers: Record<string, string> = adminHeaders) =>
    request(admin + "/" + id + "/approve", "PUT", headers, { bankOrderReference: id, ...credit });
  return { sqlite, env, account, customer, stranger, request, order, submit, approve };
}

test("server fixes the price and recipient, scopes orders to their account, and enforces idempotency", async () => {
  const { sqlite, request, customer, stranger, env } = fixture();
  const headers = { ...customer, "Idempotency-Key": randomUUID() };
  expect((await request(base, "POST", {}, { plan: "annual" })).status).toBe(401);
  expect((await request(base, "POST", headers, { plan: "annual", amountPaise: 1 })).status).toBe(400);
  const response = await request(base, "POST", headers, { plan: "annual" });
  expect(response.status).toBe(200);
  const order = await response.json() as { id: string };
  expect(order).toMatchObject({ amountPaise: 500000, status: "awaiting_payment", recipient: "Test Recipient" });
  expect(await (await request(base, "POST", headers, { plan: "annual" })).json()).toEqual(order);
  expect((await request(base, "POST", headers, { plan: "monthly" })).status).toBe(409);
  expect((await request(base + "/" + order.id, "GET", stranger)).status).toBe(404);
  expect((await request(base + "/" + order.id + "/reference", "PUT", stranger, bankCredit)).status).toBe(400);
  expect((await request(base + "/" + order.id + "/reference", "PUT", stranger, { reference: bankCredit.reference })).status).toBe(404);
  env.SUBSCRIPTION_UPI_VPA = undefined;
  expect((await request(base, "POST", { ...headers, "Idempotency-Key": randomUUID() }, { plan: "monthly" })).status).toBe(503);
  sqlite.close();
});

test("only an authorized matching credit can activate, and retries never extend twice", async () => {
  const { sqlite, account, customer, request, order, submit, approve } = fixture();
  const { id } = await order();
  expect((await approve(id)).status).toBe(409);
  expect((await submit(id)).status).toBe(200);
  expect(sqlite.prepare("SELECT count(*) AS n FROM licenses").get()).toEqual({ n: 0 });
  expect((await request(admin, "GET", customer)).status).toBe(403);
  expect(await (await request(admin, "GET", adminHeaders)).json()).toMatchObject({
    orders: [{ id, accountId: account, reference: bankCredit.reference }],
  });
  expect((await approve(id, bankCredit, customer)).status).toBe(403);
  expect((await approve(id, { ...bankCredit, amountPaise: 49900 })).status).toBe(409);
  expect((await approve(id, { ...bankCredit, reference: "709999999999" })).status).toBe(409);
  expect((await request(admin + "/" + id + "/approve", "PUT", adminHeaders, {
    ...bankCredit, bankOrderReference: randomUUID(),
  })).status).toBe(409);
  const outcomes = await Promise.all([approve(id), approve(id)]);
  expect(outcomes.map(response => response.status)).toEqual([200, 200]);
  expect(sqlite.prepare("SELECT accountId, expiresAt FROM licenses").all()).toEqual([
    { accountId: account, expiresAt: "2027-02-28T12:00:00.000Z" },
  ]);
  const second = await order();
  expect((await submit(second.id)).status).toBe(200);
  expect((await approve(second.id)).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) AS n FROM audit WHERE action = 'subscription.approve'").get()).toEqual({ n: 1 });
  expect(await (await request(admin, "GET", adminHeaders)).json()).toMatchObject({ orders: [{ id: second.id }] });
  sqlite.close();
});

test("annual renewal extends the existing licence and preserves its machine bindings", async () => {
  const { sqlite, account, order, submit, approve } = fixture();
  const license = randomUUID();
  sqlite.prepare("INSERT INTO licenses VALUES (?, ?, 'legacy', 'active', ?, ?, 2, ?)").run(
    license, account, "2026-01-01T00:00:00.000Z", "2028-02-29T12:00:00.000Z", '{"cloudBackup":true}',
  );
  sqlite.prepare("INSERT INTO activations (id, licenseId, machineHash, firstSeen, lastSeen) VALUES (?, ?, ?, ?, ?)")
    .run(randomUUID(), license, "c".repeat(64), approvedAt, approvedAt);
  const { id } = await order("annual");
  await submit(id);
  expect((await approve(id, { ...bankCredit, amountPaise: 500000 })).status).toBe(200);
  expect(sqlite.prepare("SELECT id, expiresAt, features FROM licenses").all())
    .toEqual([{ id: license, expiresAt: "2029-02-28T12:00:00.000Z", features: '{"cloudBackup":true}' }]);
  expect(sqlite.prepare("SELECT licenseId FROM activations").get()).toEqual({ licenseId: license });
  sqlite.close();
});

test("approval rolls back both the credit and licence if audit recording fails", async () => {
  const { sqlite, order, submit, approve } = fixture();
  const { id } = await order();
  await submit(id);
  sqlite.exec("CREATE TRIGGER broken_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'fixture'); END;");
  expect((await approve(id)).status).toBe(500);
  expect(sqlite.prepare("SELECT * FROM subscription_approvals").all()).toEqual([]);
  expect(sqlite.prepare("SELECT * FROM licenses").all()).toEqual([]);
  sqlite.exec("DROP TRIGGER broken_audit");
  expect((await approve(id)).status).toBe(200);
  sqlite.close();
});

test("trial conversion keeps trial history and carries over active PC bindings", async () => {
  const { sqlite, account, order, submit, approve } = fixture();
  const trialId = randomUUID();
  sqlite.prepare("INSERT INTO licenses VALUES (?, ?, 'trial', 'trial', ?, ?, 2, '{}')")
    .run(trialId, account, approvedAt, "2027-03-01T12:00:00.000Z");
  sqlite.prepare("INSERT INTO activations (id, licenseId, machineHash, firstSeen, lastSeen) VALUES (?, ?, ?, ?, ?)")
    .run(randomUUID(), trialId, "c".repeat(64), approvedAt, approvedAt);
  const { id } = await order();
  await submit(id);
  expect((await approve(id)).status).toBe(200);
  const licenses = sqlite.prepare("SELECT id, plan FROM licenses ORDER BY rowid").all();
  expect(licenses).toEqual([{ id: trialId, plan: "trial" }, { id: expect.any(String), plan: "subscription" }]);
  expect(sqlite.prepare("SELECT licenseId, machineHash FROM activations ORDER BY rowid").all()).toEqual(
    licenses.map(license => ({ licenseId: license.id, machineHash: "c".repeat(64) })),
  );
  sqlite.close();
});

test("production rejects local credentials and leaves review closed until Access is configured", async () => {
  const { sqlite, env, order, submit, approve, request } = fixture();
  const { id } = await order();
  await submit(id);
  env.APP_ENVIRONMENT = "production";
  expect((await request(admin, "GET", adminHeaders)).status).toBe(403);
  expect((await approve(id)).status).toBe(403);
  expect(sqlite.prepare("SELECT * FROM licenses").all()).toEqual([]);
  sqlite.close();
});
