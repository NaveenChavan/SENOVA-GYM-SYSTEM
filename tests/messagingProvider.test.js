const { test } = require("node:test");
const assert = require("node:assert/strict");

test("WhatsApp Web uses the verified recipient after lookup and can defer a delivery", async () => {
  const { createWhatsAppWeb, selectMessagingProvider } = require("../backend/providers/messaging/index.js");
  const calls = [];
  const client = {
    async getNumberId(phone) { calls.push(["lookup", phone]); return { _serialized: "fixture-recipient" }; },
    async sendMessage(recipient, body) { calls.push(["send", recipient, body]); },
  };
  const web = createWhatsAppWeb({ getClient: () => client, getStatus: () => "CONNECTED" });
  assert.equal(selectMessagingProvider("", web), web);
  assert.equal(web.status(), "CONNECTED");
  assert.deepEqual(web.capabilities(), { qr: true, configured: true });
  const draft = { phone: "919000000010", body: "old draft body" };
  assert.equal(await web.send(draft, () => null), false);
  await web.send(draft, () => ({ ...draft, body: "verified callback body" }));
  assert.deepEqual(calls, [
    ["lookup", "919000000010"], ["lookup", "919000000010"], ["send", "fixture-recipient", "verified callback body"],
  ]);
});

test("the Cloud provider reports its configuration status without handing off a message", async () => {
  const { selectMessagingProvider } = require("../backend/providers/messaging/index.js");
  const cloud = selectMessagingProvider("whatsapp-cloud", {});
  assert.equal(cloud.status(), "NOT_CONFIGURED");
  assert.deepEqual(cloud.capabilities(), { qr: false, configured: false });
  await assert.rejects(cloud.send({}, () => assert.fail("prepared a cloud send")), { code: "NOT_CONFIGURED" });
});

test("a Web session switched during lookup cannot send through the old client", async () => {
  const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
  let delivered = false;
  let client = {
    async getNumberId() { client = {}; return undefined; },
    async sendMessage() { delivered = true; },
  };
  const web = createWhatsAppWeb({ getClient: () => client, getStatus: () => "CONNECTED" });
  assert.equal(await web.send({ phone: "919000000010", body: "fixture" }), false);
  assert.equal(delivered, false);
});
