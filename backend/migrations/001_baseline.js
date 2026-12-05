/**
 * 001_baseline — the schema that existed before versioned migrations.
 *
 * This is a SNAPSHOT of the tables/columns/indexes that backend/schema.js,
 * ledger.js, messageLog.js and license.js used to create ad-hoc at startup.
 * It is idempotent on purpose: an installed gym already has these objects and
 * only needs `PRAGMA user_version` set, while a fresh install gets them here.
 *
 * RULE (D-02): after A0, schema changes go ONLY into new NNN_*.js migrations.
 * Do not extend this file or the old ensure*Schema helpers.
 */

function hasTable(db, name) {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name);
}

function hasColumn(db, table, column) {
  if (!hasTable(db, table)) return false;
  return db.pragma(`table_info(${table})`).some((c) => c.name === column);
}

function addColumnIfMissing(db, table, column, definition) {
  if (hasColumn(db, table, column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function up(db) {
  // ── members ────────────────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
      age INTEGER, sex TEXT, plan TEXT, paymentMode TEXT, amountPaid REAL,
      amountPending REAL, joinDate TEXT, expiryDate TEXT, status TEXT DEFAULT 'Active',
      assignedTrainerId TEXT DEFAULT 'None', photo TEXT DEFAULT NULL
    )
  `);
  addColumnIfMissing(db, "members", "assignedTrainerId", "TEXT DEFAULT 'None'");
  addColumnIfMissing(db, "members", "photo", "TEXT DEFAULT NULL");
  addColumnIfMissing(db, "members", "joinTime", "TEXT DEFAULT NULL");
  addColumnIfMissing(db, "members", "notes", "TEXT DEFAULT NULL");
  addColumnIfMissing(db, "members", "faceDescriptor", "TEXT DEFAULT NULL");
  // 1 = automatic expiry reminders on (manual registration). Imported or
  // bulk-created members are inserted with 0 until the owner enables them.
  addColumnIfMissing(db, "members", "remindersEnabled", "INTEGER DEFAULT 1");

  // ── settings / trainers / auth_session ─────────────────────────────────
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  db.exec(
    `CREATE TABLE IF NOT EXISTS trainers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, specialization TEXT, phone TEXT, assignedClients INTEGER DEFAULT 0)`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS auth_session (id TEXT PRIMARY KEY, user_email TEXT, gym_registered INTEGER DEFAULT 0, subscription_status TEXT DEFAULT 'NONE')`,
  );

  // ── attendance ─────────────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      memberName TEXT NOT NULL,
      phone TEXT NOT NULL,
      checkInTime TEXT NOT NULL,
      date TEXT NOT NULL
    )
  `);

  // ── reminder_log ───────────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS reminder_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      reminderType TEXT NOT NULL,
      expiryDate TEXT NOT NULL,
      sentAt TEXT NOT NULL,
      UNIQUE(memberId, reminderType, expiryDate)
    )
  `);

  // ── ledger (payments) ──────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      memberName TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT,
      type TEXT NOT NULL,
      paidOn TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      plan TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_payments_paidOn ON payments(paidOn)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_payments_memberId ON payments(memberId)`);

  // ── outbound message log ───────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER,
      memberName TEXT,
      phone TEXT,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      createdAt TEXT NOT NULL,
      sentAt TEXT,
      body TEXT
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_message_log_status ON message_log(status)`);

  // ── license/trial state (main-process only) ────────────────────────────
  db.exec(`CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT)`);
}

module.exports = { version: 1, name: "baseline", up };
