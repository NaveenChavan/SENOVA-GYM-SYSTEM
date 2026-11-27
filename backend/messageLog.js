/**
 * message_log: every outbound WhatsApp message and its real outcome.
 * status: 'queued' | 'sent' | 'failed'. `body` holds the text so queued
 * messages survive a restart and Retry can resend them.
 */
const { normalizeIndianPhone } = require("../shared/phone.js");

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
function enqueueMessage(db, { memberId, memberName, phone, type, body }) {
  const normalized = normalizeIndianPhone(phone);
  const status = normalized ? "queued" : "failed";
  const error = normalized ? null : "Invalid phone number";
  const info = db
    .prepare(
      `INSERT INTO message_log (memberId, memberName, phone, type, status, error, createdAt, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(memberId ?? null, memberName || null, normalized || String(phone ?? ""), type, status, error, new Date().toISOString(), body);
  return { id: info.lastInsertRowid, status, error };
}

/** Same as enqueueMessage but records a failure reason without queueing (e.g. WhatsApp disconnected). */
function logFailedMessage(db, fields, reason) {
  const result = enqueueMessage(db, fields);
  if (result.status === "failed") return result;
  markFailed(db, result.id, reason);
  return { id: result.id, status: "failed", error: reason };
}

// Bills and manual dues messages go before automatic reminders; FIFO within each group.
const NEXT_QUEUED_SQL = `SELECT * FROM message_log WHERE status = 'queued'
  ORDER BY CASE WHEN type LIKE 'reminder_%' THEN 1 ELSE 0 END, id LIMIT 1`;

function nextQueued(db) {
  return db.prepare(NEXT_QUEUED_SQL).get();
}

function markSent(db, id) {
  db.prepare(`UPDATE message_log SET status = 'sent', error = NULL, sentAt = ? WHERE id = ?`).run(new Date().toISOString(), id);
}

function markFailed(db, id, error) {
  db.prepare(`UPDATE message_log SET status = 'failed', error = ? WHERE id = ?`).run(String(error).slice(0, 300), id);
}

/** Failed -> queued. Returns false when the row is missing or not failed. */
function retryMessage(db, id) {
  const info = db
    .prepare(`UPDATE message_log SET status = 'queued', error = NULL WHERE id = ? AND status = 'failed' AND body IS NOT NULL`)
    .run(id);
  return info.changes > 0;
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

function recentMessages(db, limit = 100) {
  return db
    .prepare(
      `SELECT id, memberId, memberName, phone, type, status, error, createdAt, sentAt FROM message_log ORDER BY id DESC LIMIT ?`,
    )
    .all(limit);
}

/** Store adapter for shared/outboundQueue.js. */
function createQueueStore(getDb) {
  return {
    nextQueued: () => nextQueued(getDb()),
    sentToday: () => sentTodayCount(getDb()),
    markSent: (id) => markSent(getDb(), id),
    markFailed: (id, error) => markFailed(getDb(), id, error),
  };
}

module.exports = {
  ensureMessageLogSchema,
  enqueueMessage,
  logFailedMessage,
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
