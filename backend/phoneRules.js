/**
 * Phone uniqueness across members and trainers, plus the UNIQUE indexes.
 * The indexes are created only when no duplicates exist; otherwise the
 * duplicates are reported in-app (get-data-warnings) and startup continues.
 */
const { indianMobileDigits } = require("../shared/phone.js");
const MEMBER_INDEX = "idx_members_phone_unique";
const TRAINER_INDEX = "idx_trainers_phone_unique";

/** Returns the owner of `phone` ("member" or "trainer") as { kind, name } or null. */
function findPhoneOwner(db, phone, { excludeMemberId, excludeTrainerId, includeMemberId = false } = {}) {
  const stored = indianMobileDigits(phone);
  if (!stored) return null;
  const memberMatch = (row) => ({ kind: "member", name: row.name, ...(includeMemberId ? { id: row.id } : {}) });
  const member = db.prepare(`SELECT id, name FROM members WHERE phone = ? AND id != ?`).get(stored, excludeMemberId ?? -1);
  if (member) return memberMatch(member);
  const trainer = db.prepare(`SELECT id, name FROM trainers WHERE phone = ? AND id != ?`).get(stored, excludeTrainerId ?? -1);
  if (trainer) return { kind: "trainer", name: trainer.name };
  // Older profiles can still have formatted values. Do not change their rows.
  const legacyMember = db.prepare("SELECT id, name, phone FROM members WHERE id != ? AND length(phone) != 10")
    .all(excludeMemberId ?? -1).find((row) => indianMobileDigits(row.phone) === stored);
  if (legacyMember) return memberMatch(legacyMember);
  const legacyTrainer = db.prepare("SELECT name, phone FROM trainers WHERE id != ? AND length(phone) != 10")
    .all(excludeTrainerId ?? -1).find((row) => indianMobileDigits(row.phone) === stored);
  return legacyTrainer ? { kind: "trainer", name: legacyTrainer.name } : null;
}

function findDuplicates(db) {
  const members = db
    .prepare(`SELECT phone, COUNT(*) AS count, GROUP_CONCAT(name, ', ') AS names FROM members GROUP BY phone HAVING COUNT(*) > 1`)
    .all();
  const trainers = db
    .prepare(`SELECT phone, COUNT(*) AS count, GROUP_CONCAT(name, ', ') AS names FROM trainers WHERE phone IS NOT NULL GROUP BY phone HAVING COUNT(*) > 1`)
    .all();
  return [
    ...members.map((r) => ({ kind: "member", ...r })),
    ...trainers.map((r) => ({ kind: "trainer", ...r })),
  ];
}

function indexExists(db, name) {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type='index' AND name=?`).get(name);
}

/** True when the indexes are missing AND can be created safely (no duplicates). */
function phoneIndexesPending(db) {
  const tables = new Set(db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((r) => r.name));
  if (!tables.has("members") || !tables.has("trainers")) return false;
  const missing = !indexExists(db, MEMBER_INDEX) || !indexExists(db, TRAINER_INDEX);
  return missing && findDuplicates(db).length === 0;
}

/** Creates the indexes when safe. Returns the duplicates that blocked it (empty = OK). */
function ensurePhoneIndexes(db) {
  const duplicates = findDuplicates(db);
  if (duplicates.length > 0) return duplicates;
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${MEMBER_INDEX} ON members(phone)`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${TRAINER_INDEX} ON trainers(phone)`);
  return [];
}

module.exports = { findPhoneOwner, findDuplicates, phoneIndexesPending, ensurePhoneIndexes, MEMBER_INDEX, TRAINER_INDEX };
