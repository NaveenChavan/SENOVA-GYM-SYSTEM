const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateMemberInput, validateRenewalInput, validateTrainerInput } = require("../backend/validation.js");
const phoneRules = require("../backend/phoneRules.js");
const { listMembers, getMemberPhoto, getFaceData } = require("../backend/membersQuery.js");
const { escapeHtml } = require("../shared/html.js");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");

const good = {
  name: "Asha Rao", phone: "9876543210", age: "25", sex: "Female", plan: "Monthly", paymentMode: "UPI",
  amountPaid: "1000", amountPending: "0", joinDate: "2025-01-01", expiryDate: "2025-01-31", assignedTrainerId: "None",
};

test("valid member passes and is cleaned (+91 stripped, numbers parsed)", () => {
  const r = validateMemberInput({ ...good, name: "  Asha Rao ", phone: "+919876543210" }, { isNew: true });
  assert.equal(r.error, undefined);
  assert.equal(r.value.name, "Asha Rao");
  assert.equal(r.value.phone, "9876543210");
  assert.equal(r.value.age, 25);
  assert.equal(r.value.amountPaid, 1000);
});

const BAD = [
  [{ name: "" }, /Name is required/],
  [{ name: "R2D2" }, /only letters/],
  [{ name: "1Asha" }, /only letters/],
  [{ name: "<script>" }, /only letters/],
  [{ phone: "12345" }, /10 digits/],
  [{ phone: "98765432101" }, /10 digits/],
  [{ phone: "98765abcde" }, /10 digits/],
  [{ age: "-1" }, /Age/],
  [{ age: "101" }, /Age/],
  [{ age: "abc" }, /Age/],
  [{ age: "20.5" }, /Age/],
  [{ amountPaid: "-5" }, /Amount paid/],
  [{ amountPaid: "NaN" }, /Amount paid/],
  [{ amountPaid: "Infinity" }, /Amount paid/],
  [{ amountPending: "-1" }, /Amount pending/],
  [{ joinDate: "01/01/2025" }, /Joining date/],
  [{ expiryDate: "" }, /Expiry date is required/],
  [{ plan: "" }, /Plan is required/],
  [{ assignedTrainerId: "1; DROP TABLE members" }, /trainer/],
  [{ photo: "javascript:alert(1)" }, /Photo/],
];
for (const [override, pattern] of BAD) {
  test(`member rejected: ${JSON.stringify(override).slice(0, 50)}`, () => {
    const r = validateMemberInput({ ...good, ...override }, { isNew: true });
    assert.match(r.error, pattern);
  });
}

test("age is optional; update does not require dates or plan but validates status", () => {
  assert.equal(validateMemberInput({ ...good, age: "" }, { isNew: true }).value.age, null);
  const update = validateMemberInput({ ...good, plan: "", joinDate: null, expiryDate: undefined, status: "Frozen" }, { isNew: false });
  assert.equal(update.error, undefined);
  assert.match(validateMemberInput({ ...good, status: "Deleted" }, { isNew: false }).error, /status/);
});

test("member validation accepts formatted Indian phones and restricts recorded ages to 5 through 100", () => {
  for (const age of [5, 100]) {
    const result = validateMemberInput({ ...good, phone: "+91 98765-43210", age }, { isNew: true });
    assert.equal(result.error, undefined);
    assert.equal(result.value.phone, "9876543210");
    assert.equal(result.value.age, age);
  }
  for (const age of [0, 4, 101]) assert.match(validateMemberInput({ ...good, age }, { isNew: true }).error, /age/i);
});

test("profile validation strips money fields even when the caller supplies them", () => {
  const update = validateMemberInput({ ...good, amountPaid: -100, amountPending: "bogus" }, { isNew: false });
  assert.equal(update.error, undefined);
  assert.equal(Object.hasOwn(update.value, "amountPaid"), false);
  assert.equal(Object.hasOwn(update.value, "amountPending"), false);
});

test("renewal validation", () => {
  const ok = validateRenewalInput({ plan: "Monthly", amountPaid: "500", amountPending: "", expiryDate: "2025-03-01", startDate: "2025-02-01" });
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.amountPending, 0);
  assert.match(validateRenewalInput({ plan: "Monthly", amountPaid: "-1", expiryDate: "2025-03-01" }).error, /Amount paid/);
  assert.match(validateRenewalInput({ plan: "Monthly", amountPaid: "1", expiryDate: "tomorrow" }).error, /Expiry/);
});

test("trainer validation", () => {
  assert.equal(validateTrainerInput({ name: "Ravi K.", phone: "9000000000", specialization: "Bodybuilding" }).error, undefined);
  assert.match(validateTrainerInput({ name: "Ravi", phone: "90", specialization: "Bodybuilding" }).error, /10 digits/);
  assert.match(validateTrainerInput({ name: "Ravi", phone: "9000000000", specialization: "Yoga" }).error, /specialization/);
});

// ─── phone rules ─────────────────────────────────────────────

function addTrainer(db, name, phone) {
  return db.prepare(`INSERT INTO trainers (name, specialization, phone) VALUES (?, 'Bodybuilding', ?)`).run(name, phone).lastInsertRowid;
}

