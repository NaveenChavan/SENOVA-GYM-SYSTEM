const { addDays, daysBetween, isDateStr } = require("../shared/dates.js");
const { appendAudit } = require("./audit.js");
const { photoConsentRecord } = require("../shared/photoConsent.js");

const LIFECYCLE = "plan, joinDate, expiryDate, status, frozenOn";

function updateMember(db, member, actorRole) {
  const { id, name, phone, age, sex, plan, paymentMode, status, joinDate, joinTime, expiryDate,
    photoChanged, faceDescriptor, photo, assignedTrainerId, remindersEnabled } = member;
  return db.transaction(() => {
    const lifecycle = db.prepare(`SELECT ${LIFECYCLE}, member_type FROM members WHERE id = ?`);
    const before = lifecycle.get(id);
    if (!before) throw new Error("Member not found.");
    if (status != null && status !== before.status) throw new Error("Use Freeze or Unfreeze to change membership status.");

    const isTrainer = before.member_type === "trainer";
    const effectiveStart = joinDate || before.joinDate;
    if (isTrainer && (effectiveStart && addDays(effectiveStart, 0) !== effectiveStart
      || expiryDate && (addDays(expiryDate, 0) !== expiryDate || expiryDate < effectiveStart))) {
      throw new Error("Enter valid membership dates with the end date on or after the start date.");
    }
    const touchesPhoto = photoChanged === true;
    const values = [name, phone, age, sex, plan, isTrainer ? "" : paymentMode, assignedTrainerId || "None", joinDate || null,
      joinTime || null, expiryDate || null, remindersEnabled == null ? null : Number(Boolean(remindersEnabled))];
    if (touchesPhoto) {
      const descriptor = photo && Array.isArray(faceDescriptor) && faceDescriptor.length === 128 ? JSON.stringify(faceDescriptor) : null;
      const { consentAt, consentVersion } = photoConsentRecord(member.consentGranted, Boolean(photo));
      values.push(photo || null, descriptor, consentAt, consentVersion);
    }
    db.prepare(`UPDATE members SET name=?, phone=?, age=?, sex=?, plan=?, paymentMode=?, assignedTrainerId=?,
      joinDate=COALESCE(?, joinDate), joinTime=COALESCE(?, joinTime), expiryDate=${isTrainer ? "?" : "COALESCE(?, expiryDate)"},
      remindersEnabled=COALESCE(?, remindersEnabled)${touchesPhoto ? ", photo=?, faceDescriptor=?, consentAt=?, consentVersion=?" : ""} WHERE id=?`)
      .run(...values, id);

    const after = lifecycle.get(id);
    if (Object.keys(before).some((key) => before[key] !== after[key])) {
      appendAudit(db, { action: "member.update", entityType: "member", entityId: id, before, after, actorRole });
    }
  })();
}

function setMemberFrozen(db, id, frozen, today, actorRole) {
  return db.transaction(() => {
    const before = db.prepare(`SELECT ${LIFECYCLE} FROM members WHERE id = ?`).get(id);
    if (!before) throw new Error("Member not found.");
    if ((before.status === "Frozen") === frozen) return false;

    let expiryDate = before.expiryDate;
    if (!frozen && isDateStr(before.frozenOn)) {
      if (today < before.frozenOn) throw new Error("Check the PC date before unfreezing this membership.");
      if (isDateStr(expiryDate)) expiryDate = addDays(expiryDate, daysBetween(before.frozenOn, today));
    }
    const after = { ...before, expiryDate, status: frozen ? "Frozen" : "Active", frozenOn: frozen ? today : null };
    db.prepare("UPDATE members SET status = ?, frozenOn = ?, expiryDate = ? WHERE id = ?")
      .run(after.status, after.frozenOn, after.expiryDate, id);
    appendAudit(db, { action: frozen ? "member.freeze" : "member.unfreeze", entityType: "member", entityId: id, before, after, actorRole });
    return true;
  })();
}

function deleteMember(db, id, actorRole) {
  return db.transaction(() => {
    // Store the membership and balance before-state without retaining a second copy of identifying data.
    const before = db.prepare(`SELECT ${LIFECYCLE}, memberSince, cycleStart, amountPaid, amountPending,
      paymentMode, assignedTrainerId, remindersEnabled FROM members WHERE id = ?`).get(id);
    if (!before) return false;
    db.prepare("DELETE FROM members WHERE id = ?").run(id);
    appendAudit(db, { action: "member.delete", entityType: "member", entityId: id, before, actorRole });
    return true;
  })();
}

module.exports = { updateMember, setMemberFrozen, deleteMember };
