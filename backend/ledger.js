/**
 * Payment ledger. Every rupee received is one immutable row in `payments`.
 * Revenue is always SUM(payments.amount); members.amountPaid / amountPending
 * are caches controlled by this module. Pending dues carry across cycles.
 *
 * `memberName` and `plan` are snapshots so rows survive member deletion and
 * renewals onto a different plan. Nothing here deletes from `payments`.
 *
 * Every function takes the better-sqlite3 handle, so tests can pass a temp DB.
 */
const { parseAmount } = require("../shared/money.js");
const { appendAudit } = require("./audit.js");
const { photoConsentRecord } = require("../shared/photoConsent.js");

const MIGRATION_FLAG = "paymentsMigrated";

function ensureLedgerSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      memberName TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT,
      type TEXT NOT NULL,
      paidOn TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      plan TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_payments_paidOn ON payments(paidOn)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_payments_memberId ON payments(memberId)`);
}

function insertPayment(db, { memberId, memberName, amount, mode, type, paidOn, plan }) {
  return db.prepare(
    `INSERT INTO payments (memberId, memberName, amount, mode, type, paidOn, createdAt, plan)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(memberId, memberName, amount, mode || null, type, paidOn, new Date().toISOString(), plan || null).lastInsertRowid;
}

function issueReceipt(db, paymentId, today) {
  return db.prepare("INSERT INTO receipts (paymentId, issuedOn) VALUES (?, ?)").run(paymentId, today).lastInsertRowid;
}

/** Registration money counts on the join date, but never on a future date. */
function registrationPaidOn(joinDate, today) {
  return joinDate && joinDate <= today ? joinDate : today;
}

/** Insert a registration payment row when money was actually paid. */
function recordRegistrationPayment(db, member, memberId, today) {
  const amount = parseAmount(member.amountPaid);
  if (!amount) return;
  return insertPayment(db, {
    memberId,
    memberName: member.name,
    amount,
    mode: member.paymentMode,
    type: "registration",
    paidOn: registrationPaidOn(member.joinDate, today),
    plan: member.plan,
  });
}

/** Register a validated member and post the opening payment atomically. */
function registerMember(db, member, today, now, { details = false, imported = false } = {}) {
  const { name, phone, age, sex, plan, paymentMode, amountPaid, amountPending, joinDate, joinTime,
    expiryDate, assignedTrainerId, photo, descriptorJson, remindersEnabled, cycleCharge } = member;
  const { consentAt, consentVersion } = photoConsentRecord(member.consentGranted, Boolean(photo || descriptorJson), now);
  return db.transaction(() => {
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO members
      (name, phone, age, sex, plan, paymentMode, amountPaid, amountPending, joinDate, joinTime, expiryDate,
        assignedTrainerId, photo, faceDescriptor, remindersEnabled, memberSince, cycleStart, consentAt, consentVersion, cycleCharge)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        name, phone, age, sex, plan, paymentMode, amountPaid, amountPending, joinDate, joinTime || null,
        expiryDate, assignedTrainerId || "None", photo || null, descriptorJson, remindersEnabled === 0 ? 0 : 1,
        joinDate, joinDate, consentAt, consentVersion, cycleCharge ?? null,
      );
    const paymentId = recordRegistrationPayment(db, member, id, today);
    const receipt = paymentId && !imported ? issueReceipt(db, paymentId, today) : null;
    return details ? { id, receipt } : id;
  })();
}

/**
 * Renewal: overwrite the member's current-cycle fields (as before) and add a
 * payment row. Returns false when the member does not exist.
 */
