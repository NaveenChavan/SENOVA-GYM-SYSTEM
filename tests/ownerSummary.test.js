const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { collectDues } = require("../backend/ledger.js");
const messageLog = require("../backend/messageLog.js");
const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
const providerFor = (client) => createWhatsAppWeb({ getClient: () => client, getStatus: () => "CONNECTED" });

const date = (day, hour) => new Date(2026, 11, day, hour);
const storedConfig = { enabled: true, at: "18:00", phone: "9000000010" };

function setup(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  return db;
}

test("quiet hours wrap midnight and include their start but exclude their end", () => {
  const { isQuietHours } = require("../shared/quietHours.js");
  for (const hour of [21, 23, 0, 7]) assert.equal(isQuietHours(date(7, hour)), true);
  for (const hour of [8, 12, 20]) assert.equal(isQuietHours(date(7, hour)), false);
  assert.equal(isQuietHours(date(7, 13), { start: "12:00", end: "14:00" }), true);
});

test("owner summary queues once after the scheduled time and respects capacity", (t) => {
  const { enqueueOwnerSummary } = require("../backend/ownerSummary.js");
  const { saveOwnerSummaryConfig } = require("../backend/ownerSummaryConfig.js");
  const db = setup(t);
  saveOwnerSummaryConfig(db, storedConfig);
  const member = insertMember(db, { name: "Private fixture", expiryDate: "2026-12-08", amountPending: 120 });
  collectDues(db, { memberId: member.id, amount: 20, mode: "Cash" }, "2026-12-07");
  db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, '09:00', '2026-12-07')")
    .run(member.id, member.name, member.phone);
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 17), dailyCap: 1 }), false);
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 18), dailyCap: 0 }), false);
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 18), dailyCap: 1 }), true);
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 20), dailyCap: 100 }), false);
  const item = messageLog.nextQueued(db);
  assert.equal(item.phone, "919000000010");
  assert.match(item.body, /Check-ins: 1/);
  assert.match(item.body, /Net collection: ₹20.00/);
  assert.match(item.body, /Expiring tomorrow: 1/);
  assert.match(item.body, /Pending dues: ₹100.00/);
  assert.doesNotMatch(item.body, /Private fixture/);
});

test("quiet hours defer the summary and a changed Owner number blocks delivery and retry", async (t) => {
  const { enqueueOwnerSummary } = require("../backend/ownerSummary.js");
  const { saveOwnerSummaryConfig } = require("../backend/ownerSummaryConfig.js");
  const db = setup(t);
  saveOwnerSummaryConfig(db, { ...storedConfig, at: "22:00" });
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 22), dailyCap: 2 }), true);
  assert.equal(messageLog.nextQueued(db, { deferAutomatic: true }), undefined);
  const item = messageLog.nextQueued(db, { deferAutomatic: false });
  let sends = 0;
  const client = { async getNumberId() { return undefined; }, async sendMessage() { sends += 1; } };
  assert.equal(await messageLog.sendMemberMessage(db, item, providerFor(client), { canSend: () => false }), false);
  assert.equal(sends, 0);
  assert.equal(messageLog.nextQueued(db).id, item.id);
  saveOwnerSummaryConfig(db, { ...storedConfig, phone: "9000000099" });
  await assert.rejects(messageLog.sendMemberMessage(db, item, providerFor(client)), /owner summary number changed/i);
  assert.equal(messageLog.retryMessage(db, item.id, { actorRole: "owner" }), false);
  assert.equal(db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 2);
  assert.equal(sends, 0);
});

test("a summary already being looked up remains queued when quiet hours begin", async (t) => {
  const { enqueueOwnerSummary } = require("../backend/ownerSummary.js");
  const { saveOwnerSummaryConfig } = require("../backend/ownerSummaryConfig.js");
  const db = setup(t);
  saveOwnerSummaryConfig(db, storedConfig);
  assert.equal(enqueueOwnerSummary(db, { now: date(7, 20), dailyCap: 1 }), true);
  const item = messageLog.nextQueued(db);
  let quiet = false;
  const client = {
    async getNumberId() { quiet = true; },
    async sendMessage() { assert.fail("summary sent during quiet hours"); },
  };
  assert.equal(await messageLog.sendMemberMessage(db, item, providerFor(client), { canSend: () => !quiet }), false);
  assert.equal(messageLog.nextQueued(db).id, item.id);
  assert.deepEqual(messageLog.recentMessages(db, 10, { includeOwner: false }), []);
});

test("Staff cannot retry an Owner summary and no delivery occurs after the Owner disables it", async (t) => {
  const { enqueueOwnerSummary } = require("../backend/ownerSummary.js");
  const { saveOwnerSummaryConfig } = require("../backend/ownerSummaryConfig.js");
  const db = setup(t);
  saveOwnerSummaryConfig(db, storedConfig);
  enqueueOwnerSummary(db, { now: date(7, 18), dailyCap: 2 });
  const item = messageLog.nextQueued(db);
  messageLog.markFailed(db, item.id, "Fixture failure");
  assert.equal(messageLog.retryMessage(db, item.id, { actorRole: "staff" }), false);
  assert.equal(messageLog.nextQueued(db), undefined);
  assert.equal(messageLog.retryMessage(db, item.id, { actorRole: "owner" }), true);
  saveOwnerSummaryConfig(db, { ...storedConfig, enabled: false });
  await assert.rejects(messageLog.sendMemberMessage(db, item, providerFor({
    getNumberId() { assert.fail("resolved a disabled recipient"); },
  })), /summaries are off/i);
});
