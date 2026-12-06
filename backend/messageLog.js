/**
 * message_log: every outbound WhatsApp message and its real outcome.
 * status: 'queued' | 'sent' | 'failed'. `body` holds the text so queued
 * messages survive a restart and Retry can resend them.
 */
const { normalizeIndianPhone } = require("../shared/phone.js");
const { buildBillMessage, buildChurnMessage } = require("../shared/reminders.js");
const { appendAudit } = require("./audit.js");
const { readOwnerSummaryConfig } = require("./ownerSummaryConfig.js");

function ensureMessageLogSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER,
      memberName TEXT,
      phone TEXT,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      createdAt TEXT NOT NULL,
      sentAt TEXT,
      body TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_message_log_status ON message_log(status)`);
}

/**
 * Adds a message. An invalid phone number is logged as 'failed' straight away
 * (nothing is ever sent to a guessed number). Returns { id, status, error }.
 */
function enqueueMessage(db, { memberId, memberName, phone, type, body }, { recipientVerified = false, now = new Date() } = {}) {
  const normalized = normalizeIndianPhone(phone);
  const status = normalized ? "queued" : "failed";
  const error = normalized ? null : "Invalid phone number";
  const info = db
    .prepare(
      `INSERT INTO message_log (memberId, memberName, phone, type, status, error, createdAt, body, recipientVerified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(memberId ?? null, memberName || null, normalized, type, status, error, now.toISOString(), body, Number(recipientVerified));
  return { id: info.lastInsertRowid, status, error };
}

/** Same as enqueueMessage but records a failure reason without queueing (e.g. WhatsApp disconnected). */
function logFailedMessage(db, fields, reason, options) {
  const result = enqueueMessage(db, fields, options);
  if (result.status === "failed") return result;
  markFailed(db, result.id, reason);
  return { id: result.id, status: "failed", error: reason };
}

function queueMemberMessage(db, { memberId, type, gymName, gymPhone, issuedOn, connected }) {
  if (!Number.isSafeInteger(memberId) || memberId < 1 || !["bill", "reminder", "churn"].includes(type)) {
    throw new Error("Choose a valid member and message type.");
  }
  return db.transaction(() => {
    const member = db.prepare("SELECT name, phone, plan, amountPaid, amountPending, expiryDate, remindersEnabled FROM members WHERE id = ?").get(memberId);
    if (!member) throw new Error("The member no longer exists.");
    if (member.remindersEnabled !== 1) throw new Error("The member opted out of messages.");
    if (type === "reminder" && !(member.amountPending > 0)) throw new Error("This member has no pending dues.");
    const fields = {
      memberId, memberName: member.name, phone: member.phone,
      type: type === "reminder" ? "dues_reminder" : type,
      body: type === "churn" ? buildChurnMessage(member.name, gymName) : buildBillMessage({ ...member, type, gymName, gymPhone }, issuedOn),
    };
    const verified = { recipientVerified: true };
    return connected ? enqueueMessage(db, fields, verified) : logFailedMessage(db, fields, "WhatsApp disconnected", verified);
  }).immediate();
}

// Bills and manual dues messages go before automatic reminders; FIFO within each group.
const NEXT_QUEUED_SQL = `SELECT * FROM message_log WHERE status = 'queued'
  AND (? = 0 OR (type NOT GLOB 'reminder_*' AND type <> 'owner_summary'))
  ORDER BY CASE WHEN type LIKE 'reminder_%' THEN 1 ELSE 0 END, id LIMIT 1`;

function nextQueued(db, { deferAutomatic = false } = {}) {
  return db.prepare(NEXT_QUEUED_SQL).get(Number(deferAutomatic));
}

function markSent(db, id) {
  db.prepare(`UPDATE message_log SET status = 'sent', error = NULL, sentAt = ? WHERE id = ?`).run(new Date().toISOString(), id);
}

function markFailed(db, id, error) {
  db.prepare(`UPDATE message_log SET status = 'failed', error = ? WHERE id = ?`).run(String(error).slice(0, 300), id);
}

