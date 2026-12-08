/**
 * Create and measure a synthetic, throwaway encrypted database.
 * Run with Electron-as-Node for the app's SQLite native ABI.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const Database = require("better-sqlite3-multiple-ciphers");
const { runMigrations } = require("../backend/migrations/index.js");
const { ensurePhoneIndexes } = require("../backend/phoneRules.js");
const { listMembers } = require("../backend/membersQuery.js");
const { readAttendancePage } = require("../backend/attendanceReport.js");
const { readDailyClosing } = require("../backend/duesReport.js");
const { createBackupFile, inspectBackup } = require("../backend/backup.js");
const { addDays } = require("../shared/dates.js");

const MEMBERS = 2_000;
const ATTENDANCE_PER_MEMBER = 100;
const PAYMENTS_PER_MEMBER = 50;
const TODAY = "2026-12-08";

function seed(db) {
  const member = db.prepare(`INSERT INTO members
    (id, name, phone, plan, paymentMode, joinDate, expiryDate, amountPaid, amountPending, remindersEnabled)
    VALUES (?, ?, ?, 'Monthly', 'Cash', ?, ?, ?, ?, 0)`);
  const attendance = db.prepare(`INSERT INTO attendance (memberId, memberName, phone, checkInTime, date)
    VALUES (?, ?, ?, ?, ?)`);
  const payment = db.prepare(`INSERT INTO payments (memberId, memberName, amount, mode, type, paidOn, createdAt, plan)
    VALUES (?, ?, 400, 'Cash', 'renewal', ?, ?, 'Monthly')`);
  const days = Array.from({ length: 430 }, (_, index) => addDays(TODAY, index - 400));
  db.transaction(() => {
    for (let id = 1; id <= MEMBERS; id += 1) {
      const name = `Fixture Member ${id}`;
      const phone = String(9000000000 + id);
      member.run(id, name, phone, days[0], days[370 + (id % 60)], PAYMENTS_PER_MEMBER * 400, id % 3 === 0 ? 250 : 0);
      for (let visit = 0; visit < ATTENDANCE_PER_MEMBER; visit += 1) {
        const date = days[301 + visit - id % 7];
        attendance.run(id, name, phone, `${date}T08:00:00.000Z`, date);
      }
      for (let charge = 0; charge < PAYMENTS_PER_MEMBER; charge += 1) {
        const date = days[51 + charge * 7 - id % 13];
        payment.run(id, name, date, `${date}T08:00:00.000Z`);
      }
    }
  })();
}

function measure(label, operation, repetitions = 12) {
  const times = Array.from({ length: repetitions }, () => {
    const start = performance.now();
    operation();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)].toFixed(2);
  const p95 = times[Math.ceil(times.length * 0.95) - 1].toFixed(2);
  console.log(`${label}: median ${median} ms, p95 ${p95} ms (n=${times.length})`);
}

function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-perf-"));
  const sample = path.join(dir, "fixture.sqlite");
  const key = randomBytes(32);
  let db;
  try {
    db = new Database(sample);
    db.key(key);
    db.pragma("journal_mode = WAL");
    runMigrations(db);
    ensurePhoneIndexes(db);
    measure("Create synthetic rows", () => seed(db), 1);
    const counts = Object.fromEntries(["members", "attendance", "payments"].map((table) =>
      [table, db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get()]));
    assert.deepEqual(counts, { members: MEMBERS, attendance: MEMBERS * ATTENDANCE_PER_MEMBER, payments: MEMBERS * PAYMENTS_PER_MEMBER });
    console.log(JSON.stringify(counts));
    console.log(`Host: ${os.platform()} ${os.arch()} · ${os.cpus()[0].model} · Node ${process.versions.node}`);

    const queries = [
      ["Attendance day", "SELECT * FROM attendance WHERE date = ? ORDER BY id DESC", [TODAY]],
      ["Attendance per member", "SELECT * FROM attendance WHERE memberId = ? AND date BETWEEN ? AND ? ORDER BY date", [1, addDays(TODAY, -31), TODAY]],
      ["Payment per member", "SELECT * FROM payments WHERE memberId = ?", [1]],
      ["Expiry range", "SELECT id FROM members WHERE expiryDate BETWEEN ? AND ?", [TODAY, addDays(TODAY, 7)]],
    ];
    measure("Member list metadata", () => listMembers(db));
    measure("Daily closing", () => readDailyClosing(db, addDays(TODAY, -8)));
    for (const [label, sql, params] of queries) {
      const statement = db.prepare(sql);
      measure(label, () => statement.all(...params));
      console.log(db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map(({ detail }) => detail).join(" | "));
    }

    const range = { startDate: addDays(TODAY, -120), endDate: TODAY };
    const report = readAttendancePage(db, range);
    assert.equal(report.summary.total, counts.attendance);
    assert.equal(report.data.length, 50);
    measure("Full attendance range summary and first page", () => readAttendancePage(db, range), 5);
    measure("Attendance range detail page", () => readAttendancePage(db, { ...range, page: 2, includeSummary: false }), 5);

    const archive = path.join(dir, "fixture.senovabackup");
    const passphrase = "synthetic example backup words";
    measure("Create and verify archive v2", () => createBackupFile(db, archive, passphrase, dir, key), 1);
    assert.equal(inspectBackup(archive, passphrase).paymentCount, counts.payments);
  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

run();
