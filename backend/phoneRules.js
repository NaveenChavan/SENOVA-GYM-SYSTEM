const { indianMobileDigits } = require("../shared/phone.js");
const TRAINER_INDEX = "idx_trainers_phone_unique";

function findTrainerByPhone(db, phone, excludeId = -1) {
  const digits = indianMobileDigits(phone);
  if (!digits) return null;
  return db.prepare("SELECT id, name FROM trainers WHERE phone = ? AND id != ?")
    .get(digits, excludeId)
    ?? db.prepare("SELECT id, name, phone FROM trainers WHERE id != ? AND length(phone) != 10")
      .all(excludeId).find((row) => indianMobileDigits(row.phone) === digits)
    ?? null;
}

function findDuplicates(db) {
  return db.prepare(`SELECT phone, COUNT(*) AS count, GROUP_CONCAT(name, ', ') AS names
    FROM trainers WHERE phone IS NOT NULL GROUP BY phone HAVING COUNT(*) > 1`)
    .all().map((row) => ({ kind: "trainer", ...row }));
}

function phoneIndexesPending(db) {
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trainers'").get();
  const hasIndex = db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(TRAINER_INDEX);
  return !!hasTable && !hasIndex && findDuplicates(db).length === 0;
}

function ensurePhoneIndexes(db) {
  const duplicates = findDuplicates(db);
  if (duplicates.length === 0) db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${TRAINER_INDEX} ON trainers(phone)`);
  return duplicates;
}

module.exports = { findTrainerByPhone, findDuplicates, phoneIndexesPending, ensurePhoneIndexes };
