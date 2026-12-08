const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3-multiple-ciphers");
const { migrateMembersToLedger, totalRevenue } = require("../backend/ledger.js");
const { snapshotDatabase } = require("../backend/snapshot.js");

const { applyAllSchemas } = require("../backend/initSchema.js");
const {
  runMigrations,
  DEFAULT_MIGRATIONS,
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
    dir,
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
    const result = runMigrations(db, { migrations: [baselineMigration], snapshot: () => snapshots.push(1) });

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
    const result = runMigrations(db, { migrations: [baselineMigration], snapshot: () => snapshots.push(1) });

    assert.equal(snapshots.length, 1, "existing DB must be snapshotted once");
    assert.deepEqual(result.ran, [{ version: 1, name: "baseline" }]);
    assert.equal(currentVersion(db), 1);
    assert.equal(db.prepare(`SELECT name FROM members`).get().name, "Old Member");
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM payments`).get().c, 1);

    // A later start must not snapshot or migrate again.
    const again = runMigrations(db, { migrations: [baselineMigration], snapshot: () => snapshots.push(1) });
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
    runMigrations(migrated.db, { migrations: [baselineMigration] });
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
    const result = runMigrations(old.db, { migrations: [baselineMigration], snapshot: () => snapshots.push(1) });
    runMigrations(fresh.db, { migrations: [baselineMigration] });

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
    db.pragma(`user_version = ${LATEST_SCHEMA_VERSION + 1}`);
    assert.throws(() => runMigrations(db), /newer/i);
    assert.equal(currentVersion(db), LATEST_SCHEMA_VERSION + 1);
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
    assert.equal(pendingMigrations(db, [baselineMigration]).length, 1, "still unversioned until the runner stamps it");
  } finally {
    cleanup();
  }
});

const migrationTime = new Date(2025, 4, 20, 12);
const migrationDay = "2025-05-20";
const a1Migrations = DEFAULT_MIGRATIONS.filter(({ version }) => version <= 4);

test("A1 fresh schema installs lifecycle columns and an empty append-only audit", (t) => {
  const { db, cleanup } = newDb();
  t.after(cleanup);
  const result = runMigrations(db, { migrations: a1Migrations, now: migrationTime });
  assert.equal(result.version, 4);
  for (const column of ["memberSince", "cycleStart", "frozenOn", "consentAt", "consentVersion"]) {
    assert.ok(db.pragma("table_info(members)").some(({ name }) => name === column));
  }
  assert.equal(db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
  assert.equal(totalRevenue(db), 0);
});

test("A1 upgrades fd13560 members and attendance and the first ledger entry preserves historical revenue", (t) => {
  const { db, dir, cleanup } = newDb();
  t.after(cleanup);
  createFd13560Schema(db);
  db.exec(`INSERT INTO members (name, phone, amountPaid, amountPending, joinDate) VALUES ('Fixture', '9876543210', 1200, 200, '2025-01-12');
    INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (1, 'Fixture', '9876543210', '09:45', '2025-01-12');`);
  const historicalRevenue = db.prepare("SELECT SUM(amountPaid) FROM members").pluck().get();
  const snapshotPath = path.join(dir, "before-a1.db");
  const result = runMigrations(db, { migrations: a1Migrations, now: migrationTime, snapshot: () => snapshotDatabase(db, snapshotPath) });
  assert.equal(result.version, 4);
  const before = new Database(snapshotPath, { readonly: true });
  try {
    assert.equal(currentVersion(before), 0);
    assert.equal(db.prepare("SELECT COUNT(*) FROM attendance").pluck().get(), before.prepare("SELECT COUNT(*) FROM attendance").pluck().get());
    assert.equal(db.prepare("SELECT COUNT(*) FROM members").pluck().get(), before.prepare("SELECT COUNT(*) FROM members").pluck().get());
  } finally {
    before.close();
  }
  assert.equal(migrateMembersToLedger(db, migrationDay).inserted, 1);
  assert.equal(totalRevenue(db), historicalRevenue);
  assert.deepEqual(db.prepare("SELECT memberSince, cycleStart FROM members").get(), { memberSince: "2025-01-12", cycleStart: "2025-01-12" });
  assert.deepEqual(runMigrations(db, { migrations: a1Migrations }).ran, []);
});

test("A1 backfills A0 lifecycle, audits an unknown freeze date once, and protects money and audit history", (t) => {
  const { db, dir, cleanup } = newDb();
  t.after(cleanup);
  runMigrations(db, { migrations: [baselineMigration] });
  db.exec(`INSERT INTO members (name, phone, amountPaid, amountPending, joinDate, status) VALUES
    ('A', '9876543210', 200, 50, '2025-03-01', 'Frozen'), ('B', '9876543211', 0, 0, NULL, 'Active');
    INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (1, 'A', '9876543210', '09:45', '2025-01-12');
    INSERT INTO payments (memberId, memberName, amount, type, paidOn, createdAt) VALUES
    (1, 'A', 800, 'registration', '2025-01-01', '2025-01-01T00:00:00.000Z'),
    (1, 'A', 200, 'renewal', '2025-03-01', '2025-03-01T00:00:00.000Z');`);
  const oldRevenue = totalRevenue(db);
  const counts = ["members", "payments", "attendance"].map((table) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get());
  const flag = path.join(dir, "a0-before.db");
  const result = runMigrations(db, { migrations: a1Migrations, now: migrationTime, snapshot: () => snapshotDatabase(db, flag) });
  assert.ok(fs.existsSync(flag));
  assert.equal(result.version, 4);
  assert.equal(totalRevenue(db), oldRevenue);
  assert.deepEqual(["members", "payments", "attendance"].map((table) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get()), counts);
  assert.deepEqual(db.prepare("SELECT memberSince, cycleStart, frozenOn FROM members ORDER BY id").all(), [
    { memberSince: "2025-01-01", cycleStart: "2025-03-01", frozenOn: migrationDay },
    { memberSince: null, cycleStart: null, frozenOn: null },
  ]);
  assert.deepEqual(db.prepare("SELECT action, actorRole, beforeJson, afterJson FROM audit_log").get(), {
    action: "freeze.backfill", actorRole: "unassigned", beforeJson: '{"frozenOn":null}', afterJson: `{"frozenOn":"${migrationDay}"}`,
  });
  for (const table of ["payments", "audit_log"]) {
    assert.throws(() => db.exec(`UPDATE ${table} SET id = id`), /append-only/);
    assert.throws(() => db.exec(`DELETE FROM ${table}`), /append-only/);
    assert.throws(() => db.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`), /append-only/);
  }
  assert.deepEqual(runMigrations(db, { migrations: a1Migrations, snapshot: () => assert.fail("second run must not take a snapshot") }).ran, []);
  assert.equal(db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 1);
});