function renewMember(db, payload, today, { details = false } = {}) {
  const { id, plan, paymentMode, expiryDate, startDate, notes, cycleCharge } = payload;
  const amountPaid = parseAmount(payload.amountPaid);
  const amountPending = parseAmount(payload.amountPending);
  if (amountPaid === null || amountPending === null) throw new Error("Amounts must be zero or positive numbers.");

  const run = db.transaction(() => {
    const member = db.prepare(`SELECT id, name, amountPending FROM members WHERE id = ?`).get(id);
    if (!member) return false;
    const cycleStart = startDate || expiryDate;
    const carriedPending = roundMoney(Number(member.amountPending || 0) + amountPending);
    db.prepare(
      `UPDATE members SET plan=?, paymentMode=?, amountPaid=?, amountPending=?, expiryDate=?, joinDate=?, cycleStart=?, notes=?, cycleCharge=? WHERE id=?`,
    ).run(plan, paymentMode, amountPaid, carriedPending, expiryDate, cycleStart, cycleStart, notes || null, cycleCharge ?? null, id);
    let receipt = null;
    if (amountPaid > 0) {
      const paymentId = insertPayment(db, {
        memberId: id,
        memberName: member.name,
        amount: amountPaid,
        mode: paymentMode,
        type: "renewal",
        paidOn: today,
        plan,
      });
      receipt = issueReceipt(db, paymentId, today);
    }
    return details ? { receipt } : true;
  });
  return run.immediate();
}

function roundMoney(amount) {
  const cents = Math.round(Math.abs(amount) * 100);
  if (!Number.isSafeInteger(cents)) throw new Error("The amount is outside the supported range.");
  return Math.sign(amount) * cents / 100;
}

function correctionReason(reason) {
  const cleaned = typeof reason === "string" ? reason.trim() : "";
  if (!cleaned || cleaned.length > 300) throw new Error("Enter a reason of up to 300 characters.");
  return cleaned;
}

function correctionMember(db, id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Choose a valid member.");
  const member = db.prepare("SELECT name, plan, amountPaid, amountPending FROM members WHERE id = ?").get(id);
  if (!member) throw new Error("Member not found.");
  return member;
}

/** Correct money already received. Pending dues are unaffected. */
function correctCollected(db, { memberId, amount, reason }, today, actorRole) {
  const explanation = correctionReason(reason);
  if (typeof amount !== "number" && typeof amount !== "string") throw new Error("Enter a non-zero adjustment amount.");
  const delta = roundMoney(Number(amount));
  if (!delta) throw new Error("Enter a non-zero adjustment amount.");
  return db.transaction(() => {
    const { name, plan, ...before } = correctionMember(db, memberId);
    const after = { ...before, amountPaid: roundMoney(Number(before.amountPaid || 0) + delta) };
    db.prepare("UPDATE members SET amountPaid = ? WHERE id = ?").run(after.amountPaid, memberId);
    insertPayment(db, { memberId, memberName: name, amount: delta, type: "adjustment", paidOn: today, plan });
    appendAudit(db, { action: "payment.adjust", entityType: "member", entityId: memberId, before, after, reason: explanation, actorRole });
    return after;
  })();
}

/** Change outstanding dues without recording a payment. */
function correctPending(db, { memberId, pending, reason }, actorRole) {
  const explanation = correctionReason(reason);
  const entered = typeof pending === "number" || (typeof pending === "string" && pending.trim());
  if (!entered || Number(pending) < 0) {
    throw new Error("Enter the new non-negative pending amount.");
  }
  const amountPending = roundMoney(Number(pending));
  return db.transaction(() => {
    const { amountPaid, amountPending: oldPending } = correctionMember(db, memberId);
    const before = { amountPaid, amountPending: oldPending };
    const after = { amountPaid, amountPending };
    db.prepare("UPDATE members SET amountPending = ? WHERE id = ?").run(amountPending, memberId);
    appendAudit(db, { action: "payment.pendingCorrect", entityType: "member", entityId: memberId, before, after, reason: explanation, actorRole });
    return after;
  })();
}

/**
 * Collect outstanding dues: add a 'dues' payment and reduce amountPending,
 * never below zero. The full received amount is recorded even if it exceeds
 * the pending balance (the money was received).
 */
