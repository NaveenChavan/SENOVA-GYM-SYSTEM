/**
 * Member queries for the renderer. Photos and face descriptors are large, so
 * list queries never include them: rows carry hasPhoto / hasFaceDescriptor and
 * photos are fetched one at a time (getMemberPhoto) when they are displayed.
 */
const LIST_COLUMNS = `id, name, phone, age, sex, plan, paymentMode, amountPaid, amountPending,
  joinDate, joinTime, expiryDate, status, assignedTrainerId, notes, remindersEnabled, member_type, trainerId, cycleCharge,
  (photo IS NOT NULL AND photo != '') AS hasPhoto,
  (faceDescriptor IS NOT NULL AND faceDescriptor != '') AS hasFaceDescriptor`;

function toBooleans(row) {
  return { ...row, hasPhoto: !!row.hasPhoto, hasFaceDescriptor: !!row.hasFaceDescriptor };
}

function listMembers(db) {
  return db.prepare(`SELECT ${LIST_COLUMNS} FROM members ORDER BY id DESC`).all().map(toBooleans);
}

function getMemberPhoto(db, id) {
  const row = db.prepare(`SELECT photo FROM members WHERE id = ?`).get(id);
  return row?.photo || null;
}

/**
 * Data for Face Scan. Stored descriptors come from a dedicated query;
 * photos are only needed for members that have a photo but no descriptor
 * yet (or for all of them when `force` is set, i.e. "Resync Faces").
 */
function getFaceData(db, { force = false } = {}) {
  const withPhoto = `photo IS NOT NULL AND photo != ''`;
  const hasConsent = `consentAt IS NOT NULL AND consentVersion IS NOT NULL`;
  const descriptors = db
        .prepare(`SELECT id, faceDescriptor FROM members WHERE ${withPhoto} AND faceDescriptor IS NOT NULL AND faceDescriptor != ''${force ? ` AND NOT (${hasConsent})` : ""}`)
        .all()
        .flatMap((row) => {
          try {
            const descriptor = JSON.parse(row.faceDescriptor);
            return Array.isArray(descriptor) && descriptor.length === 128 ? [{ id: row.id, descriptor }] : [];
          } catch {
            return []; // corrupt descriptor: treated as missing below
          }
        });
  const have = new Set(descriptors.map((d) => d.id));
  const needPhoto = db
    .prepare(`SELECT id FROM members WHERE ${withPhoto} AND ${hasConsent}`)
    .all()
    .map((r) => r.id)
    .filter((id) => !have.has(id));
  return { descriptors, needPhoto };
}

module.exports = { listMembers, getMemberPhoto, getFaceData, LIST_COLUMNS };
