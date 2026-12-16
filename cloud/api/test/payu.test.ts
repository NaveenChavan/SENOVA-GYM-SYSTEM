import { createHash, randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/index";
import type { Bindings } from "../src/env";
import { databaseFixture } from "./dbFixture";

const path = "/v1/subscriptions/payu/orders";
const key = "syntheticKey";
const salt = "fictional-salt-for-tests-only";
const now = "2027-01-31T12:00:00.000Z";
const sha512 = (value: string) => createHash("sha512").update(value).digest("hex");

function fixture(environment: Bindings["APP_ENVIRONMENT"] = "local") {
  const { sqlite, DB } = databaseFixture();
  const seed = (character: string) => {
    const account = randomUUID();
    const token = character.repeat(43);
    sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'Fixture Owner', ?, 'active')")
      .run(account, account, character + "@example.test", now);
    sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, NULL)").run(
      randomUUID(), account, createHash("sha256").update(token).digest("hex"), now, "2028-02-01T00:00:00.000Z",
    );
    return { Authorization: "Bearer " + token };
  };
  const customer = seed("a");
  const other = seed("b");
  const providerId = "12867541763854";
  let provider: Record<string, unknown> = { status: "success", unmappedstatus: "captured", mihpayid: providerId,
    amt: "500.00", transaction_amount: "500.00" };
  const upstream = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    expect(url).toBe("https://test.payu.in/merchant/postservice?form=2");
    expect(options?.redirect).toBe("error");
    const form = new URLSearchParams(String(options?.body));
    const id = form.get("var1")!;
    expect(form.get("hash")).toBe(sha512(key + "|verify_payment|" + id + "|" + salt));
    return Response.json({ status: 1, transaction_details: { [id]: { txnid: id, ...provider } } });
  });
  const app = createApp({ now: () => Date.parse(now), fetchImpl: upstream });
  const env = { DB, APP_ENVIRONMENT: environment, PAYU_TEST_KEY: key, PAYU_TEST_SALT: salt,
    PAYU_TEST_RETURN_ORIGIN: "https://sandbox.example.test" } as Bindings;
  const request = (url: string, method: string, headers: Record<string, string> = customer, body?: object | URLSearchParams) =>
    app.request(url, { method, headers: { "Content-Type": body instanceof URLSearchParams
      ? "application/x-www-form-urlencoded" : "application/json", ...headers },
    ...(body && { body: body instanceof URLSearchParams ? body : JSON.stringify(body) }) }, env);
  const create = (headers: Record<string, string>, body = { plan: "monthly", phone: "+91 90000 00001" }) =>
    request(path, "POST", { "Idempotency-Key": randomUUID(), ...headers }, body);
  const order = async () => {
    const response = await create(customer);
    expect(response.status).toBe(200);
    return await response.json() as { order: { id: string }; checkout: { fields: Record<string, string>; action: string } };
  };
  const notification = (fields: Record<string, string>) => {
    const { txnid, amount, productinfo, firstname, email } = fields;
    const hash = sha512(salt + "|success|||||||||||" + [email, firstname, productinfo, amount, txnid, key].join("|"));
    return new URLSearchParams({ txnid, amount, productinfo, firstname, email, key, hash, status: "success" });
  };
  return { sqlite, customer, other, request, create, order, notification, upstream,
    provider: (changes: Record<string, unknown>) => { provider = { ...provider, ...changes }; } };
}

