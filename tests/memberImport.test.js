const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ExcelJS = require("exceljs");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { snapshotDatabase } = require("../backend/snapshot.js");
const { readSpreadsheet, previewImport, commitImport } = require("../backend/memberImport.js");

const columns = { name: 0, phone: 1, plan: 2, joinDate: 3, amountPaid: 4 };
const plans = [{ name: "Monthly", days: 30 }];

function fixture(t) {
  const { db, cleanup, dir } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  return { db, dir };
}

test("CSV preview reports existing/sheet duplicates, bad dates and unknown plans while keeping the source untouched", async (t) => {
  const { db, dir } = fixture(t);
  insertMember(db, { phone: "9000000001" });
  const file = path.join(dir, "fixture.csv");
  fs.writeFileSync(file, "Name,Phone,Plan,Joined,Paid\nExisting,9000000001,Monthly,2025-01-01,\nGood,+91 90000 00002,Monthly,2025-01-01,50\nRepeated,919000000002,Monthly,2025-01-01,\nBroken,Bad,Unknown,2025-02-30,\n");
  const data = await readSpreadsheet(file);
  assert.deepEqual(data.headers, ["Name", "Phone", "Plan", "Joined", "Paid"]);
  const preview = previewImport(db, data.rows, columns, plans);
  assert.deepEqual(preview.valid.map(({ phone }) => phone), ["9000000002"]);
  assert.equal(preview.errors.length, 3);
  assert.match(preview.errors[0].message, /already exists/i);
  assert.match(preview.errors[1].message, /duplicate/i);
  assert.match(preview.errors[2].message, /phone.*plan.*date/i);
  assert.equal(db.prepare("SELECT COUNT(*) FROM members").pluck().get(), 1);
});

test("import takes a snapshot, posts eligible rows once, and rolls back on a stale duplicate", (t) => {
  const { db, dir } = fixture(t);
  const preview = previewImport(db, [
    { number: 2, cells: ["Alpha", "9000000011", "Monthly", "2025-01-01", "100"] },
    { number: 3, cells: ["Beta", "9000000012", "Monthly", "2025-01-01", "0"] },
  ], columns, plans);
  insertMember(db, { phone: "9000000012" });
  const snap = path.join(dir, "before-import.db");
  assert.throws(() => commitImport(db, preview.valid, { snapshot: () => snapshotDatabase(db, snap), today: "2025-01-11" }), /changed|already/i);
  assert.equal(fs.existsSync(snap), true);
  assert.equal(db.prepare("SELECT COUNT(*) FROM members").pluck().get(), 1);
  assert.equal(db.prepare("SELECT COUNT(*) FROM payments").pluck().get(), 0);
  assert.equal(commitImport(db, [preview.valid[0]], { snapshot: () => true, today: "2025-01-11" }), 1);
  assert.equal(db.prepare("SELECT remindersEnabled FROM members WHERE phone = '9000000011'").pluck().get(), 0);
  assert.equal(db.prepare("SELECT SUM(amount) FROM payments").pluck().get(), 100);
});

test("1,000 XLSX rows preview, snapshot, and commit within ten seconds", async (t) => {
  const { db, dir } = fixture(t);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Members");
  sheet.addRow(["Name", "Phone", "Plan", "Joined", "Paid"]);
  for (let i = 0; i < 1000; i += 1) sheet.addRow(["Fixture", String(9000100000 + i), "Monthly", new Date(Date.UTC(2025, 0, 1)), 25]);
  const file = path.join(dir, "fixture.xlsx");
  await workbook.xlsx.writeFile(file);
  const start = performance.now();
  const { rows } = await readSpreadsheet(file);
  const preview = previewImport(db, rows, columns, plans);
  assert.deepEqual(preview.errors, []);
  assert.equal(commitImport(db, preview.valid, { snapshot: () => snapshotDatabase(db, path.join(dir, "before-import.db")), today: "2025-01-11" }), 1000);
  const elapsed = performance.now() - start;
  t.diagnostic(`1,000 XLSX rows scanned, previewed, snapshotted and committed in ${Math.round(elapsed)} ms`);
  assert.ok(elapsed < 10_000);
  assert.equal(db.prepare("SELECT COUNT(*) FROM members WHERE remindersEnabled = 0").pluck().get(), 1000);
});

test("a failed pre-import snapshot leaves member records and the ledger untouched", (t) => {
  const { db } = fixture(t);
  const preview = previewImport(db, [{ number: 2, cells: ["Fixture", "9000000011", "Monthly", "2025-01-01", "100"] }], columns, plans);
  assert.equal(preview.valid.length, 1);
  assert.throws(() => commitImport(db, preview.valid, {
    today: "2025-01-01", snapshot() { throw new Error("Fixture disk unavailable"); },
  }), /fixture disk unavailable/i);
  for (const table of ["members", "payments", "receipts"]) {
    assert.equal(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), 0);
  }
});
