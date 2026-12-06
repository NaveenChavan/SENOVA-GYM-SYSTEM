const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { eraseMember } = require("../backend/memberPrivacy.js");
const { readMemberExport } = require("../backend/memberExport.js");

const today = "2026-12-07";

function setup(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  return db;
}

test("measurements validate actual calendar dates, units, and membership", (t) => {
  const { recordMeasurement } = require("../backend/memberProgress.js");
  const db = setup(t);
  const member = insertMember(db);
  const input = { memberId: member.id, takenOn: today, weightKg: "79.8" };
  for (const patch of [{ weightKg: true }, { weightKg: -1 }, { bodyFatPct: 101 }, { takenOn: "2026-11-31" }, { takenOn: "2026-12-08" }]) {
    assert.throws(() => recordMeasurement(db, { ...input, ...patch }, today));
  }
  assert.throws(() => recordMeasurement(db, { ...input, memberId: 999 }, today), /not found/i);
  assert.equal(db.prepare("SELECT COUNT(*) FROM measurements").pluck().get(), 0);
  recordMeasurement(db, input, today);
  assert.deepEqual(db.prepare("SELECT weightKg, bodyFatPct FROM measurements").get(), { weightKg: 79.8, bodyFatPct: null });
});

test("monthly progress, export and erasure include only the selected member's data", (t) => {
  const { readMemberProgress, recordMeasurement, progressCardHtml } = require("../backend/memberProgress.js");
  const db = setup(t);
  const selected = insertMember(db, { name: "Selected", phone: "9000000010" });
  const other = insertMember(db, { name: "Other", phone: "9000000011" });
  for (const [id, day, notes] of [[selected.id, today, "<fixture>"], [selected.id, "2026-11-30", "Earlier"], [other.id, today, "Other notes"]]) {
    recordMeasurement(db, { memberId: id, takenOn: day, weightKg: 80, notes }, today);
  }
  const card = readMemberProgress(db, selected.id, "2026-12");
  assert.equal(card.measurements.length, 1);
  assert.equal(card.memberName, selected.name);
  assert.doesNotMatch(progressCardHtml(card), /Other notes|Earlier|<fixture>/);
  assert.match(progressCardHtml(card), /&lt;fixture&gt;/);
  assert.equal(readMemberExport(db, selected.id).measurements.length, 2);
  eraseMember(db, selected.id, "owner");
  assert.throws(() => readMemberProgress(db, selected.id, "2026-12"), /not found/i);
  assert.equal(readMemberProgress(db, other.id, "2026-12").measurements.length, 1);
});
