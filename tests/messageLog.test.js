const { test } = require("node:test");
const assert = require("node:assert/strict");
const messageLog = require("../backend/messageLog.js");
const { createWhatsAppWeb } = require("../backend/providers/messaging/index.js");
const providerFor = (client) => createWhatsAppWeb({ getClient: () => client, getStatus: () => "CONNECTED" });
const { runMigrations } = require("../backend/migrations/index.js");
const { enqueueDueReminders, findDueReminders } = require("../backend/reminderScheduler.js");
const { makeTempDb, insertMember } = require("./helpers.js");

function setup() {
  const t = makeTempDb();
  runMigrations(t.db);
  return t;
}

const base = { memberId: 1, memberName: "A", type: "bill", body: "hi" };

test("valid phone is normalised and queued; invalid phone is logged as failed, never queued", () => {
  const { db, cleanup } = setup();
  const ok = messageLog.enqueueMessage(db, { ...base, phone: "9123456789" });
  assert.equal(ok.status, "queued");
  assert.equal(db.prepare(`SELECT phone FROM message_log WHERE id = ?`).get(ok.id).phone, "919123456789");

  const bad = messageLog.enqueueMessage(db, { ...base, phone: "12345" });
  assert.equal(bad.status, "failed");
  assert.equal(bad.error, "Invalid phone number");
  assert.equal(messageLog.queuedCount(db), 1);
  cleanup();
});

test("logFailedMessage records the reason and does not queue", () => {
  const { db, cleanup } = setup();
  const r = messageLog.logFailedMessage(db, { ...base, phone: "9876543210" }, "WhatsApp disconnected");
  assert.deepEqual([r.status, r.error], ["failed", "WhatsApp disconnected"]);
  assert.equal(messageLog.queuedCount(db), 0);
  cleanup();
});

test("bills go before automatic reminders; FIFO inside each group", () => {
  const { db, cleanup } = setup();
  messageLog.enqueueMessage(db, { ...base, phone: "9876543210", type: "reminder_overdue_1" });
  messageLog.enqueueMessage(db, { ...base, phone: "9876543211", type: "bill" });
  messageLog.enqueueMessage(db, { ...base, phone: "9876543212", type: "dues_reminder" });
  const order = [];
  for (let i = 0; i < 3; i++) {
    const next = messageLog.nextQueued(db);
    order.push(next.type);
    messageLog.markSent(db, next.id);
  }
  assert.deepEqual(order, ["bill", "dues_reminder", "reminder_overdue_1"]);
  cleanup();
});

test("sent / failed / retry lifecycle and today's sent count", () => {
  const { db, cleanup } = setup();
  const a = messageLog.enqueueMessage(db, { ...base, phone: "9876543210" });
  const member = insertMember(db, { phone: "9876543211" });
  const b = messageLog.queueMemberMessage(db, { memberId: member.id, type: "bill", connected: true });
  messageLog.markSent(db, a.id);
  messageLog.markFailed(db, b.id, "Number is not on WhatsApp");
  assert.equal(messageLog.sentTodayCount(db), 1);
  assert.equal(messageLog.retryMessage(db, a.id), false, "sent rows cannot be retried");
  assert.equal(messageLog.retryMessage(db, b.id), true);
  assert.equal(messageLog.queuedCount(db), 1);
  assert.equal(db.prepare(`SELECT error FROM message_log WHERE id = ?`).get(b.id).error, null);
  cleanup();
});

test("sentTodayCount ignores messages sent before local midnight", () => {
  const { db, cleanup } = setup();
  const a = messageLog.enqueueMessage(db, { ...base, phone: "9876543210" });
  messageLog.markSent(db, a.id);
  db.prepare(`UPDATE message_log SET sentAt = ? WHERE id = ?`).run(new Date(Date.now() - 36 * 3600 * 1000).toISOString(), a.id);
  assert.equal(messageLog.sentTodayCount(db), 0);
  cleanup();
});

test("recentMessages returns newest first, at most the limit", () => {
  const { db, cleanup } = setup();
  for (let i = 0; i < 5; i++) messageLog.enqueueMessage(db, { ...base, phone: "9876543210", memberName: `m${i}` });
  const rows = messageLog.recentMessages(db, 3);
  assert.deepEqual(rows.map((r) => r.memberName), ["m4", "m3", "m2"]);
  assert.equal("body" in rows[0], false, "body is not sent to the renderer");
  cleanup();
});

// ─── Reminder scheduler (DB side) ────────────────────────────

