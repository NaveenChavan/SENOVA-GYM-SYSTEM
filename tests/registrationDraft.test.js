const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateRegistrationChoices } = require("../shared/registrationDraft.js");

test("registration requires an explicit plan and opening payment amount", () => {
  const plans = [{ name: "Monthly", days: 30, price: 1500 }];
  assert.match(validateRegistrationChoices({ plan: "", amountPaid: "0" }, plans), /plan/i);
  assert.match(validateRegistrationChoices({ plan: "Monthly", amountPaid: "" }, plans), /amount received/i);
  assert.match(validateRegistrationChoices({ plan: "Monthly", amountPaid: "900", paymentMode: "" }, plans), /payment method/i);
  assert.equal(validateRegistrationChoices({ plan: "Monthly", amountPaid: "0", paymentMode: "" }, plans), null);
  assert.equal(validateRegistrationChoices({ plan: "Monthly", amountPaid: "900", paymentMode: "Cash" }, plans), null);
});

test("registration without a photo is listed even when the gym contact uses that number", (t) => {
  const { makeTempDb } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations");
  const { registerMember } = require("../backend/ledger.js");
  const { listMembers } = require("../backend/membersQuery.js");
  const { findPhoneOwner } = require("../backend/phoneRules.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const phone = "9000000021";
  db.prepare("INSERT INTO settings (key, value) VALUES ('gymPhone', ?)").run(JSON.stringify(phone));
  assert.equal(findPhoneOwner(db, phone), null);
  const { id } = registerMember(db, {
    name: "Fixture Member", phone, age: null, sex: "", plan: "Monthly", paymentMode: "",
    amountPaid: 0, amountPending: 0, joinDate: "2026-12-12", expiryDate: "2027-01-11",
    photo: null, descriptorJson: null, remindersEnabled: 0,
  }, "2026-12-12", undefined, { details: true });
  const [registered] = listMembers(db);
  assert.equal(registered.id, id);
  assert.equal(registered.hasPhoto, false);
  assert.deepEqual(findPhoneOwner(db, "+91 " + phone, { includeMemberId: true }),
    { kind: "member", name: "Fixture Member", id });
});