function collectDues(db, { memberId, amount, mode }, today, { details = false } = {}) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) throw new Error("Choose a valid member.");
  const paid = parseAmount(amount);
  if (!paid || paid <= 0) throw new Error("Enter an amount greater than zero.");

  const run = db.transaction(() => {
    const member = db.prepare(`SELECT id, name, plan, amountPending FROM members WHERE id = ?`).get(memberId);
    if (!member) throw new Error("Member not found.");
    const remaining = Math.max(0, Math.round((Number(member.amountPending || 0) - paid) * 100) / 100);
    db.prepare(`UPDATE members SET amountPending = ? WHERE id = ?`).run(remaining, memberId);
    const paymentId = insertPayment(db, {
      memberId,
      memberName: member.name,
      amount: paid,
      mode,
      type: "dues",
      paidOn: today,
      plan: member.plan,
    });
    const receipt = issueReceipt(db, paymentId, today);
    return details ? { remaining, receipt } : remaining;
  });
  return run.immediate();
}

/**
 * One-time migration of pre-ledger data: one 'migrated' row per member with
 * amountPaid > 0, dated joinDate. Guarded by a settings flag and by a
 * per-member check, so running it twice never duplicates rows. The caller
 * must snapshot the database first (see snapshot.js).
 */
function migrateMembersToLedger(db, today) {
  const flagged = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(MIGRATION_FLAG);
  if (flagged) return { ran: false, inserted: 0 };

  const run = db.transaction(() => {
    const members = db
      .prepare(
        `SELECT id, name, plan, paymentMode, joinDate, amountPaid FROM members
         WHERE CAST(amountPaid AS REAL) > 0
           AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.memberId = members.id AND p.type = 'migrated')`,
      )
      .all();
    for (const m of members) {
      insertPayment(db, {
        memberId: m.id,
        memberName: m.name,
        amount: Number(m.amountPaid),
        mode: m.paymentMode,
        type: "migrated",
        paidOn: m.joinDate || today,
        plan: m.plan,
      });
    }
    db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`).run(MIGRATION_FLAG, "true");
    return members.length;
  });
  return { ran: true, inserted: run() };
}

/** True when the migration still has to run (flag missing). */
function needsLedgerMigration(db) {
  const hasSettings = db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings'`).get();
  if (!hasSettings) return true;
  return !db.prepare(`SELECT 1 FROM settings WHERE key = ?`).get(MIGRATION_FLAG);
}

// ─── Reports ─────────────────────────────────────────────────

function totalRevenue(db) {
  return db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM payments`).get().total;
}

function totalPending(db) {
  return db.prepare(`SELECT COALESCE(SUM(CAST(amountPending AS REAL)), 0) AS total FROM members`).get().total;
}

function revenueWhere(filters) {
  const clauses = [];
  const params = [];
  if (filters?.plan) { clauses.push(`plan = ?`); params.push(filters.plan); }
  if (filters?.year) { clauses.push(`substr(paidOn, 1, 4) = ?`); params.push(String(filters.year)); }
  if (filters?.month) { clauses.push(`substr(paidOn, 6, 2) = ?`); params.push(String(filters.month)); }
  return { where: clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "", params };
}

/**
 * Revenue grouped by plan. Paid comes from `payments` (by paidOn); pending is
 * each paying member's current amountPending, grouped by their current plan.
 */
function revenueByPlan(db, filters) {
  const { where, params } = revenueWhere(filters);
  const paidRows = db
    .prepare(
      `SELECT plan, COUNT(DISTINCT memberId) AS memberCount, SUM(amount) AS totalPaid
       FROM payments${where} GROUP BY plan ORDER BY totalPaid DESC`,
    )
    .all(...params);
  const pendingRows = db
    .prepare(
      `SELECT plan, SUM(CAST(amountPending AS REAL)) AS totalPending FROM members
       WHERE id IN (SELECT DISTINCT memberId FROM payments${where}) GROUP BY plan`,
    )
    .all(...params);
  const pendingByPlan = new Map(pendingRows.map((r) => [r.plan, r.totalPending]));
  return paidRows.map((r) => ({ ...r, totalPending: pendingByPlan.get(r.plan) || 0 }));
}

module.exports = {
  MIGRATION_FLAG,
  ensureLedgerSchema,
  insertPayment,
  registrationPaidOn,
  recordRegistrationPayment,
  registerMember,
  renewMember,
  collectDues,
  correctCollected,
  correctPending,
  migrateMembersToLedger,
  needsLedgerMigration,
  totalRevenue,
  totalPending,
  revenueByPlan,
};
