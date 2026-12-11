function readMemberActivity(db, memberId) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) throw new Error("Invalid member ID.");
  const dates = db.prepare("SELECT memberSince, cycleStart FROM members WHERE id = ?").get(memberId);
  if (!dates) throw new Error("Member not found.");

  const payments = db.prepare(`SELECT id, amount, mode, type, paidOn FROM payments
    WHERE memberId = ? ORDER BY paidOn DESC, id DESC LIMIT 20`).all(memberId);
  const visits = db.prepare(`SELECT id, date, checkInTime FROM attendance
    WHERE memberId = ? ORDER BY date DESC, id DESC LIMIT 20`).all(memberId);
  return { dates, payments, visits };
}

module.exports = { readMemberActivity };
