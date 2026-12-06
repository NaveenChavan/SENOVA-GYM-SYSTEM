const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");

test("message switches cover every stage of automatic expiry and validate control inputs", () => {
  const { isMessageTypeEnabled, validateMessagePreferences } = require("../shared/messagePolicy.js");
  for (const type of ["reminder_overdue_1", "reminder_overdue_2", "reminder_overdue_3"]) {
    assert.equal(isMessageTypeEnabled(type, { reminder_overdue: false }), false);
  }
  assert.equal(isMessageTypeEnabled("dues_reminder", { reminder_overdue: false }), true);
  assert.equal(isMessageTypeEnabled("not_a_message", {}), false);
  assert.throws(() => validateMessagePreferences({ whatsappQuietStart: "21:00", whatsappQuietEnd: "21:00" }), /different/i);
  assert.throws(() => validateMessagePreferences({ whatsappTemplateEnabled: { bill: "false" } }), /on or off/i);
  assert.doesNotThrow(() => validateMessagePreferences({ whatsappQuietStart: "20:30", whatsappQuietEnd: "07:00", whatsappTemplateEnabled: { bill: false } }));
});

test("disabled templates cannot enqueue due expiry messages or consume their reminder slots", (t) => {
  const { enqueueDueReminders } = require("../backend/reminderScheduler.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  insertMember(db, { expiryDate: "2026-12-07" });
  const options = { today: "2026-12-07", dailyCap: 1, gymName: "Fixture" };
  assert.equal(enqueueDueReminders(db, { ...options, templateEnabled: { reminder_due: false } }), 0);
  assert.equal(db.prepare("SELECT COUNT(*) FROM reminder_log").pluck().get(), 0);
  assert.equal(enqueueDueReminders(db, options), 1);
});

test("a pending automatic reminder cannot send or retry after the overdue window", async (t) => {
  const { queueMemberMessage, retryMessage, sendMemberMessage, markFailed, nextQueued } = require("../backend/messageLog.js");
  const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
  const { enqueueDueReminders } = require("../backend/reminderScheduler.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { expiryDate: "2026-11-07", amountPending: 30 });
  assert.equal(enqueueDueReminders(db, { today: "2026-12-07", dailyCap: 1 }), 1);
  const item = nextQueued(db);
  const provider = createWhatsAppWeb({
    getClient: () => ({ async getNumberId() { assert.fail("attempted lookup after the reminder window"); } }),
    getStatus: () => "CONNECTED",
  });
  const now = () => new Date(2026, 11, 8, 9);
  await assert.rejects(sendMemberMessage(db, item, provider, { now }), /reminder window/i);
  markFailed(db, item.id, "fixture");
  let error;
  assert.equal(retryMessage(db, item.id, { now, onBlocked: (reason) => { error = reason; } }), false);
  assert.match(error, /reminder window/i);
  assert.throws(() => queueMemberMessage(db, { memberId: member.id, type: "reminder", templateEnabled: { dues_reminder: false } }), /disabled/i);
});

test("changes to a message switch during provider lookup prevent delivery", async (t) => {
  const { queueMemberMessage, nextQueued, sendMemberMessage } = require("../backend/messageLog.js");
  const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db);
  queueMemberMessage(db, { memberId: member.id, type: "bill", connected: true });
  const enabled = { bill: true };
  const client = {
    async getNumberId() { enabled.bill = false; },
    async sendMessage() { assert.fail("sent a disabled message type"); },
  };
  const provider = createWhatsAppWeb({
    getClient: () => client,
    getStatus: () => "CONNECTED",
  });
  await assert.rejects(sendMemberMessage(db, nextQueued(db), provider, { getTemplateEnabled: () => enabled }), /disabled in settings/i);
});

test("a reminder which ages out during provider lookup cannot be delivered", async (t) => {
  const { nextQueued, sendMemberMessage } = require("../backend/messageLog.js");
  const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
  const { enqueueDueReminders } = require("../backend/reminderScheduler.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  insertMember(db, { expiryDate: "2026-11-07" });
  assert.equal(enqueueDueReminders(db, { today: "2026-12-07", dailyCap: 1 }), 1);
  let clock = new Date(2026, 11, 7, 20);
  let delivered = false;
  const client = {
    async getNumberId() { clock = new Date(2026, 11, 8, 8); },
    async sendMessage() { delivered = true; },
  };
  const provider = createWhatsAppWeb({ getClient: () => client, getStatus: () => "CONNECTED" });
  await assert.rejects(sendMemberMessage(db, nextQueued(db), provider, { now: () => clock }), /reminder window/i);
  assert.equal(delivered, false);
});