function recipientError(db, item) {
  if (item.recipientVerified !== 1) return "This message was created before recipient checks. Create a new message.";
  if (item.type === "owner_summary") {
    const config = readOwnerSummaryConfig(db);
    if (!config.enabled) return "Owner daily summaries are off.";
    if (normalizeIndianPhone(config.phone) !== item.phone) return "The Owner summary number changed.";
    return null;
  }
  const member = db.prepare("SELECT phone, remindersEnabled FROM members WHERE id = ?").get(item.memberId);
  if (!member) return "The member no longer exists.";
  if (member.remindersEnabled !== 1) return "The member opted out of messages.";
  if (!item.phone || normalizeIndianPhone(member.phone) !== item.phone) return "The member’s phone changed or is no longer valid.";
  return null;
}

function recordRecipientBlock(db, item, reason, attempt, actorRole) {
  markFailed(db, item.id, reason);
  appendAudit(db, { action: "message.recipientBlocked", entityType: "message", entityId: item.id, reason, actorRole, after: { attempt } });
}

function checkQueuedRecipient(db, id) {
  const result = db.transaction(() => {
    const current = db.prepare("SELECT * FROM message_log WHERE id = ? AND status = 'queued'").get(id);
    if (!current) return { error: "This message is no longer queued." };
    const error = recipientError(db, current);
    if (error) recordRecipientBlock(db, current, error, "send");
    return { error, current };
  }).immediate();
  if (result.error) throw new Error(result.error);
  return result.current;
}

async function sendMemberMessage(db, item, client, { canSend = () => true } = {}) {
  if (!canSend(item)) return false;
  const { phone } = checkQueuedRecipient(db, item.id);
  let wid;
  try {
    wid = await client.getNumberId(phone);
  } catch {
    wid = undefined; // retain the ordinary chat ID fallback after lookup errors
  }
  const current = checkQueuedRecipient(db, item.id);
  if (!canSend(current)) return false;
  if (current.phone !== phone) throw new Error("The queued recipient changed. Create a new message.");
  if (wid === null) throw new Error("Number is not on WhatsApp");
  try {
    await client.sendMessage(wid?._serialized || `${phone}@c.us`, current.body);
  } catch {
    throw new Error("WhatsApp could not send the message.");
  }
}

/** Retry only messages whose recipient snapshot still matches the member. */
function retryMessage(db, id, { actorRole, onBlocked } = {}) {
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const result = db.transaction(() => {
    const item = db.prepare("SELECT * FROM message_log WHERE id = ? AND status = 'failed' AND body IS NOT NULL").get(id);
    if (!item) return { queued: false };
    if (item.type === "owner_summary" && actorRole !== "owner") {
      return { queued: false, error: "Only the Owner can retry a daily summary." };
    }
    const error = recipientError(db, item);
    if (error) {
      recordRecipientBlock(db, item, error, "retry", actorRole);
      return { queued: false, error };
    }
    db.prepare("UPDATE message_log SET status = 'queued', error = NULL WHERE id = ?").run(id);
    return { queued: true };
  }).immediate();
  if (result.error) onBlocked?.(result.error);
  return result.queued;
}

function startOfLocalDayISO(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

function sentTodayCount(db, now = new Date()) {
  return db
    .prepare(`SELECT COUNT(*) AS c FROM message_log WHERE status = 'sent' AND sentAt >= ?`)
    .get(startOfLocalDayISO(now)).c;
}

function queuedCount(db) {
  return db.prepare(`SELECT COUNT(*) AS c FROM message_log WHERE status = 'queued'`).get().c;
}

function recentMessages(db, limit = 100, { includeOwner = true } = {}) {
  return db
    .prepare(
      `SELECT id, memberId, memberName, phone, type, status, error, createdAt, sentAt FROM message_log
       WHERE ? = 1 OR type <> 'owner_summary' ORDER BY id DESC LIMIT ?`,
    )
    .all(Number(includeOwner), limit);
}

/** Store adapter for shared/outboundQueue.js. */
function createQueueStore(getDb, shouldDefer = () => false) {
  return {
    nextQueued: () => nextQueued(getDb(), { deferAutomatic: shouldDefer() }),
    sentToday: () => sentTodayCount(getDb()),
    markSent: (id) => markSent(getDb(), id),
    markFailed: (id, error) => markFailed(getDb(), id, error),
  };
}

module.exports = {
  ensureMessageLogSchema,
  enqueueMessage,
  logFailedMessage,
  queueMemberMessage,
  sendMemberMessage,
  nextQueued,
  markSent,
  markFailed,
  retryMessage,
  sentTodayCount,
  queuedCount,
  recentMessages,
  createQueueStore,
  startOfLocalDayISO,
};