test("sandbox form fixes the price and callbacks, is idempotent, and omits the merchant salt", async () => {
  const { sqlite, create, customer, other, request } = fixture();
  const headers = { ...customer, "Idempotency-Key": randomUUID() };
  const initial = await create(headers);
  expect(initial.status).toBe(200);
  const response = await initial.json() as { order: { id: string }; checkout: { fields: Record<string, string>; action: string } };
  expect(response.checkout.action).toBe("https://test.payu.in/_payment");
  expect(response.checkout.fields.phone).toBe("9000000001");
  const { key: merchant, txnid, amount, productinfo, firstname, email, hash, surl, furl } = response.checkout.fields;
  expect(amount).toBe("500.00");
  expect(surl).toBe("https://sandbox.example.test/webhooks/payu");
  expect(furl).toBe(surl);
  expect(hash).toBe(sha512([merchant, txnid, amount, productinfo, firstname, email].join("|") + "|||||||||||" + salt));
  expect(JSON.stringify(response)).not.toContain(salt);
  expect(await (await create(headers)).json()).toEqual(response);
  expect((await create(headers, { plan: "annual", phone: "9000000001" })).status).toBe(409);
  expect((await request(path + "/" + response.order.id + "/verify", "POST", other)).status).toBe(404);
  sqlite.close();
});

test("forged callback, pending payment and amount mismatch cannot grant a licence", async () => {
  const { order, notification, request, sqlite, provider, upstream } = fixture();
  const made = await order();
  const forged = notification(made.checkout.fields);
  forged.set("hash", "0".repeat(128));
  expect((await request("/webhooks/payu", "POST", {}, forged)).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  const verify = path + "/" + made.order.id + "/verify";
  provider({ status: "pending", unmappedstatus: "pending" });
  expect(await (await request(verify, "POST")).json()).toMatchObject({ status: "pending" });
  provider({ status: "success", unmappedstatus: "captured", transaction_amount: "499.00" });
  expect((await request(verify, "POST")).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) AS n FROM licenses").get()).toEqual({ n: 0 });
  sqlite.close();
});

test("verified callback and concurrent retry apply one licence and reject reuse on another order", async () => {
  const { sqlite, request, order, notification } = fixture();
  const made = await order();
  const webhook = () => request("/webhooks/payu", "POST", {}, notification(made.checkout.fields));
  expect((await Promise.all([webhook(), webhook()])).map(reply => reply.status)).toEqual([200, 200]);
  const result = await request(path + "/" + made.order.id, "GET");
  expect(await result.json()).toMatchObject({ status: "paid", licenseExpiresAt: "2027-02-28T12:00:00.000Z" });
  const second = await order();
  expect((await request(path + "/" + second.order.id + "/verify", "POST")).status).toBe(409);
  expect(sqlite.prepare("SELECT count(*) AS n FROM payu_test_payments").get()).toEqual({ n: 1 });
  expect(sqlite.prepare("SELECT count(*) AS n FROM licenses").get()).toEqual({ n: 1 });
  sqlite.close();
});

test("production bindings cannot issue or reconcile sandbox orders even with test credentials", async () => {
  const { create, customer, sqlite, request, upstream } = fixture("production");
  expect((await create(customer)).status).toBe(404);
  expect((await request("/webhooks/payu", "POST", {}, new URLSearchParams())).status).toBe(404);
  expect(upstream).not.toHaveBeenCalled();
  sqlite.close();
});

test("a confirmed failure stays visible and a new attempt uses a different PayU transaction ID", async () => {
  const { sqlite, customer, create, request, provider } = fixture();
  const headers = { ...customer, "Idempotency-Key": randomUUID() };
  const made = await (await create(headers)).json() as {
    order: { id: string }; checkout: { fields: { txnid: string } };
  };
  provider({ status: "failure", unmappedstatus: "failed" });
  const route = path + "/" + made.order.id;
  expect(await (await request(route + "/verify", "POST")).json()).toMatchObject({ status: "failed" });
  expect(await (await request(route, "GET")).json()).toMatchObject({ status: "failed" });
  expect(await (await create(headers)).json()).toMatchObject({ order: { status: "failed" }, checkout: null });
  const next = await (await create(customer)).json() as typeof made;
  expect(next.checkout.fields.txnid).not.toBe(made.checkout.fields.txnid);
  sqlite.close();
});