test("scheduler enqueues the due stage once per cycle and not for disabled / frozen members", () => {
  const { db, cleanup } = setup();
  insertMember(db, { name: "Due", phone: "9000000001", expiryDate: "2025-02-10" });
  const off = insertMember(db, { name: "Off", phone: "9000000002", expiryDate: "2025-02-10" });
  db.prepare(`UPDATE members SET remindersEnabled = 0 WHERE id = ?`).run(off.id);
  const frozen = insertMember(db, { name: "Frozen", phone: "9000000003", expiryDate: "2025-02-10" });
  db.prepare(`UPDATE members SET status = 'Frozen' WHERE id = ?`).run(frozen.id);

  const opts = { today: "2025-02-10", dailyCap: 150, gymName: "G", gymPhone: "" };
  assert.equal(enqueueDueReminders(db, opts), 1);
  assert.equal(enqueueDueReminders(db, opts), 0, "second scan finds nothing new");
  const row = db.prepare(`SELECT memberName, type, status FROM message_log`).get();
  assert.deepEqual(row, { memberName: "Due", type: "reminder_due_today", status: "queued" });
  cleanup();
});

test("scheduler: after a long gap it respects the daily cap, oldest expiry first, then drains over scans", () => {
  const { db, cleanup } = setup();
  for (let i = 0; i < 10; i++) {
    insertMember(db, { name: `M${i}`, phone: `90000000${String(i).padStart(2, "0")}`, expiryDate: `2025-02-${String(i + 1).padStart(2, "0")}` });
  }
  const opts = { today: "2025-02-20", dailyCap: 4, gymName: "G", gymPhone: "" };
  assert.equal(enqueueDueReminders(db, opts), 4);
  const first = db.prepare(`SELECT memberName FROM message_log ORDER BY id`).all().map((r) => r.memberName);
  assert.deepEqual(first, ["M0", "M1", "M2", "M3"]);

  assert.equal(enqueueDueReminders(db, opts), 0, "queue already holds today's full capacity");
  // pretend those 4 were sent today: still no capacity left
  db.prepare(`UPDATE message_log SET status = 'sent', sentAt = ?`).run(new Date().toISOString());
  assert.equal(enqueueDueReminders(db, opts), 0);
  // next day: capacity again, picks the next oldest
  db.prepare(`UPDATE message_log SET sentAt = ?`).run(new Date(Date.now() - 30 * 3600 * 1000).toISOString());
  assert.equal(enqueueDueReminders(db, { ...opts, today: "2025-02-21" }), 4);
  const second = db.prepare(`SELECT memberName FROM message_log WHERE status = 'queued' ORDER BY id`).all().map((r) => r.memberName);
  assert.deepEqual(second, ["M4", "M5", "M6", "M7"]);
  cleanup();
});

test("scheduler: overdue reminders stop after 3 per cycle; a renewal re-arms the sequence", () => {
  const { db, cleanup } = setup();
  const m = insertMember(db, { expiryDate: "2025-02-01" });
  const log = (stage, y, mo, d) =>
    db.prepare(`INSERT INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, ?, '2025-02-01', ?)`).run(m.id, stage, new Date(y, mo - 1, d, 10).toISOString());
  log("overdue_1", 2025, 2, 2);
  log("overdue_2", 2025, 2, 5);
  assert.equal(findDueReminders(db, "2025-02-07").length, 0, "only 2 days since overdue_2");
  assert.equal(findDueReminders(db, "2025-02-08").length, 1, "overdue_3 due");
  log("overdue_3", 2025, 2, 8);
  assert.equal(findDueReminders(db, "2025-02-20").length, 0, "cap of 3 reached");

  db.prepare(`UPDATE members SET expiryDate = '2025-03-03' WHERE id = ?`).run(m.id); // renewal
  assert.equal(findDueReminders(db, "2025-03-01")[0].stage, "upcoming");
  cleanup();
});

test("scheduler: legacy 'overdue' reminder_log rows count as overdue_1", () => {
  const { db, cleanup } = setup();
  const m = insertMember(db, { expiryDate: "2025-02-01" });
  const today = "2025-02-02";
  db.prepare(`INSERT INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, 'overdue', '2025-02-01', ?)`).run(m.id, new Date(2025, 1, 2, 10).toISOString());
  assert.deepEqual(findDueReminders(db, today), [], "overdue_1 already counted as sent");
  assert.equal(findDueReminders(db, "2025-02-05").length, 1, "overdue_2 due 3 days later");
  cleanup();
});

