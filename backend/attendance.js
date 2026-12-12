const { daysRemaining, localDateStr, memberStatus } = require("../shared/dates.js");

function recordAttendance(db, { memberId, source, now = new Date() }) {
  if (!Number.isSafeInteger(memberId) || memberId < 1) return { success: false, error: "Choose a valid member." };
  const today = localDateStr(now);
  return db.transaction(() => {
    const member = db.prepare(`SELECT name, phone, status, expiryDate, joinDate, member_type,
      (photo IS NOT NULL AND photo != '' AND faceDescriptor IS NOT NULL AND faceDescriptor != '') AS hasFace
      FROM members WHERE id = ?`).get(memberId);
    if (!member || memberStatus(member, today) !== "Active") {
      return { success: false, error: "This membership is not active." };
    }
    if (source === "face" && !member.hasFace) {
      return { success: false, error: "Face check-in is unavailable for this member. Ask the front desk." };
    }
    const existing = db.prepare("SELECT id FROM attendance WHERE memberId = ? AND date = ?").get(memberId, today);
    if (existing) return { success: false, duplicate: true };
    db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, ?, ?)")
      .run(memberId, member.name, member.phone, now.toISOString(), today);
    const firstName = member.name.trim().split(/\s+/)[0];
    return { success: true, firstName, daysLeft: daysRemaining(member.expiryDate, today) };
  }).immediate();
}

function isWindowMainFrame(window, event) {
  return Boolean(window && !window.isDestroyed() && event?.sender === window.webContents
    && event.senderFrame && event.senderFrame === window.webContents.mainFrame);
}

module.exports = { recordAttendance, isWindowMainFrame };
