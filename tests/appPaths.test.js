const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  APP_DATA_DIR_NAME,
  LEGACY_DATA_DIR_NAMES,
  LEGACY_WARNING_KEY_PREFIX,
  resolveUserDataDir,
  findLegacyDataDirs,
  findLegacyDataDirsToWarn,
  legacyWarningSettingKey,
} = require("../backend/appPaths.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "senova-app-paths-"));
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function makeDataDir(appDataDir, name, { gymDb = true } = {}) {
  const dir = path.join(appDataDir, name);
  fs.mkdirSync(dir, { recursive: true });
  if (gymDb) fs.writeFileSync(path.join(dir, "gym.db"), "");
  return dir;
}

test("pins the folder name this branch already uses", () => {
  assert.equal(APP_DATA_DIR_NAME, "senova-gym");
  assert.equal(path.basename(resolveUserDataDir("/home/test/.config")), "senova-gym");
  assert.equal(resolveUserDataDir("/home/test/.config"), path.join("/home/test/.config", "senova-gym"));
});

test("package.json name matches the pinned app data folder", () => {
  const pkg = require("../package.json");
  assert.equal(pkg.name, APP_DATA_DIR_NAME);
});

test("legacy folder list is exactly the known old folders", () => {
  assert.deepEqual(LEGACY_DATA_DIR_NAMES, ["frontend", "Electron", "SENOVA Gym", "senova-pos"]);
});

test("legacy detection: none", () => {
  const appDataDir = tempDir();
  try {
    assert.deepEqual(findLegacyDataDirs(appDataDir, fs.existsSync), []);
  } finally {
    cleanup(appDataDir);
  }
});

test("legacy detection: one folder with gym.db", () => {
  const appDataDir = tempDir();
  try {
    const legacy = makeDataDir(appDataDir, "frontend");
    assert.deepEqual(findLegacyDataDirs(appDataDir, fs.existsSync), [legacy]);
  } finally {
    cleanup(appDataDir);
  }
});

test("legacy detection: many folders with gym.db, in known order", () => {
  const appDataDir = tempDir();
  try {
    const senova = makeDataDir(appDataDir, "senova-pos");
    const frontend = makeDataDir(appDataDir, "frontend");
    const electron = makeDataDir(appDataDir, "Electron");
    assert.deepEqual(findLegacyDataDirs(appDataDir, fs.existsSync), [frontend, electron, senova]);
  } finally {
    cleanup(appDataDir);
  }
});

test("legacy detection ignores old folders without gym.db and unrelated folders", () => {
  const appDataDir = tempDir();
  try {
    makeDataDir(appDataDir, "frontend", { gymDb: false });
    makeDataDir(appDataDir, "Electron", { gymDb: false });
    makeDataDir(appDataDir, "other-app");
    assert.deepEqual(findLegacyDataDirs(appDataDir, fs.existsSync), []);
  } finally {
    cleanup(appDataDir);
  }
});

test("a current gym.db suppresses the legacy warning", () => {
  const appDataDir = tempDir();
  try {
    const userDataDir = makeDataDir(appDataDir, APP_DATA_DIR_NAME);
    const legacy = makeDataDir(appDataDir, "frontend");
    assert.deepEqual(
      findLegacyDataDirsToWarn({
        appDataDir,
        userDataDir,
        exists: fs.existsSync,
      }),
      [],
    );
    assert.deepEqual(
      findLegacyDataDirsToWarn({
        appDataDir,
        userDataDir,
        exists: fs.existsSync,
        currentHadGymDb: true,
      }),
      [],
    );
    assert.ok(fs.existsSync(path.join(legacy, "gym.db")));
  } finally {
    cleanup(appDataDir);
  }
});

test("legacy warning is returned when the current folder has no gym.db", () => {
  const appDataDir = tempDir();
  try {
    const userDataDir = path.join(appDataDir, APP_DATA_DIR_NAME);
    fs.mkdirSync(userDataDir, { recursive: true });
    const legacy = makeDataDir(appDataDir, "frontend");
    assert.deepEqual(
      findLegacyDataDirsToWarn({ appDataDir, userDataDir, exists: fs.existsSync }),
      [legacy],
    );
  } finally {
    cleanup(appDataDir);
  }
});

test("dismissal is remembered per legacy path (at most once)", () => {
  const appDataDir = tempDir();
  try {
    const userDataDir = path.join(appDataDir, APP_DATA_DIR_NAME);
    fs.mkdirSync(userDataDir, { recursive: true });
    const frontend = makeDataDir(appDataDir, "frontend");
    const electron = makeDataDir(appDataDir, "Electron");
    const dismissed = new Set();

    const first = findLegacyDataDirsToWarn({
      appDataDir,
      userDataDir,
      exists: fs.existsSync,
      isDismissed: (dir) => dismissed.has(legacyWarningSettingKey(dir)),
    });
    assert.deepEqual(first, [frontend, electron]);
    first.forEach((dir) => dismissed.add(legacyWarningSettingKey(dir)));

    assert.deepEqual(
      findLegacyDataDirsToWarn({
        appDataDir,
        userDataDir,
        exists: fs.existsSync,
        isDismissed: (dir) => dismissed.has(legacyWarningSettingKey(dir)),
      }),
      [],
    );
    assert.notEqual(legacyWarningSettingKey(frontend), legacyWarningSettingKey(electron));
    assert.ok(legacyWarningSettingKey(frontend).startsWith(LEGACY_WARNING_KEY_PREFIX));
  } finally {
    cleanup(appDataDir);
  }
});

test("main.js pins userData before any userData use, lock, logger, crypto or database", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  const setNameIndex = source.indexOf("app.setName(APP_DATA_DIR_NAME)");
  const setPathIndex = source.indexOf('app.setPath("userData"');

  assert.ok(setNameIndex >= 0, "main.js must call app.setName(APP_DATA_DIR_NAME)");
  assert.ok(setPathIndex >= 0, 'main.js must call app.setPath("userData", ...)');
  assert.ok(setNameIndex < setPathIndex, "app.setName must run before app.setPath");

  for (const match of source.matchAll(/app\.getPath\(\s*["']userData["']\s*\)/g)) {
    assert.ok(
      match.index > setPathIndex,
      `app.getPath("userData") at index ${match.index} must not run before the pinned path`,
    );
  }

  for (const marker of [
    "app.requestSingleInstanceLock()",
    "createLogger(",
    "initializeDatabase(",
    "getOrCreateKey(",
  ]) {
    const index = source.indexOf(marker);
    assert.ok(index === -1 || index > setPathIndex, `${marker} must run after the pinned path`);
  }
});
