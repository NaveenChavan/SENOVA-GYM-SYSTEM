const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openPayuTestCheckout } = require("../backend/cloud/payuBrowser.js");
const returnOrigin = "http://127.0.0.1:8787";
const action = "https://test.payu.in/_payment";
const fields = {
  key: "fixtureKey", txnid: "a".repeat(24), amount: "500.00",
  productinfo: 'LiftRoster"><script>fixture</script>', firstname: "Fixture", email: "owner@example.test",
  phone: "9000000001", surl: "http://127.0.0.1:8787/webhooks/payu", furl: "http://127.0.0.1:8787/webhooks/payu",
  hash: "a".repeat(128),
};

test("checkout handoff is local, escapes fields, and restricts form submission", async () => {
  let opened;
  await openPayuTestCheckout({ action, fields }, {
    authorized: () => true, returnOrigin,
    openExternal: async (url) => {
      opened = new URL(url);
      assert.equal(opened.hostname, "127.0.0.1");
      assert.equal((await fetch(new URL("/", opened))).status, 404);
      const response = await fetch(opened);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(response.headers.get("content-security-policy"), /form-action https:\/\/test\.payu\.in/);
      const html = await response.text();
      assert.match(html, /action="https:\/\/test\.payu\.in\/_payment"/);
      assert.match(html, /&lt;script&gt;fixture&lt;\/script&gt;/);
      assert.doesNotMatch(html, /<script>fixture/);
    },
  });
  assert.ok(opened);
});

test("handoff refuses destination or callback substitutions and a locked Owner session", async () => {
  const openExternal = () => assert.fail("Browser must not open");
  const allowed = { authorized: () => true, openExternal, returnOrigin };
  await assert.rejects(openPayuTestCheckout({ action: "https://secure.payu.in/_payment", fields }, allowed), /invalid/);
  await assert.rejects(openPayuTestCheckout({ action, fields: { ...fields, surl: "https://example.test/collect" } }, allowed), /invalid/);
  await assert.rejects(openPayuTestCheckout({ action, fields }, { ...allowed, authorized: () => false }), /Owner/);
});

const { generateKeyPairSync, randomUUID } = require("node:crypto");
const { createPayuCheckout, sandboxLicenseKey } = require("../backend/cloud/payuCheckout.js");

test("an isolated test key can never replace the packaged or live trust anchor", () => {
  const pair = generateKeyPairSync("ed25519");
  const pem = pair.publicKey.export({ type: "spki", format: "pem" });
  const privatePem = pair.privateKey.export({ type: "pkcs8", format: "pem" });
  assert.equal(sandboxLicenseKey({ mode: "local", packaged: false, pem }), pem);
  assert.equal(sandboxLicenseKey({ mode: "local", packaged: true, pem }), undefined);
  assert.equal(sandboxLicenseKey({ mode: "live", packaged: false, pem }), undefined);
  assert.throws(() => sandboxLicenseKey({ mode: "local", packaged: false, pem: privatePem }), /public key/);
});

test("a browser failure keeps the order for recovery without storing the phone or form", async () => {
  const id = randomUUID();
  const accountId = randomUUID();
  const order = { id, plan: "monthly", amountPaise: 50000, status: "pending", licenseExpiresAt: null };
  let stored;
  let requestedKey;
  const source = { prepare: () => ({ pluck: () => ({ get: () => stored }), run: (_key, value) => { stored = value; } }) };
  const options = {
    client: {
      payuCreateOrder: async (_token, body, key) => {
        assert.deepEqual(body, { plan: "monthly", phone: "9000000001" });
        requestedKey ??= key;
        assert.equal(key, requestedKey);
        return { order, checkout: { action, fields } };
      },
      payuGetOrder: async (_token, selected) => { assert.equal(selected, id); return order; },
      payuVerifyOrder: async () => ({ ...order, status: "paid", licenseExpiresAt: "2027-02-28T12:00:00.000Z" }),
    },
    accountAccess: () => ({ accountId, token: "fixture-token" }),
    refresh: async ({ authorized }) => authorized(),
    returnOrigin,
  };
  const payload = { source, authorized: () => true };
  const run = createPayuCheckout({ ...options, openExternal: async () => { throw new Error("Browser unavailable"); } });
  await assert.rejects(run({ ...payload, action: "start", plan: "monthly", phone: "+91 90000 00001" }), /Browser unavailable/);
  const record = JSON.parse(stored);
  assert.deepEqual(record, { accountId, returnOrigin, plan: "monthly", requestKey: requestedKey, id });
  const restarted = createPayuCheckout(options);
  assert.deepEqual(await restarted({ ...payload, action: "load" }), { order });
  const verified = await restarted({ ...payload, action: "check" });
  assert.equal(verified.order.status, "paid");
  assert.equal(verified.licenseUpdated, true);
});