test("findPhoneOwner crosses members and trainers and honours the exclusions", () => {
  const { db, cleanup } = makeTempDb();
  const m = insertMember(db, { name: "Mem", phone: "9000000001" });
  const t = addTrainer(db, "Trn", "9000000002");
  assert.deepEqual(phoneRules.findPhoneOwner(db, "9000000001"), { kind: "member", name: "Mem" });
  assert.deepEqual(phoneRules.findPhoneOwner(db, "9000000002"), { kind: "trainer", name: "Trn" });
  assert.equal(phoneRules.findPhoneOwner(db, "9000000001", { excludeMemberId: m.id }), null);
  assert.equal(phoneRules.findPhoneOwner(db, "9000000002", { excludeTrainerId: t }), null);
  assert.equal(phoneRules.findPhoneOwner(db, "9999999999"), null);
  cleanup();
});

test("unique indexes are created when there are no duplicates, and then enforce uniqueness", () => {
  const { db, cleanup } = makeTempDb();
  insertMember(db, { phone: "9000000001" });
  assert.equal(phoneRules.phoneIndexesPending(db), true);
  assert.deepEqual(phoneRules.ensurePhoneIndexes(db), []);
  assert.equal(phoneRules.phoneIndexesPending(db), false);
  assert.throws(() => insertMember(db, { phone: "9000000001" }), /UNIQUE/);
  cleanup();
});

test("with existing duplicates no index is created, duplicates are reported, startup is not blocked", () => {
  const { db, cleanup } = makeTempDb();
  insertMember(db, { name: "One", phone: "9000000001" });
  insertMember(db, { name: "Two", phone: "9000000001" });
  addTrainer(db, "T1", "9000000009");
  addTrainer(db, "T2", "9000000009");

  assert.equal(phoneRules.phoneIndexesPending(db), false, "no snapshot loop when duplicates block the index");
  const dups = phoneRules.ensurePhoneIndexes(db);
  assert.deepEqual(dups.map((d) => [d.kind, d.phone, d.count]), [["member", "9000000001", 2], ["trainer", "9000000009", 2]]);
  assert.equal(phoneRules.findDuplicates(db).length, 2);
  assert.doesNotThrow(() => insertMember(db, { phone: "9000000001" }), "data is untouched and still insertable");
  cleanup();
});

// ─── member queries ──────────────────────────────────────────

test("list query never returns photo or faceDescriptor, but reports hasPhoto / hasFaceDescriptor", () => {
  const { db, cleanup } = makeTempDb();
  const a = insertMember(db, { name: "WithPhoto", phone: "9000000001" });
  insertMember(db, { name: "NoPhoto", phone: "9000000002" });
  db.prepare(`UPDATE members SET photo = ?, faceDescriptor = ? WHERE id = ?`).run("data:image/jpeg;base64,AAAA", JSON.stringify(new Array(128).fill(0.1)), a.id);

  const rows = listMembers(db);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal("photo" in row, false);
    assert.equal("faceDescriptor" in row, false);
  }
  const withPhoto = rows.find((r) => r.name === "WithPhoto");
  assert.equal(withPhoto.hasPhoto, true);
  assert.equal(withPhoto.hasFaceDescriptor, true);
  const without = rows.find((r) => r.name === "NoPhoto");
  assert.deepEqual([without.hasPhoto, without.hasFaceDescriptor], [false, false]);
  assert.equal(getMemberPhoto(db, a.id), "data:image/jpeg;base64,AAAA");
  assert.equal(getMemberPhoto(db, without.id), null);
  cleanup();
});

test("face data: descriptors from the dedicated query, photos only for members missing one", () => {
  const { db, cleanup } = makeTempDb();
  runMigrations(db);
  const withDesc = insertMember(db, { phone: "9000000001" });
  const noDesc = insertMember(db, { phone: "9000000002" });
  const corrupt = insertMember(db, { phone: "9000000003" });
  const noPhoto = insertMember(db, { phone: "9000000004" });
  const set = db.prepare(`UPDATE members SET photo = 'data:image/jpeg;base64,AAAA', faceDescriptor = ?,
    consentAt = '2025-01-01T00:00:00.000Z', consentVersion = 'fixture' WHERE id = ?`);
  set.run(JSON.stringify(new Array(128).fill(0.2)), withDesc.id);
  set.run(null, noDesc.id);
  set.run("{not json", corrupt.id);

  const data = getFaceData(db);
  assert.deepEqual(data.descriptors.map((d) => d.id), [withDesc.id]);
  assert.deepEqual(data.needPhoto.sort(), [noDesc.id, corrupt.id].sort());
  assert.equal(data.needPhoto.includes(noPhoto.id), false);

  const forced = getFaceData(db, { force: true });
  assert.deepEqual(forced.descriptors, []);
  assert.deepEqual(forced.needPhoto.sort(), [withDesc.id, noDesc.id, corrupt.id].sort());
  cleanup();
});

test("a legacy photo is never offered for descriptor generation without recorded consent", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db);
  db.prepare("UPDATE members SET photo = ? WHERE id = ?").run("data:image/jpeg;base64,AAAA", member.id);
  assert.deepEqual(getFaceData(db), { descriptors: [], needPhoto: [] });
  assert.deepEqual(getFaceData(db, { force: true }), { descriptors: [], needPhoto: [] });
});

test("escapeHtml neutralises markup and quotes", () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert('x')">&`), "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(escapeHtml(0), "0");
  assert.equal(escapeHtml("Ravi & Sons"), "Ravi &amp; Sons");
});
