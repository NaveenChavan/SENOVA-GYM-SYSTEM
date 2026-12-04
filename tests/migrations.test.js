const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3-multiple-ciphers");

const { applyAllSchemas } = require("../backend/initSchema.js");
const {
  runMigrations,
  pendingMigrations,
  currentVersion,
  LATEST_SCHEMA_VERSION,
  baselineMigration,
} = require("../backend/migrations/index.js");

/** Empty temp DB, no schema. */
function newDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-migrations-"));
  const db = new Database(path.join(dir, "gym.db"));
  db.pragma("journal_mode = WAL");
  return {
    db,
    cleanup() {
      try { db.close(); } catch { /* already closed */ }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function tableNames(db) {
  return db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all()
    .map((r) => r.name);
}

/** Tables + indexes with their SQL, whitespace-normalised, for parity checks. */
function schemaFingerprint(db) {
  const rows = db
    .prepare(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type, name`)
    .all();
  return rows.map((r) => `${r.type} ${r.name}: ${r.sql.replace(/\s+/g, " ").trim()}`);
}

/**
 * Verbatim schema of the pre-A0 app at commit fd13560 (Sprint 7). It has no
 * `payments`, `message_log`, `app_state`, and no `remindersEnabled` column —
 * exactly the kind of installed database 001_baseline must upgrade in place.
 * The DDL lives in fd13560:main.js; fd13560:db.js is only the cipher wrapper.
 */
function createFd13560Schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
      age INTEGER, sex TEXT, plan TEXT, paymentMode TEXT, amountPaid REAL,
      amountPending REAL, joinDate TEXT, expiryDate TEXT, status TEXT DEFAULT 'Active',
      assignedTrainerId TEXT DEFAULT 'None', photo TEXT DEFAULT NULL
    )
  `);
  db.exec(`ALTER TABLE members ADD COLUMN joinTime TEXT DEFAULT NULL`);
  db.exec(`ALTER TABLE members ADD COLUMN notes TEXT DEFAULT NULL`);
  db.exec(`ALTER TABLE members ADD COLUMN faceDescriptor TEXT DEFAULT NULL`);
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  db.exec(
    `CREATE TABLE IF NOT EXISTS trainers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, specialization TEXT, phone TEXT, assignedClients INTEGER DEFAULT 0)`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS auth_session (id TEXT PRIMARY KEY, user_email TEXT, gym_registered INTEGER DEFAULT 0, subscription_status TEXT DEFAULT 'NONE')`,
  );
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

test("fresh database: baseline runs in one step and sets user_version", () => {
  const { db, cleanup } = newDb();
  try {
    assert.equal(currentVersion(db), 0);
    const snapshots = [];
    const result = runMigrations(db, { snapshot: () => snapshots.push(1) });

    assert.deepEqual(result.ran, [{ version: 1, name: "baseline" }]);
    assert.equal(result.version, 1);
    assert.equal(currentVersion(db), 1);
    // The runner always asks for one snapshot when it has work; main.js only
    // supplies one for an EXISTING database (a fresh file has nothing to lose).
    assert.equal(snapshots.length, 1);

    const tables = tableNames(db);
    for (const name of ["members", "settings", "trainers", "auth_session", "attendance", "reminder_log", "payments", "message_log", "app_state"]) {
      assert.ok(tables.includes(name), `missing table ${name}`);
    }
    const indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL`).all().map((r) => r.name);
    for (const name of ["idx_payments_paidOn", "idx_payments_memberId", "idx_message_log_status"]) {
      assert.ok(indexes.includes(name), `missing index ${name}`);
    }
  } finally {
    cleanup();
  }
});

test("running migrations twice is a no-op", () => {
  const { db, cleanup } = newDb();
  try {
    runMigrations(db);
    const again = runMigrations(db);
    assert.deepEqual(again.ran, []);
    assert.equal(again.version, LATEST_SCHEMA_VERSION);
  } finally {
    cleanup();
  }
});

