/**
 * Base schema. Additive only: CREATE TABLE IF NOT EXISTS plus ADD COLUMN.
 * Never drop or rename a column, never delete user data.
 */
function ensureBaseSchema(db) {
  // STRICT SYNCHRONOUS SCHEMA COMPLIANCE
  // Members Table Creation
  db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
      age INTEGER, sex TEXT, plan TEXT, paymentMode TEXT, amountPaid REAL,
      amountPending REAL, joinDate TEXT, expiryDate TEXT, status TEXT DEFAULT 'Active',
      assignedTrainerId TEXT DEFAULT 'None', photo TEXT DEFAULT NULL
    )
  `);

  // Safe Column Injections for backward compatibility without breaking
  // execution — ALTER TABLE ADD COLUMN throws if the column already exists,
  // so each is wrapped individually and the error is swallowed.
  const addColumnIfMissing = (sql) => {
    try {
      db.exec(sql);
    } catch {
      /* column already exists — expected on every run after the first */
    }
  };
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN assignedTrainerId TEXT DEFAULT 'None'`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN photo TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN joinTime TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN notes TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN faceDescriptor TEXT DEFAULT NULL`);
  // 1 = automatic expiry reminders on (manual registration). Bulk-created or
  // imported members must be inserted with 0 until the owner enables them.
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN remindersEnabled INTEGER DEFAULT 1`);

  // Meta & Settings Tables
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  db.exec(
    `CREATE TABLE IF NOT EXISTS trainers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, specialization TEXT, phone TEXT, assignedClients INTEGER DEFAULT 0)`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS auth_session (id TEXT PRIMARY KEY, user_email TEXT, gym_registered INTEGER DEFAULT 0, subscription_status TEXT DEFAULT 'NONE')`,
  );

  // Attendance Table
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

  // Auto Expiry-Reminder Log — tracks which reminder "stage" has already
  // been sent for a member's CURRENT expiryDate, so the periodic scheduler
  // (see checkExpiryReminders) never sends the same stage twice. Keying on
  // (memberId, reminderType, expiryDate) means a renewal — which changes
  // expiryDate — naturally makes the member eligible for the whole
  // before/on/after sequence again for their new cycle.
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
}

// Everything ensure*Schema creates. Keep in sync when adding tables/columns:
// pendingSchemaChange() uses it to decide whether a snapshot is needed first.
const REQUIRED_TABLES = [
  "members", "settings", "trainers", "auth_session", "attendance", "reminder_log", "payments", "message_log", "app_state",
];
const REQUIRED_COLUMNS = {
  members: ["assignedTrainerId", "photo", "joinTime", "notes", "faceDescriptor", "remindersEnabled"],
};

function hasTable(db, name) {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(name);
}

/**
 * True when an EXISTING database (has user data) is missing a table or column
 * this version needs, or a one-time data migration has not run. The caller
 * snapshots the database before applying any of it.
 */
function pendingSchemaChange(db, extraCheck = () => false) {
  if (!hasTable(db, "members")) return false; // fresh database: nothing to protect
  if (REQUIRED_TABLES.some((t) => !hasTable(db, t))) return true;
  for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
    const have = new Set(db.pragma(`table_info(${table})`).map((c) => c.name));
    if (cols.some((c) => !have.has(c))) return true;
  }
  return extraCheck(db);
}

module.exports = { ensureBaseSchema, pendingSchemaChange, hasTable, REQUIRED_TABLES, REQUIRED_COLUMNS };
