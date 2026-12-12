const { indianMobileDigits } = require("../shared/phone.js");
const { addDays, isDateStr } = require("../shared/dates.js");
const { appendAudit } = require("./audit.js");

function validDate(date) {
  return isDateStr(date) && addDays(date, 0) === date;
}

function createTrainerMembership(db, { trainerId, plan, startDate, endDate } = {}, plans, actorRole) {
  if (!Number.isSafeInteger(trainerId) || trainerId < 1) throw new Error("Choose a trainer.");
  if (plan !== "Staff" && !plans.some(({ name }) => name === plan)) throw new Error("Choose a valid plan.");
  if (!validDate(startDate)) throw new Error("Enter a valid start date.");
  const expiryDate = endDate || null;
  if (expiryDate !== null && (!validDate(expiryDate) || expiryDate < startDate)) {
    throw new Error("Enter an end date on or after the start date.");
  }

  return db.transaction(() => {
    const trainer = db.prepare("SELECT name, phone FROM trainers WHERE id = ?").get(trainerId);
    if (!trainer) throw new Error("Trainer not found.");
    const phone = indianMobileDigits(trainer.phone);
    if (!phone) throw new Error("Set a valid mobile number on the trainer profile first.");
    if (db.prepare("SELECT id FROM members WHERE trainerId = ?").get(trainerId)) {
      throw new Error("This trainer already has a membership.");
    }
    const { lastInsertRowid } = db.prepare(`INSERT INTO members
      (name, phone, plan, amountPaid, amountPending, joinDate, expiryDate, memberSince, cycleStart, remindersEnabled, member_type, trainerId)
      VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, 0, 'trainer', ?)`)
      .run(trainer.name, phone, plan, startDate, expiryDate, startDate, startDate, trainerId);
    appendAudit(db, { action: "trainer.membership", entityType: "member", entityId: lastInsertRowid, after: { plan, startDate, expiryDate, trainerId }, actorRole });
    return lastInsertRowid;
  }).immediate();
}

module.exports = { createTrainerMembership };
