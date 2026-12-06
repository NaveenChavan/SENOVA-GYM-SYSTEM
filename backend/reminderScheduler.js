/**
 * Finds members whose expiry reminder is due and puts them in the outbound
 * queue (message_log). It never sends anything itself. The reminder is marked
 * in reminder_log at enqueue time, so a slow queue cannot cause duplicates;
 * a failed message can be retried from the WhatsApp tab.
 */
const { localDateStr } = require("../shared/dates.js");
const { selectReminderStage, planReminderBatch } = require("../shared/reminders.js");
const { renderMessageTemplate, templateForExpiryStage } = require("../shared/messageTemplates.js");
const { isMessageTypeEnabled } = require("../shared/messagePolicy.js");
const { enqueueMessage, queuedCount, sentTodayCount } = require("./messageLog.js");

/** Map memberId -> { stage: localDate } for the CURRENT expiry date of each member. */
function loadSentStages(db) {
  const rows = db
    .prepare(
      `SELECT r.memberId, r.reminderType, r.sentAt FROM reminder_log r
       JOIN members m ON m.id = r.memberId AND m.expiryDate = r.expiryDate`,
    )
    .all();
  const byMember = new Map();
  for (const row of rows) {
    const stages = byMember.get(row.memberId) || {};
    // Rows written before the 3-reminder cap used the single stage "overdue".
    const stage = row.reminderType === "overdue" ? "overdue_1" : row.reminderType;
    stages[stage] = localDateStr(new Date(row.sentAt));
    byMember.set(row.memberId, stages);
  }
  return byMember;
}

function findDueReminders(db, today) {
  const members = db
    .prepare(
      `SELECT id, name, phone, plan, expiryDate FROM members
       WHERE status = 'Active' AND remindersEnabled = 1 AND expiryDate IS NOT NULL AND expiryDate != ''`,
    )
    .all();
  const sentByMember = loadSentStages(db);
  const due = [];
  for (const member of members) {
    const stage = selectReminderStage({ expiryDate: member.expiryDate, today, sent: sentByMember.get(member.id) || {} });
    if (stage) due.push({ member, stage });
  }
  return due;
}

function markReminderSent(db, memberId, stage, expiryDate) {
  db.prepare(
    `INSERT OR IGNORE INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, ?, ?, ?)`,
  ).run(memberId, stage, expiryDate, new Date().toISOString());
}

/**
 * Enqueues due reminders, oldest expiry first, never more than the remaining
 * daily capacity (cap - sent today - already queued). Returns the count.
 */
function enqueueDueReminders(db, { today, dailyCap, gymName, gymPhone, language, templateEnabled }) {
  const slots = dailyCap - sentTodayCount(db) - queuedCount(db);
  const enabled = findDueReminders(db, today).filter(({ stage }) => isMessageTypeEnabled(templateForExpiryStage(stage), templateEnabled));
  const batch = planReminderBatch(enabled, slots);
  const run = db.transaction(() => {
    for (const { member, stage } of batch) {
      enqueueMessage(db, {
        memberId: member.id,
        memberName: member.name,
        phone: member.phone,
        type: `reminder_${stage}`,
        body: renderMessageTemplate(templateForExpiryStage(stage), language, { ...member, gymName, gymPhone }),
      }, { recipientVerified: true });
      markReminderSent(db, member.id, stage, member.expiryDate);
    }
  });
  run();
  return batch.length;
}

module.exports = { findDueReminders, enqueueDueReminders };
