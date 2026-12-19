/**
 * Versioned schema migrations (D-02).
 *
 * Every file in this folder is one step: { version, name, up(db) }. Versions
 * start at 1 and must be sequential with no gaps. The applied version is
 * stored in SQLite's `PRAGMA user_version`, and each step runs inside its own
 * transaction together with the version bump — so a failing step leaves both
 * the schema and `user_version` exactly as they were.
 *
 * The caller takes the pre-migration snapshot (VACUUM INTO) before calling
 * runMigrations: `VACUUM INTO` cannot run inside a transaction, and the app's
 * startup path already owns the "snapshot then migrate" decision. If the
 * snapshot fails, runMigrations is never reached.
 *
 * Never edit a migration that has shipped; add the next numbered file.
 */
const baseline = require("./001_baseline.js");
const auditLog = require("./002_audit_log.js");
const memberLifecycle = require("./003_member_lifecycle.js");
const appendOnlyHistory = require("./004_append_only_history.js");
const appUsers = require("./005_app_users.js");
const receipts = require("./006_receipts.js");
const messageRecipient = require("./007_message_recipient.js");
const enquiries = require("./008_enquiries.js");
const measurements = require("./009_measurements.js");
const cloudAccount = require("./010_cloud_account.js");
const queryIndexes = require("./011_query_indexes.js");

const sharedMemberPhones = require("./012_shared_member_phones.js");

const trainerMemberships = require("./013_trainer_memberships.js");

const cycleCharge = require("./014_cycle_charge.js");

const dietPlans = require("./015_diet_plans.js");

const dietWorkspace = require("./016_diet_workspace.js");
const dietFastIntake = require('./017_diet_fast_intake.js');
const DEFAULT_MIGRATIONS = [baseline, auditLog, memberLifecycle, appendOnlyHistory, appUsers, receipts, messageRecipient, enquiries, measurements, cloudAccount, queryIndexes, sharedMemberPhones, trainerMemberships, cycleCharge, dietPlans, dietWorkspace, dietFastIntake];

/** Result of SQLite's `PRAGMA user_version` (0 for an unversioned/legacy DB). */
function currentVersion(db) {
  return Number(db.pragma("user_version", { simple: true }));
}

/** Sorts and validates a migration list: 1..N, each with a name and up(db). */
function validateMigrations(list) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("At least one migration is required.");
  }
  const ordered = [...list].sort((a, b) => a.version - b.version);
  ordered.forEach((m, index) => {
    const expected = index + 1;
    if (!Number.isInteger(m?.version)) {
      throw new Error(`Migration at position ${index} has a non-integer version.`);
    }
    if (m.version !== expected) {
      throw new Error(
        `Migrations must be sequential starting at 1; expected ${expected}, got ${m.version} (duplicate or gap).`,
      );
    }
    if (typeof m.name !== "string" || !m.name) {
      throw new Error(`Migration ${m.version} is missing a name.`);
    }
    if (typeof m.up !== "function") {
      throw new Error(`Migration ${m.version} is missing an up(db) function.`);
    }
  });
  return ordered;
}

/** Highest migration version in `list`. */
function latestVersion(list = DEFAULT_MIGRATIONS) {
  return validateMigrations(list).length;
}

/** Migrations that still have to run for this database, in order. */
function pendingMigrations(db, list = DEFAULT_MIGRATIONS) {
  const ordered = validateMigrations(list);
  const version = currentVersion(db);
  return ordered.filter((m) => m.version > version);
}

/**
 * Applies every pending migration in order, one transaction per step.
 * Returns { ran: [{version, name}], version }.
 *
 * `snapshot` (optional) is called once before the first migration, only when
 * something is actually pending. If it throws, nothing is migrated.
 */
function runMigrations(db, { migrations = DEFAULT_MIGRATIONS, snapshot, now = new Date() } = {}) {
  const ordered = validateMigrations(migrations);
  const current = currentVersion(db);
  if (current > ordered.length) {
    throw new Error(
      `Database schema version ${current} is newer than this app (${ordered.length}). ` +
        `Install a newer app version; refusing to touch the data.`,
    );
  }

  const pending = ordered.filter((m) => m.version > current);
  if (pending.length === 0) return { ran: [], version: current };

  if (typeof snapshot === "function") snapshot();

  for (const migration of pending) {
    db.transaction(() => {
      migration.up(db, { now });
      db.pragma(`user_version = ${migration.version}`);
    })();
  }

  return {
    ran: pending.map((m) => ({ version: m.version, name: m.name })),
    version: currentVersion(db),
  };
}

const LATEST_SCHEMA_VERSION = latestVersion();

module.exports = {
  DEFAULT_MIGRATIONS,
  LATEST_SCHEMA_VERSION,
  baselineMigration: baseline,
  currentVersion,
  latestVersion,
  validateMigrations,
  pendingMigrations,
  runMigrations,
};