test("legacy database built by ensureAllSchemas keeps its rows and is stamped to v1 after one snapshot", () => {
  const { db, cleanup } = newDb();
  try {
    applyAllSchemas(db);
    db.prepare(
      `INSERT INTO members (name, phone, plan, amountPaid, amountPending, joinDate, expiryDate) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run("Old Member", "9876543210", "Monthly", 1000, 0, "2025-01-01", "2025-01-31");
    db.prepare(`INSERT INTO payments (memberId, memberName, amount, type, paidOn, createdAt) VALUES (1, 'Old Member', 1000, 'registration', '2025-01-01', '2025-01-01T00:00:00.000Z')`).run();
    assert.equal(currentVersion(db), 0);

    const snapshots = [];
    const result = runMigrations(db, { snapshot: () => snapshots.push(1) });

    assert.equal(snapshots.length, 1, "existing DB must be snapshotted once");
    assert.deepEqual(result.ran, [{ version: 1, name: "baseline" }]);
    assert.equal(currentVersion(db), 1);
    assert.equal(db.prepare(`SELECT name FROM members`).get().name, "Old Member");
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM payments`).get().c, 1);

    // A later start must not snapshot or migrate again.
    const again = runMigrations(db, { snapshot: () => snapshots.push(1) });
    assert.deepEqual(again.ran, []);
    assert.equal(snapshots.length, 1);
  } finally {
    cleanup();
  }
});

test("schema parity: migration-built and legacy-built databases have identical tables and indexes", () => {
  const migrated = newDb();
  const legacy = newDb();
  try {
    runMigrations(migrated.db);
    applyAllSchemas(legacy.db);

    assert.deepEqual(tableNames(migrated.db), tableNames(legacy.db));
    assert.deepEqual(schemaFingerprint(migrated.db), schemaFingerprint(legacy.db));
  } finally {
    migrated.cleanup();
    legacy.cleanup();
  }
});

