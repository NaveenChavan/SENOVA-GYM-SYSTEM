const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");

test("backup health uses a 36-hour window and a failed attempt stays red after a recent good backup", (t) => {
  const { recordBackupHealth, readBackupHealth } = require("../backend/backupHealth.js");
  const { describeBackupHealth } = require("../shared/backupHealth.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const now = Date.UTC(2026, 11, 7, 8);
  assert.equal(describeBackupHealth(readBackupHealth(db), now).tone, "red");
  recordBackupHealth(db, { kind: "manual", verified: true, actorRole: "owner", at: new Date(now) });
  let saved = readBackupHealth(db);
  assert.equal(describeBackupHealth(saved, now + 35 * 3600_000).tone, "green");
  assert.equal(describeBackupHealth(saved, now + 36 * 3600_000).tone, "amber");
  recordBackupHealth(db, { kind: "automatic", verified: false, verificationFailed: true, at: new Date(now + 1) });
  saved = readBackupHealth(db);
  assert.equal(saved.verifiedAt, new Date(now).toISOString());
  assert.equal(describeBackupHealth(saved, now + 500).tone, "red");
  assert.deepEqual(db.prepare("SELECT action, reason FROM audit_log").get(), {
    action: "backup.verifyFailed", reason: "The output did not pass backup verification.",
  });
});