test("A2 adds empty credential storage to pre-A0 and A0 databases without changing existing records", (t) => {
  for (const initialize of [createFd13560Schema, (db) => runMigrations(db, { migrations: [baselineMigration] })]) {
    const { db, cleanup } = newDb();
    t.after(cleanup);
    initialize(db);
    db.exec("INSERT INTO members (name, phone, amountPaid) VALUES ('Fixture', '9876543210', 50)");
    const before = db.prepare("SELECT id, name, amountPaid FROM members").all();
    const previous = currentVersion(db);
    const list = DEFAULT_MIGRATIONS.filter(({ version }) => version <= 5);
    let snapshots = 0;
    const upgraded = runMigrations(db, { migrations: list, snapshot() { snapshots += 1; assert.equal(currentVersion(db), previous); } });
    assert.equal(upgraded.version, 5);
    assert.equal(snapshots, 1);
    assert.deepEqual(db.prepare("SELECT id, name, amountPaid FROM members").all(), before);
    assert.equal(db.prepare("SELECT COUNT(*) FROM app_users").pluck().get(), 0);
    assert.deepEqual(runMigrations(db, { migrations: list }).ran, []);
  }
});

test("A4 migration preserves payments and attendance across pre-A0 and A0 snapshots", (t) => {
  for (const isA0 of [false, true]) {
    const { db, dir, cleanup } = newDb();
    t.after(cleanup);
    if (isA0) runMigrations(db, { migrations: [baselineMigration] });
    else createFd13560Schema(db);
    db.exec(`INSERT INTO members (name, phone, amountPaid, joinDate) VALUES ('Fixture', '9876543210', 1050, '2025-01-12');
      INSERT INTO attendance (memberId, memberName, phone, checkInTime, date)
        VALUES (1, 'Fixture', '9876543210', '09:45', '2025-01-12');`);
    if (isA0) migrateMembersToLedger(db, migrationDay);
    const beforeVersion = currentVersion(db);
    const snapshotPath = path.join(dir, "before-receipts.db");
    assert.equal(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 6), snapshot: () => snapshotDatabase(db, snapshotPath) }).version, 6);
    const previous = new Database(snapshotPath, { readonly: true });
    try {
      assert.equal(currentVersion(previous), beforeVersion);
      for (const table of ["members", "attendance"]) {
        assert.equal(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), previous.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get());
      }
      if (isA0) {
        assert.deepEqual(db.prepare("SELECT * FROM payments ORDER BY id").all(), previous.prepare("SELECT * FROM payments ORDER BY id").all());
        assert.equal(totalRevenue(db), totalRevenue(previous));
      } else {
        migrateMembersToLedger(db, migrationDay);
        assert.equal(totalRevenue(db), previous.prepare("SELECT SUM(amountPaid) FROM members").pluck().get());
      }
    } finally {
      previous.close();
    }
    assert.equal(db.prepare("SELECT COUNT(*) FROM receipts").pluck().get(), 0);
    assert.deepEqual(runMigrations(db, { migrations: DEFAULT_MIGRATIONS.slice(0, 6), snapshot: () => assert.fail("second migration must be a no-op") }).ran, []);
  }
});

