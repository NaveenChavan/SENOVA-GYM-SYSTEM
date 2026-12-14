const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3-multiple-ciphers");
const { makeTempDb, insertMember } = require("./helpers.js");
const { baselineMigration, runMigrations } = require("../backend/migrations/index.js");
const { recordRegistrationPayment, totalRevenue } = require("../backend/ledger.js");

const fixtureKey = Buffer.alloc(32, 19);
const restoreApi = () => require("../backend/restore.js");

test("background writers stop before closing the database even when an interval is due", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const calls = [];
  const reminders = setInterval(() => calls.push("reminder fired"), 20);
  const backup = setInterval(() => calls.push("backup fired"), 20);
  await restoreApi().quiesceRestoreWriters({
    stopReminders() { calls.push("stop reminders"); clearInterval(reminders); },
    stopAutoBackup() { calls.push("stop auto-backup"); clearInterval(backup); },
    async pauseOutbound() { calls.push("pause queue"); await Promise.resolve(); t.mock.timers.tick(100); calls.push("queue drained"); },
    async stopWhatsApp() { calls.push("stop WhatsApp"); },
  });
  calls.push("close database");
  assert.deepEqual(calls, ["stop reminders", "stop auto-backup", "pause queue", "stop WhatsApp", "queue drained", "close database"]);
});

