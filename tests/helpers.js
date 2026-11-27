const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3-multiple-ciphers");
const { ensureBaseSchema } = require("../backend/schema.js");

/** Temp database (never the real %APPDATA% gym.db). Call cleanup() when done. */
function makeTempDb({ key } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-test-"));
  const db = new Database(path.join(dir, "gym.db"));
  if (key) db.key(key);
  db.pragma("journal_mode = WAL");
  ensureBaseSchema(db);
  return {
    db,
    dir,
    cleanup() {
      try { db.close(); } catch { /* already closed */ }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function insertMember(db, overrides = {}) {
  const m = {
    name: "Test Member", phone: "9876543210", plan: "Monthly", paymentMode: "Cash",
    amountPaid: 1000, amountPending: 0, joinDate: "2025-01-01", expiryDate: "2025-01-31",
    ...overrides,
  };
  const info = db
    .prepare(
      `INSERT INTO members (name, phone, plan, paymentMode, amountPaid, amountPending, joinDate, expiryDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(m.name, m.phone, m.plan, m.paymentMode, m.amountPaid, m.amountPending, m.joinDate, m.expiryDate);
  return { ...m, id: info.lastInsertRowid };
}

module.exports = { makeTempDb, insertMember };
