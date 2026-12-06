const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { decideKeyMode } = require("../backend/keyCustody.js");
const { createKeyCustody, KeyStorageUnavailableError } = require("../crypto.js");
const { openEncryptedDatabase } = require("../db.js");

const cases = [
  // Each row applies with and without a key file.
  { packaged: false, available: false, hasDb: false, mode: "fallback-dev" },
  { packaged: false, available: false, hasDb: true, mode: "fallback-dev" },
  { packaged: true, available: false, hasDb: false, mode: "blocked" },
  { packaged: true, available: false, hasDb: true, mode: "fallback-existing" },
  { packaged: false, available: true, hasDb: false, mode: "os" },
  { packaged: false, available: true, hasDb: true, mode: "os" },
  { packaged: true, available: true, hasDb: false, mode: "os" },
  { packaged: true, available: true, hasDb: true, mode: "os" },
];

for (const { packaged, available, hasDb, mode } of cases) {
  for (const hasKeyFile of [false, true]) {
    test(`key decision: packaged=${packaged}, available=${available}, db=${hasDb}, key=${hasKeyFile}`, () => {
      const result = decideKeyMode({ isPackaged: packaged, safeStorageAvailable: available, hasDb, hasKeyFile });
      assert.equal(result.mode, mode);
      assert.ok(result.reason);
      if (mode === "os" && hasDb && !hasKeyFile) assert.equal(result.reason, "upgrade-needed");
    });
  }
}

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-custody-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, "gym.db");
  const keyPath = path.join(dir, "enc.key");
  const warnings = [];
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(text),
    decryptString: (blob) => blob.toString(),
  };
  function boot(overrides = {}) {
    const { ready = () => true, isPackaged = true, ...storageOverrides } = overrides;
    const keyCustody = createKeyCustody({
      app: { isPackaged, isReady: ready, getPath: () => dir },
      safeStorage: { ...safeStorage, ...storageOverrides },
      warn: (message) => warnings.push(message),
    });
    return openEncryptedDatabase(dbPath, { keyCustody });
  }
  function seedFallback() {
    const result = boot({ isPackaged: false, isEncryptionAvailable: () => false });
    result.db.exec("CREATE TABLE entries (value TEXT); INSERT INTO entries VALUES ('fixture')");
    result.db.close();
    return result.key;
  }
  return { boot, seedFallback, dir, dbPath, keyPath, safeStorage, warnings };
}

test("packaged startup with no OS storage aborts without touching database or key; readiness is checked first", (t) => {
  const p = profile(t);
  let availabilityChecks = 0;
  const isEncryptionAvailable = () => { availabilityChecks += 1; return false; };
  assert.throws(() => p.boot({ ready: () => false, isEncryptionAvailable }), /ready/i);
  assert.equal(availabilityChecks, 0);
  assert.throws(() => p.boot({ isEncryptionAvailable }), (error) =>
    error instanceof KeyStorageUnavailableError && error.code === "KEY_STORAGE_UNAVAILABLE");
  assert.deepEqual(fs.readdirSync(p.dir), []);
});

test("an existing packaged fallback database stays readable and warns without OS storage", (t) => {
  const p = profile(t);
  const key = p.seedFallback();
  const result = p.boot({ isEncryptionAvailable: () => false });
  try {
    assert.equal(result.mode, "fallback-existing");
    assert.ok(result.key.equals(key));
    assert.equal(result.db.prepare("SELECT value FROM entries").pluck().get(), "fixture");
    assert.ok(p.warnings.some((message) => /weaker/i.test(message)));
    assert.equal(fs.existsSync(p.keyPath), false);
  } finally {
    result.db.close();
  }
});

test("a fallback database upgrades once and reopens using the protected key", (t) => {
  const p = profile(t);
  const oldKey = p.seedFallback();
  const upgraded = p.boot();
  try {
    assert.equal(upgraded.mode, "os");
    assert.equal(upgraded.reason, "upgrade-needed");
    assert.ok(!upgraded.key.equals(oldKey));
    assert.equal(upgraded.db.prepare("SELECT value FROM entries").pluck().get(), "fixture");
  } finally {
    upgraded.db.close();
  }
  const blob = fs.readFileSync(p.keyPath);
  const second = p.boot({ encryptString: () => assert.fail("second run must not rekey") });
  try {
    assert.equal(second.mode, "os");
    assert.ok(second.key.equals(upgraded.key));
    assert.deepEqual(fs.readFileSync(p.keyPath), blob);
    assert.equal(second.db.prepare("SELECT value FROM entries").pluck().get(), "fixture");
  } finally {
    second.db.close();
  }
});

test("failed protected-key verification restores the snapshot and preserves later fallback writes", (t) => {
  const p = profile(t);
  const oldKey = p.seedFallback();
  const failed = p.boot({ decryptString: () => { throw new Error("simulated credential-store failure"); } });
  try {
    assert.equal(failed.mode, "fallback-existing");
    assert.ok(failed.key.equals(oldKey));
    assert.equal(failed.db.prepare("SELECT value FROM entries").pluck().get(), "fixture");
    failed.db.exec("INSERT INTO entries VALUES ('after rollback')");
    assert.equal(fs.existsSync(p.keyPath), false);
  } finally {
    failed.db.close();
  }
  const retried = p.boot();
  try {
    assert.equal(retried.mode, "os");
    assert.deepEqual(retried.db.prepare("SELECT value FROM entries ORDER BY rowid").pluck().all(), ["fixture", "after rollback"]);
  } finally {
    retried.db.close();
  }
});

test("startup recovers the staged key if the process stopped after publishing the upgraded database", (t) => {
  const p = profile(t);
  p.seedFallback();
  const upgraded = p.boot();
  upgraded.db.close();
  fs.renameSync(p.keyPath, `${p.keyPath}.pending`);
  const restarted = p.boot({ encryptString: () => assert.fail("recovery must reuse the staged key") });
  try {
    assert.ok(restarted.key.equals(upgraded.key));
    assert.equal(restarted.db.prepare("SELECT value FROM entries").pluck().get(), "fixture");
    assert.equal(fs.existsSync(p.keyPath), true);
    assert.equal(fs.existsSync(`${p.keyPath}.pending`), false);
  } finally {
    restarted.db.close();
  }
});

test("a Linux basic_text store cannot start a new packaged database", (t) => {
  const p = profile(t);
  assert.throws(() => p.boot({ getSelectedStorageBackend: () => "basic_text" }), { code: "KEY_STORAGE_UNAVAILABLE" });
  assert.deepEqual(fs.readdirSync(p.dir), []);
});