test("manual bill snapshots the saved member and billing details", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = insertMember(db, { name: "Saved member", phone: "9000000010", amountPaid: 321, amountPending: 42 });
  const result = messageLog.queueMemberMessage(db, {
    memberId: member.id, type: "bill", gymName: "Fixture Gym", issuedOn: "07/12/2026", connected: true,
    name: "Renderer name", phone: "9000000099", amountPaid: "1234",
  });
  assert.equal(result.status, "queued");
  const item = messageLog.nextQueued(db);
  assert.equal(item.phone, "919000000010");
  assert.equal(item.recipientVerified, 1);
  assert.match(item.body, /Saved member/);
  assert.match(item.body, /321/);
  assert.doesNotMatch(item.body, /Renderer name|1234/);
});

test("send and retry block changed, opted-out, missing, and pre-D-33 recipients with an audit", async (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  for (const [sql, reason] of [
    ["UPDATE members SET phone = '9000000099' WHERE id = ?", /phone changed/i],
    ["UPDATE members SET remindersEnabled = 0 WHERE id = ?", /opted out/i],
    ["DELETE FROM members WHERE id = ?", /no longer exists/i],
    ["UPDATE message_log SET recipientVerified = 0 WHERE memberId = ?", /before recipient checks/i],
  ]) {
    const member = insertMember(db, { phone: "9000000010" });
    const result = messageLog.queueMemberMessage(db, { memberId: member.id, type: "bill", connected: true });
    const item = messageLog.nextQueued(db);
    db.prepare(sql).run(member.id);
    const client = { getNumberId() { assert.fail("looked up a blocked recipient"); } };
    await assert.rejects(messageLog.sendMemberMessage(db, item, providerFor(client)), reason);
    assert.equal(messageLog.retryMessage(db, result.id), false);
    const row = db.prepare("SELECT status, error FROM message_log WHERE id = ?").get(result.id);
    assert.equal(row.status, "failed");
    assert.match(row.error, reason);
    db.prepare("DELETE FROM members WHERE id = ?").run(member.id);
  }
  const events = db.prepare("SELECT reason FROM audit_log WHERE action = 'message.recipientBlocked'").all();
  assert.equal(events.length, 8);
  assert.ok(events.every(({ reason }) => !reason.includes("900000")));
});

test("send checks the member again after async recipient resolution", async (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = insertMember(db, { phone: "9000000010" });
  messageLog.queueMemberMessage(db, { memberId: member.id, type: "bill", connected: true });
  const client = {
    async getNumberId() {
      db.prepare("UPDATE members SET remindersEnabled = 0 WHERE id = ?").run(member.id);
      return { _serialized: "fixture" };
    },
    sendMessage() { assert.fail("sent after opt-out"); },
  };
  await assert.rejects(messageLog.sendMemberMessage(db, messageLog.nextQueued(db), providerFor(client)), /opted out/i);
});

test("D-33 migration preserves prior queue history but requires a fresh verified bill before delivery", async (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  const { DEFAULT_MIGRATIONS } = require("../backend/migrations/index.js");
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 6) });
  const member = insertMember(db, { phone: "9000000010" });
  db.prepare("INSERT INTO message_log (memberId, phone, body, type, status, createdAt) VALUES (?, ?, ?, 'bill', 'queued', ?)").run(
    member.id, "919000000010", "Old fixture text", "2026-12-07T08:00:00.000Z",
  );
  let snapshots = 0;
  assert.equal(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 7), snapshot() { snapshots += 1; } }).version, 7);
  assert.equal(snapshots, 1);
  const old = messageLog.nextQueued(db);
  assert.equal(old.recipientVerified, 0);
  assert.equal(old.body, "Old fixture text");
  const calls = [];
  const client = { async getNumberId() { return undefined; }, async sendMessage(id, body) { calls.push([id, body]); } };
  await assert.rejects(messageLog.sendMemberMessage(db, old, providerFor(client)), /before recipient checks/i);
  assert.deepEqual(calls, []);
  messageLog.queueMemberMessage(db, { memberId: member.id, type: "bill", issuedOn: "07/12/2026", connected: true });
  await messageLog.sendMemberMessage(db, messageLog.nextQueued(db), providerFor(client));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "919000000010@c.us");
  assert.match(calls[0][1], /MEMBERSHIP INVOICE/);
  assert.deepEqual(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 7) }).ran, []);
});

test("churn outreach uses the saved name and excludes balances from the check-in message", (t) => {
  const { db, cleanup } = setup();
  t.after(cleanup);
  const member = insertMember(db, { name: "Saved Fixture", phone: "9000000001", amountPending: 98765 });
  messageLog.queueMemberMessage(db, { memberId: member.id, type: "churn", connected: true, gymName: "Fixture Gym" });
  const item = messageLog.nextQueued(db);
  assert.equal(item.type, "churn");
  assert.equal(item.phone, "919000000001");
  assert.equal(item.recipientVerified, 1);
  assert.match(item.body, /Hi Saved/);
  assert.doesNotMatch(item.body, /98765/);
});
