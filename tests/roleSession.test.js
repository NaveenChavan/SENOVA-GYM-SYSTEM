const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { createRoleSession, DEFAULT_IDLE_MS } = require("../backend/roleSession.js");

function setup(t) {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const options = { getDb: () => db };
  return { db, session: createRoleSession(options), restart: () => createRoleSession(options) };
}

test("owner setup stores a salted hash, blocks setup again, and starts locked after restart", (t) => {
  const { db, session, restart } = setup(t);
  assert.equal(session.status().needsSetup, true);
  assert.equal(session.setupOwner("12").success, false);
  assert.equal(session.setupOwner("482196").success, true);
  assert.equal(session.status().role, "owner");
  assert.equal(session.setupOwner("130092").success, false);
  assert.equal(session.setStaffPin("482196").success, false, "staff cannot be assigned the current owner PIN");
  assert.equal(session.setStaffPin("130092").success, true);
  const users = db.prepare("SELECT * FROM app_users ORDER BY role").all();
  assert.ok(users.every(({ pinHash, salt }) => pinHash.length > 20 && salt.length > 15));
  assert.ok(!JSON.stringify(users).includes('"482196"'));
  assert.notEqual(users[0].salt, users[1].salt);
  const staff = restart();
  assert.equal(staff.status().role, null);
  assert.equal(staff.unlock("staff", "130092").success, true);
  assert.equal(staff.status().role, "staff");
  assert.equal(staff.setStaffPin("100010").success, false);
});

test("five incorrect PINs trigger a 30-second lockout, a restart keeps it, and the next failure doubles it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const { session, restart } = setup(t);
  assert.equal(session.setupOwner("482196").success, true);
  session.lock();
  for (let attempt = 0; attempt < 4; attempt += 1) assert.equal(session.unlock("owner", "000000").retryAfterMs, 0);
  assert.equal(session.unlock("owner", "000000").retryAfterMs, 30_000);
  const restarted = restart();
  assert.equal(restarted.unlock("owner", "482196").retryAfterMs, 30_000);
  t.mock.timers.tick(30_000);
  assert.equal(restarted.unlock("owner", "000000").retryAfterMs, 60_000);
  t.mock.timers.tick(60_000);
  assert.equal(restarted.unlock("owner", "482196").success, true);
  restarted.lock();
  assert.equal(restarted.unlock("owner", "000000").retryAfterMs, 0);
});

test("activity extends the main-process idle timeout and the timer clears the role", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const { db } = setup(t);
  const changes = [];
  const session = createRoleSession({ getDb: () => db, onChange: (role) => changes.push(role) });
  session.setupOwner("482196");
  t.mock.timers.tick(DEFAULT_IDLE_MS - 1);
  assert.equal(session.status().role, "owner");
  session.touch();
  t.mock.timers.tick(DEFAULT_IDLE_MS - 1);
  assert.equal(session.status().role, "owner");
  t.mock.timers.tick(1);
  assert.equal(session.status().role, null);
  assert.deepEqual(changes, ["owner", null]);
});
