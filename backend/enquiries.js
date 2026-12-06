const { validateEnquiryInput } = require("./validation.js");

function readEnquiries(db) {
  return db.prepare(`SELECT id, name, phone, source, status, nextFollowUp, notes, convertedMemberId
    FROM enquiries ORDER BY CASE WHEN status IN ('new', 'contacted') THEN 0 ELSE 1 END,
    COALESCE(nextFollowUp, '9999-12-31'), id DESC`).all();
}

function readEditableEnquiry(db, id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Choose a valid enquiry.");
  const entry = db.prepare("SELECT name, phone, status FROM enquiries WHERE id = ?").get(id);
  if (!entry) throw new Error("Enquiry not found.");
  if (entry.status === "converted") throw new Error("This enquiry was already converted.");
  return entry;
}

function saveEnquiry(db, input) {
  const { id } = input || {};
  const checked = validateEnquiryInput(input);
  if (checked.error) throw new Error(checked.error);
  if (id == null) {
    return db.prepare(`INSERT INTO enquiries (name, phone, source, status, nextFollowUp, notes, createdAt)
      VALUES (@name, @phone, @source, @status, @nextFollowUp, @notes, @createdAt)`)
      .run({ ...checked.value, createdAt: new Date().toISOString() }).lastInsertRowid;
  }
  return db.transaction(() => {
    readEditableEnquiry(db, id);
    db.prepare(`UPDATE enquiries SET name = @name, phone = @phone, source = @source,
      status = @status, nextFollowUp = @nextFollowUp, notes = @notes WHERE id = @id`).run({ ...checked.value, id });
    return id;
  }).immediate();
}

function convertEnquiry(db, id, register) {
  return db.transaction(() => {
    const enquiry = readEditableEnquiry(db, id);
    if (enquiry.status === "closed") throw new Error("Reopen this enquiry before converting it.");
    const member = register({ name: enquiry.name, phone: enquiry.phone });
    db.prepare("UPDATE enquiries SET status = 'converted', convertedMemberId = ? WHERE id = ?").run(member.id, id);
    return member;
  }).immediate();
}

module.exports = { readEnquiries, saveEnquiry, convertEnquiry };
