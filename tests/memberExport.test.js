const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { readMemberExport, memberExportHtml } = require("../backend/memberExport.js");

test("member export scopes profile data, attendance, payment history and messages to the selected record", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const selected = insertMember(db, { name: "Selected", phone: "9000000001" });
  const other = insertMember(db, { name: "Other", phone: "9000000002" });
  const insertAttendance = db.prepare("INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, '09:00', '2025-01-01')");
  const insertPayment = db.prepare("INSERT INTO payments (memberId, memberName, amount, type, paidOn, createdAt) VALUES (?, ?, ?, 'registration', '2025-01-01', '2025-01-01T00:00:00.000Z')");
  const insertMessage = db.prepare("INSERT INTO message_log (memberId, memberName, phone, type, status, createdAt, body) VALUES (?, ?, ?, 'bill', 'sent', '2025-01-01', ?)");
  for (const member of [selected, other]) {
    insertAttendance.run(member.id, member.name, member.phone);
    insertPayment.run(member.id, member.name, member.amountPaid);
    insertMessage.run(member.id, member.name, member.phone, `${member.name} message`);
  }
  const result = readMemberExport(db, selected.id);
  assert.equal(result.member.id, selected.id);
  assert.deepEqual(result.attendance.map(({ memberId }) => memberId), [selected.id]);
  assert.deepEqual(result.payments.map(({ memberId }) => memberId), [selected.id]);
  assert.deepEqual(result.messages.map(({ memberId }) => memberId), [selected.id]);
  assert.doesNotMatch(JSON.stringify(result), /Other message/);
  assert.throws(() => readMemberExport(db, 999), /member not found/i);
});

test("PDF export escapes member text and keeps photo and descriptor data in the JSON export", () => {
  const member = { name: "<b>Fixture</b>", photo: "fixture-photo", faceDescriptor: "fixture-descriptor" };
  const html = memberExportHtml({ member, attendance: [], payments: [], messages: [], reminders: [], audit: [], exportedAt: "2025-01-01" });
  assert.match(html, /&lt;b&gt;Fixture&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Fixture<\/b>|fixture-photo|fixture-descriptor/);
  assert.match(html, /JSON export/);
});
