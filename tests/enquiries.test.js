const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { eraseMember } = require("../backend/memberPrivacy.js");
const { readMemberExport } = require("../backend/memberExport.js");

const today = "2026-12-07";
const enquiry = { name: "Fixture Lead", phone: "+91 90000 00010", nextFollowUp: "2026-12-08", source: "Walk-in", notes: "Fixture notes" };

function setup(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  return db;
}

test("enquiry editing normalizes the phone and validates calendar dates and statuses", (t) => {
  const { saveEnquiry, readEnquiries } = require("../backend/enquiries.js");
  const db = setup(t);
  assert.throws(() => saveEnquiry(db, { ...enquiry, nextFollowUp: "2026-02-30" }), /follow-up date/i);
  assert.throws(() => saveEnquiry(db, { ...enquiry, status: "converted" }), /status/i);
  const id = saveEnquiry(db, enquiry);
  assert.equal(readEnquiries(db)[0].phone, "9000000010");
  saveEnquiry(db, { ...enquiry, id, status: "contacted" });
  assert.equal(readEnquiries(db)[0].status, "contacted");
});

test("conversion uses the saved enquiry and links atomically once", (t) => {
  const { saveEnquiry, readEnquiries, convertEnquiry } = require("../backend/enquiries.js");
  const db = setup(t);
  const id = saveEnquiry(db, enquiry);
  assert.throws(() => convertEnquiry(db, id, (recipient) => {
    insertMember(db, recipient);
    throw new Error("fixture posting failure");
  }), /fixture posting failure/);
  assert.equal(db.prepare("SELECT COUNT(*) FROM members").pluck().get(), 0);
  assert.equal(readEnquiries(db)[0].status, "new");
  const result = convertEnquiry(db, id, (recipient) => insertMember(db, { ...recipient, joinDate: today }));
  assert.equal(result.name, enquiry.name);
  assert.equal(readEnquiries(db)[0].convertedMemberId, result.id);
  assert.throws(() => convertEnquiry(db, id, () => assert.fail("already converted")), /already converted/i);
  assert.throws(() => saveEnquiry(db, { ...enquiry, id, status: "contacted" }), /already converted/i);
  assert.equal(readMemberExport(db, result.id).enquiries[0].id, id);
  assert.equal(eraseMember(db, result.id, "owner"), true);
  assert.deepEqual(readEnquiries(db), []);
});