test("fd13560-era database (missing tables AND columns) migrates to the fresh schema with rows intact", () => {
  const old = newDb();
  const fresh = newDb();
  try {
    createFd13560Schema(old.db);
    old.db.prepare(
      `INSERT INTO members (name, phone, plan, paymentMode, amountPaid, amountPending, joinDate, joinTime, expiryDate, notes, faceDescriptor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("Legacy Member", "9876543210", "Monthly", "Cash", 1200, 300, "2025-01-01", "09:30", "2025-01-31", "old note", "[0.1,0.2]");
    old.db.prepare(`INSERT INTO trainers (name, specialization, phone) VALUES (?, ?, ?)`).run("Old Trainer", "Strength", "9123456789");
    old.db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`).run("gymName", JSON.stringify("Old Gym"));
    old.db.prepare(
      `INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, ?, ?)`,
    ).run(1, "Legacy Member", "9876543210", "2025-01-05T04:30:00.000Z", "2025-01-05");
    old.db.prepare(
      `INSERT INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, ?, ?, ?)`,
    ).run(1, "before", "2025-01-31", "2025-01-25T04:30:00.000Z");

    // The old database is missing these entirely.
    assert.equal(old.db.prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name='payments'`).get().c, 0);
    assert.ok(!old.db.pragma(`table_info(members)`).some((c) => c.name === "remindersEnabled"));

    const snapshots = [];
    const result = runMigrations(old.db, { snapshot: () => snapshots.push(1) });
    runMigrations(fresh.db);

    assert.equal(snapshots.length, 1, "existing DB must be snapshotted exactly once");
    assert.deepEqual(result.ran, [{ version: 1, name: "baseline" }]);
    assert.equal(currentVersion(old.db), 1);

    // Rows are untouched.
    const member = old.db.prepare(`SELECT * FROM members WHERE id = 1`).get();
    assert.equal(member.name, "Legacy Member");
    assert.equal(member.phone, "9876543210");
    assert.equal(member.amountPending, 300);
    assert.equal(member.notes, "old note");
    assert.equal(member.faceDescriptor, "[0.1,0.2]");
    assert.equal(member.remindersEnabled, 1, "new column must be added with its default");
    assert.equal(old.db.prepare(`SELECT name FROM trainers`).get().name, "Old Trainer");
    assert.equal(JSON.parse(old.db.prepare(`SELECT value FROM settings WHERE key='gymName'`).get().value), "Old Gym");
    assert.equal(old.db.prepare(`SELECT COUNT(*) AS c FROM attendance`).get().c, 1);
    assert.equal(old.db.prepare(`SELECT COUNT(*) AS c FROM reminder_log`).get().c, 1);

    // Missing tables were created, empty.
    for (const name of ["payments", "message_log", "app_state"]) {
      assert.equal(old.db.prepare(`SELECT COUNT(*) AS c FROM ${name}`).get().c, 0, `${name} should be created empty`);
    }

    // Exact same final schema as a database created fresh by 001_baseline.
    assert.deepEqual(tableNames(old.db), tableNames(fresh.db));
    assert.deepEqual(schemaFingerprint(old.db), schemaFingerprint(fresh.db));
  } finally {
    old.cleanup();
    fresh.cleanup();
  }
});

test("a failing migration rolls back both its DDL and user_version", () => {
  const { db, cleanup } = newDb();
  try {
    const bad = [{
      version: 1,
      name: "bad",
      up(database) {
        database.exec(`CREATE TABLE should_not_survive (id INTEGER)`);
        throw new Error("boom");
      },
    }];
    assert.throws(() => runMigrations(db, { migrations: bad }), /boom/);
    assert.equal(currentVersion(db), 0);
    assert.ok(!tableNames(db).includes("should_not_survive"));
  } finally {
    cleanup();
  }
});

test("a failing snapshot aborts before any migration runs", () => {
  const { db, cleanup } = newDb();
  try {
    applyAllSchemas(db);
    let upCalled = false;
    const list = [{
      version: 1,
      name: "never",
      up(database) {
        upCalled = true;
        database.exec(`CREATE TABLE should_not_exist (id INTEGER)`);
      },
    }];
    assert.throws(() => runMigrations(db, { migrations: list, snapshot: () => { throw new Error("snapshot failed"); } }), /snapshot failed/);
    assert.equal(upCalled, false);
    assert.equal(currentVersion(db), 0);
    assert.ok(!tableNames(db).includes("should_not_exist"));
  } finally {
    cleanup();
  }
});

test("migration list is validated: sequential from 1, unique, with an up function", () => {
  const { db, cleanup } = newDb();
  try {
    const up = () => {};
    assert.throws(() => runMigrations(db, { migrations: [{ version: 2, name: "gap", up }] }), /start at 1|sequential/i);
    assert.throws(() => runMigrations(db, { migrations: [{ version: 1, name: "a", up }, { version: 1, name: "b", up }] }), /duplicate|sequential/i);
    assert.throws(() => runMigrations(db, { migrations: [{ version: 1, name: "a", up: null }] }), /up/i);
    assert.equal(currentVersion(db), 0);
  } finally {
    cleanup();
  }
});

test("a database newer than the app refuses to run (no silent downgrade)", () => {
  const { db, cleanup } = newDb();
  try {
    db.pragma("user_version = 9");
    assert.throws(() => runMigrations(db), /newer/i);
    assert.equal(currentVersion(db), 9);
  } finally {
    cleanup();
  }
});

test("baseline is idempotent when applied to a legacy database directly", () => {
  const { db, cleanup } = newDb();
  try {
    applyAllSchemas(db);
    db.exec(`ALTER TABLE members ADD COLUMN extra_col TEXT`);
    baselineMigration.up(db);
    assert.ok(db.pragma(`table_info(members)`).some((c) => c.name === "extra_col"), "must not drop existing columns");
    assert.equal(pendingMigrations(db).length, 1, "still unversioned until the runner stamps it");
  } finally {
    cleanup();
  }
});