test("restore prepares an older encrypted candidate without changing current state and replaces its license with local state", (t) => {
  const source = makeTempDb({ key: fixtureKey });
  const candidate = makeTempDb({ key: fixtureKey });
  t.after(source.cleanup);
  t.after(candidate.cleanup);
  runMigrations(source.db);
  runMigrations(candidate.db, { migrations: [baselineMigration] });
  const restoredMember = insertMember(candidate.db, { amountPaid: 775 });
  recordRegistrationPayment(candidate.db, restoredMember, restoredMember.id, "2025-01-01");
  source.db.prepare("INSERT INTO app_state VALUES ('license', ?), ('trialStart', ?), ('lastSeen', ?)")
    .run("local-fixture-license", "2025-02-03", "2025-03-04");
  source.db.prepare("INSERT INTO app_state VALUES ('ownerDailySummary', ?)").run("local-fixture-summary-config");
  source.db.prepare("INSERT INTO app_users VALUES ('owner', ?, ?, ?)").run("local-fixture-hash", "local-fixture-salt", "2025-03-04");
  candidate.db.prepare("INSERT INTO app_state VALUES ('license', ?), ('lastSeen', ?), ('other', ?)")
    .run("source-fixture-license", "2025-01-01", "keep");
  candidate.db.prepare("INSERT INTO app_state VALUES ('ownerDailySummary', ?)").run("backup-fixture-summary-config");
  const restoredPath = path.join(candidate.dir, "gym.db");
  candidate.db.close();
  restoreApi().finalizeRestoreCandidate({ liveDb: source.db, restoredPath, databaseKey: fixtureKey });
  const reopened = new Database(restoredPath, { readonly: true });
  reopened.key(fixtureKey);
  try {
    const state = Object.fromEntries(reopened.prepare("SELECT * FROM app_state").all().map(({ key, value }) => [key, value]));
    assert.deepEqual(state, { license: "local-fixture-license", trialStart: "2025-02-03", lastSeen: "2025-03-04",
      ownerDailySummary: "local-fixture-summary-config", other: "keep" });
    assert.equal(totalRevenue(reopened), 775);
    assert.equal(reopened.prepare("SELECT pinHash FROM app_users WHERE role = 'owner'").pluck().get(), "local-fixture-hash");
    assert.equal(reopened.prepare("SELECT action FROM audit_log WHERE action = 'backup.restore'").pluck().get(), "backup.restore");
    assert.equal(source.db.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
  } finally {
    reopened.close();
  }
});

test("a failed swap preserves the live database and refuses to overwrite previous safety copies", (t) => {
  const { db, dir, cleanup } = makeTempDb({ key: fixtureKey });
  t.after(cleanup);
  const { swapInRestoredDatabase } = require("../backend/backup.js");
  const livePath = path.join(dir, "gym.db");
  insertMember(db, { name: "Fixture" });
  db.close();
  const backupPath = `${livePath}.bak-synthetic`;
  fs.writeFileSync(backupPath, "prior copy");
  assert.throws(() => swapInRestoredDatabase(livePath, path.join(dir, "missing.db"), "synthetic"), /exists/i);
  assert.equal(fs.readFileSync(backupPath, "utf8"), "prior copy");
  assert.throws(() => swapInRestoredDatabase(livePath, path.join(dir, "missing.db"), "new"));
  const reopened = new Database(livePath, { readonly: true });
  try {
    reopened.key(fixtureKey);
    assert.equal(reopened.prepare("SELECT name FROM members").pluck().get(), "Fixture");
  } finally {
    reopened.close();
  }
});

test("restore rejects a newer database before it can alter the active database or candidate license", (t) => {
  const live = makeTempDb({ key: fixtureKey });
  const future = makeTempDb({ key: fixtureKey });
  t.after(live.cleanup);
  t.after(future.cleanup);
  runMigrations(live.db);
  runMigrations(future.db);
  live.db.exec("INSERT INTO app_state VALUES ('license', 'current-fixture')");
  future.db.exec("INSERT INTO app_state VALUES ('license', 'newer-fixture'); PRAGMA user_version = 999");
  future.db.close();
  const restoredPath = path.join(future.dir, "gym.db");
  assert.throws(() => restoreApi().finalizeRestoreCandidate({ liveDb: live.db, restoredPath, databaseKey: fixtureKey }), /newer/i);
  assert.equal(live.db.prepare("SELECT value FROM app_state WHERE key = 'license'").pluck().get(), "current-fixture");
  const check = new Database(restoredPath, { readonly: true });
  try {
    check.key(fixtureKey);
    assert.equal(check.prepare("SELECT value FROM app_state WHERE key = 'license'").pluck().get(), "newer-fixture");
    assert.equal(check.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
  } finally {
    check.close();
  }
});

test("import undo preserves the safety copy and refuses later ledger writes", (t) => {
  const { db, dir, cleanup } = makeTempDb({ key: fixtureKey });
  t.after(cleanup);
  runMigrations(db);
  const { getLicenseState } = require("../backend/license.js");
  const { snapshotDatabase } = require("../backend/snapshot.js");
  const { createImportUndo, assertImportUndo, stageImportUndo } = restoreApi();
  const today = "2025-05-01";
  getLicenseState(db, today);
  const snapshotPath = path.join(dir, "pre-import.db");
  snapshotDatabase(db, snapshotPath);
  const imported = insertMember(db, { amountPaid: 100 });
  recordRegistrationPayment(db, imported, imported.id, today);
  const undo = createImportUndo(db, snapshotPath);

  getLicenseState(db, today);
  const restoredPath = stageImportUndo(db, undo, dir);
  restoreApi().finalizeRestoreCandidate({ liveDb: db, restoredPath, databaseKey: fixtureKey });
  assert.notDeepEqual(fs.readFileSync(restoredPath), fs.readFileSync(snapshotPath));
  const original = new Database(snapshotPath, { readonly: true });
  try {
    original.key(fixtureKey);
    assert.equal(original.prepare("SELECT COUNT(*) FROM members").pluck().get(), 0);
    assert.equal(original.prepare("SELECT COUNT(*) FROM audit_log").pluck().get(), 0);
  } finally {
    original.close();
  }

  const later = insertMember(db, { phone: "9876543211", amountPaid: 25 });
  recordRegistrationPayment(db, later, later.id, today);
  assert.throws(() => assertImportUndo(db, undo), /changed since the import/i);
  assert.equal(totalRevenue(db), 125);
});

test("import undo detects writes from a separate database connection", (t) => {
  const { db, dir, cleanup } = makeTempDb({ key: fixtureKey });
  t.after(cleanup);
  const { createImportUndo, assertImportUndo } = restoreApi();
  const undo = createImportUndo(db, path.join(dir, "pre-import.db"));
  const other = new Database(path.join(dir, "gym.db"));
  try {
    other.key(fixtureKey);
    insertMember(other);
  } finally {
    other.close();
  }
  assert.throws(() => assertImportUndo(db, undo), /changed since the import/i);
});

test("restoring a modern archive preserves this profile's account and offline lease", (t) => {
  const source = makeTempDb({ key: fixtureKey });
  const candidate = makeTempDb({ key: fixtureKey });
  t.after(source.cleanup);
  t.after(candidate.cleanup);
  runMigrations(source.db);
  runMigrations(candidate.db);
  for (const [db, label] of [[source.db, "local"], [candidate.db, "archive"]]) {
    db.prepare("INSERT INTO cloud_account VALUES (1, ?, ?, ?, ?)").run(label, `${label}@example.invalid`, label, label);
    db.prepare("INSERT INTO app_state VALUES ('offlineLease', ?)").run(label);
    db.prepare("INSERT INTO app_state VALUES ('pinResetUsed', ?)").run(label);
  }
  const restoredPath = path.join(candidate.dir, "gym.db");
  candidate.db.close();
  restoreApi().finalizeRestoreCandidate({ liveDb: source.db, restoredPath, databaseKey: fixtureKey });
  const reopened = new Database(restoredPath, { readonly: true });
  try {
    reopened.key(fixtureKey);
    assert.equal(reopened.prepare("SELECT accountId FROM cloud_account").pluck().get(), "local");
    assert.equal(reopened.prepare("SELECT value FROM app_state WHERE key = 'offlineLease'").pluck().get(), "local");
    assert.equal(reopened.prepare("SELECT value FROM app_state WHERE key = 'pinResetUsed'").pluck().get(), "local");
  } finally {
    reopened.close();
  }
});

test("restoring an archive cannot reinstate withdrawn telemetry or enable cloud backups", (t) => {
  const source = makeTempDb({ key: fixtureKey });
  const candidate = makeTempDb({ key: fixtureKey });
  t.after(source.cleanup);
  t.after(candidate.cleanup);
  runMigrations(source.db);
  runMigrations(candidate.db);
  candidate.db.exec(`INSERT INTO app_state VALUES
    ('crashTelemetryInstallId', '00000000-0000-4000-8000-000000000000'),
    ('cloudBackupEnabled', 'true')`);
  const restoredPath = path.join(candidate.dir, "gym.db");
  candidate.db.close();
  restoreApi().finalizeRestoreCandidate({ liveDb: source.db, restoredPath, databaseKey: fixtureKey });
  const reopened = new Database(restoredPath, { readonly: true });
  try {
    reopened.key(fixtureKey);
    assert.deepEqual(reopened.prepare("SELECT key FROM app_state WHERE key IN ('crashTelemetryInstallId', 'cloudBackupEnabled')").all(), []);
  } finally {
    reopened.close();
  }
});
