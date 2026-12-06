const { readOwnerSummaryConfig } = require("./ownerSummaryConfig.js");
const { addDays, localDateStr } = require("../shared/dates.js");
const { clockMinutes } = require("../shared/quietHours.js");
const { enqueueMessage, queuedCount, sentTodayCount, startOfLocalDayISO } = require("./messageLog.js");
const { readDailyClosing } = require("./duesReport.js");
const { totalPending } = require("./ledger.js");

function backupStatus(settings) {
  if (settings.autoBackupError) return "Last automatic backup failed";
  if (!settings.autoBackupEnabled) return "Automatic backup is off";
  return settings.autoBackupLast ? `Last automatic backup: ${settings.autoBackupLast}` : "No automatic backup recorded";
}

function enqueueOwnerSummary(db, { now, dailyCap, settings = {} }) {
  return db.transaction(() => {
    const config = readOwnerSummaryConfig(db);
    if (!config.enabled || now.getHours() * 60 + now.getMinutes() < clockMinutes(config.at)) return false;
    if (sentTodayCount(db, now) + queuedCount(db) >= dailyCap) return false;
    const start = startOfLocalDayISO(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const end = startOfLocalDayISO(tomorrow);
    if (db.prepare("SELECT 1 FROM message_log WHERE type = 'owner_summary' AND createdAt >= ? AND createdAt < ?").get(start, end)) return false;
    const today = localDateStr(now);
    const checkIns = db.prepare("SELECT COUNT(*) FROM attendance WHERE date = ?").pluck().get(today);
    const expiring = db.prepare("SELECT COUNT(*) FROM members WHERE expiryDate = ? AND status IS NOT 'Frozen'").pluck().get(addDays(today, 1));
    const closing = readDailyClosing(db, today);
    const body = [
      `Owner daily summary · ${today}`,
      `Check-ins: ${checkIns}`,
      `Net collection: ₹${closing.net.toFixed(2)}`,
      `Expiring tomorrow: ${expiring}`,
      `Pending dues: ₹${totalPending(db).toFixed(2)}`,
      `Backup: ${backupStatus(settings)}`,
    ].join("\n");
    const queued = enqueueMessage(db, { memberName: "Gym Owner", phone: config.phone, type: "owner_summary", body },
      { recipientVerified: true, now });
    return queued.status === "queued";
  }).immediate();
}

module.exports = { enqueueOwnerSummary };