test("011 adds date and member/date indexes without rewriting duplicate legacy contacts", (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.filter(({ version }) => version <= 10) });
  insertMember(db, { name: "Old record one", phone: "9000000001" });
  insertMember(db, { name: "Old record two", phone: "9000000001" });
  let snapshots = 0;
  runMigrations(db, { snapshot: () => { snapshots += 1; } });
  assert.equal(snapshots, 1);
  assert.equal(currentVersion(db), LATEST_SCHEMA_VERSION);
  for (const [sql, index] of [
    ["SELECT * FROM attendance WHERE date = ?", "idx_att_date"],
    ["SELECT * FROM attendance WHERE memberId = ? AND date = ?", "idx_att_member_date"],
    ["SELECT * FROM members WHERE expiryDate <= ?", "idx_members_expiry"],
    ["SELECT * FROM payments WHERE paidOn = ?", "idx_payments_paidOn"],
    ["SELECT * FROM payments WHERE memberId = ?", "idx_payments_memberId"],
  ]) {
    const parameters = sql.includes("AND") ? [1, "2026-12-08"] : ["2026-12-08"];
    const [query] = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters);
    assert.match(query.detail, new RegExp(index));
  }
  assert.deepEqual(db.prepare("SELECT name FROM members ORDER BY id").pluck().all(), ["Old record one", "Old record two"]);
});

test("011 leaves a preexisting signed payment total and append-only rules intact", (t) => {
  const { makeTempDb } = require("./helpers.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db, { migrations: DEFAULT_MIGRATIONS.filter(({ version }) => version <= 10) });
  const insert = db.prepare("INSERT INTO payments (memberId, memberName, amount, type, paidOn, createdAt) VALUES (1, 'Fixture', ?, ?, ?, ?)");
  insert.run(800, "registration", "2026-12-07", "2026-12-07T12:00:00.000Z");
  insert.run(-100, "adjustment", "2026-12-08", "2026-12-08T12:00:00.000Z");
  const ledger = db.prepare("SELECT id, amount, type, paidOn FROM payments ORDER BY id");
  const before = ledger.all();
  runMigrations(db);
  assert.deepEqual(ledger.all(), before);
  assert.equal(totalRevenue(db), 700);
  assert.throws(() => db.prepare("UPDATE payments SET amount = 0").run(), /append-only/);
});
