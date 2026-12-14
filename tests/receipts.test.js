const { test } = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const { makeTempDb, insertMember } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { registerMember, renewMember, collectDues, correctCollected, recordRegistrationPayment, totalRevenue } = require("../backend/ledger.js");

const today = "2026-12-07";
const form = { name: "Fixture", phone: "9000000001", age: null, sex: "", plan: "Monthly", paymentMode: "Cash",
  amountPaid: 100, amountPending: 300, joinDate: today, expiryDate: "2027-01-07", descriptorJson: null };

test("confirmed payments issue sequential receipts across connections, while adjustments issue none", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const { id, receipt } = registerMember(db, form, today, undefined, { details: true });
  assert.equal(receipt, 1);
  const secondDb = new Database(db.name, { fileMustExist: true });
  try {
    const renewal = renewMember(secondDb, { ...form, id, startDate: today, amountPaid: 30 }, today, { details: true });
    assert.equal(renewal.receipt, 2);
  } finally {
    secondDb.close();
  }
  correctCollected(db, { memberId: id, amount: -30, reason: "Fixture correction" }, today, "owner");
  const collected = collectDues(db, { memberId: id, amount: 20, mode: "UPI" }, today, { details: true });
  assert.equal(collected.receipt, 3);
  assert.deepEqual(db.prepare("SELECT r.no, p.amount FROM receipts r JOIN payments p ON p.id = r.paymentId ORDER BY r.no").all(), [
    { no: 1, amount: 100 }, { no: 2, amount: 30 }, { no: 3, amount: 20 },
  ]);
  assert.equal(totalRevenue(db), 120);
});

test("receipt failure rolls back the payment and leaves the next receipt number available", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { amountPending: 300 });
  db.exec("CREATE TRIGGER fixture_receipt_error AFTER INSERT ON receipts BEGIN SELECT RAISE(ABORT, 'fixture receipt error'); END");
  assert.throws(() => collectDues(db, { memberId: member.id, amount: 25 }, today), /fixture receipt error/);
  assert.equal(totalRevenue(db), 0);
  assert.equal(db.prepare("SELECT amountPending FROM members").pluck().get(), 300);
  db.exec("DROP TRIGGER fixture_receipt_error");
  assert.deepEqual(collectDues(db, { memberId: member.id, amount: 25 }, today, { details: true }), { remaining: 275, receipt: 1 });
});

test("upgrading an older ledger leaves its financial history unchanged", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  const { DEFAULT_MIGRATIONS } = require("../backend/migrations/index.js");
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 5) });
  const member = insertMember(db);
  recordRegistrationPayment(db, member, member.id, today);
  let snapshotted = false;
  assert.deepEqual(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 6), snapshot() { snapshotted = true; } }).ran.map(({ version }) => version), [6]);
  assert.equal(snapshotted, true);
  assert.equal(totalRevenue(db), member.amountPaid);
  assert.equal(db.prepare("SELECT COUNT(*) FROM receipts").pluck().get(), 0);
  assert.deepEqual(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 6) }).ran, []);
});

test("receipt PDF markup escapes the gym and ledger text and shows exact paise", () => {
  const { receiptHtml } = require("../backend/receipts.js");
  const html = receiptHtml({ no: 8, paidOn: today, issuedOn: today, memberName: "<member>", plan: "<plan>",
    amount: 123.45, mode: "UPI" }, "<gym>");
  assert.match(html, /Receipt #8/);
  assert.match(html, /₹123\.45/);
  for (const field of ["gym", "member", "plan"]) {
    assert.ok(html.includes(`&lt;${field}&gt;`));
    assert.ok(!html.includes(`<${field}>`));
  }
});

test("simultaneous dues payments from separate SQLite connections receive consecutive numbers", async (t) => {
  const { execFile } = require("node:child_process");
  const { promisify } = require("node:util");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { amountPending: 150 });
  const runner = `
    const Database = require("better-sqlite3-multiple-ciphers");
    const { collectDues } = require("./backend/ledger.js");
    const [file, memberId, today] = process.argv.slice(1);
    const db = new Database(file, { fileMustExist: true });
    const result = collectDues(db, { memberId: Number(memberId), amount: 25, mode: "UPI" }, today, { details: true });
    process.stdout.write(JSON.stringify(result));
    db.close();
  `;
  const launch = promisify(execFile);
  const responses = await Promise.all(Array.from({ length: 4 }, () =>
    launch(process.execPath, ["-e", runner, db.name, String(member.id), today], {
      cwd: require("node:path").resolve(__dirname, ".."),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    })));
  assert.deepEqual(responses.map(({ stdout }) => JSON.parse(stdout).receipt).sort((a, b) => a - b), [1, 2, 3, 4]);
  assert.equal(totalRevenue(db), 100);
  assert.equal(db.prepare("SELECT amountPending FROM members WHERE id = ?").pluck().get(member.id), 50);
});

test("a failed renewal receipt preserves the previous cycle and outstanding dues", (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { amountPending: 300 });
  const query = db.prepare("SELECT plan, expiryDate, cycleStart, amountPaid, amountPending FROM members WHERE id = ?");
  const before = query.get(member.id);
  db.exec("CREATE TRIGGER fixture_receipt_error AFTER INSERT ON receipts BEGIN SELECT RAISE(ABORT, 'fixture receipt error'); END");
  const renewal = { ...form, id: member.id, startDate: today, plan: "Annual", amountPaid: 120 };
  assert.throws(() => renewMember(db, renewal, today), /fixture receipt error/);
  assert.deepEqual(query.get(member.id), before);
  assert.equal(totalRevenue(db), 0);
  db.exec("DROP TRIGGER fixture_receipt_error");
  assert.equal(renewMember(db, renewal, today, { details: true }).receipt, 1);
  assert.equal(query.get(member.id).amountPending, 600);
});
