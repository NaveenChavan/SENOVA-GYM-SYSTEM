const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { maskPhones, createLogger } = require("../backend/logger.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "senova-logs-"));
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test("maskPhones hides the middle of a phone number and leaves dates alone", () => {
  assert.equal(maskPhones("call 9876543210 now"), "call 98****10 now");
  assert.equal(maskPhones("919876543210"), "91****10");
  assert.equal(maskPhones("+91 98765 43210"), "+91 98765 43210"); // spaced digits are not one contiguous run
  assert.equal(maskPhones("2025-01-05T04:30:00.000Z"), "2025-01-05T04:30:00.000Z");
  assert.equal(maskPhones("id 1234567 ok"), "id 1234567 ok");
});

test("logger writes ISO timestamp, level and masked message", () => {
  const dir = tempDir();
  try {
    const logger = createLogger({
      dir,
      now: () => new Date("2026-01-01T00:00:00.000Z"),
      echo: false,
    });
    logger.info("member 9876543210 added");
    const content = fs.readFileSync(path.join(dir, "app.log"), "utf8");
    assert.match(content, /^2026-01-01T00:00:00\.000Z INFO member 98\*\*\*\*10 added\n$/);
    assert.ok(!content.includes("9876543210"));
  } finally {
    cleanup(dir);
  }
});

test("logger keeps 5 files by default and rotates the oldest away", () => {
  const dir = tempDir();
  try {
    const logger = createLogger({ dir, maxBytes: 200, maxFiles: 3, echo: false });
    for (let i = 0; i < 40; i++) logger.info(`line ${String(i).padStart(3, "0")} ${"x".repeat(60)}`);

    const files = fs.readdirSync(dir).sort();
    assert.deepEqual(files, ["app.1.log", "app.2.log", "app.log"]);
    for (const file of files) {
      assert.ok(fs.statSync(path.join(dir, file)).size <= 200, `${file} must stay within maxBytes`);
    }
    const newest = fs.readFileSync(path.join(dir, "app.log"), "utf8");
    assert.match(newest, /line 039/);
    const oldestKept = fs.readFileSync(path.join(dir, "app.2.log"), "utf8");
    assert.ok(!oldestKept.includes("line 000"));
  } finally {
    cleanup(dir);
  }
});

test("logger includes Error stacks and joins multiple arguments", () => {
  const dir = tempDir();
  try {
    const logger = createLogger({ dir, echo: false });
    logger.warn("could not save", new Error("disk full"));
    const content = fs.readFileSync(path.join(dir, "app.log"), "utf8");
    assert.match(content, / WARN could not save Error: disk full/);
    assert.match(content, /at /);
  } finally {
    cleanup(dir);
  }
});

test("logger creates its directory and masks phones inside stacks", () => {
  const dir = path.join(tempDir(), "nested", "logs");
  try {
    const logger = createLogger({ dir, echo: false });
    const error = new Error("failed for 9876543210");
    error.stack = `Error: failed for 9876543210\n    at handler (9876543210.js:1:1)`;
    logger.error(error);
    const content = fs.readFileSync(path.join(dir, "app.log"), "utf8");
    assert.ok(!content.includes("9876543210"));
    assert.match(content, /98\*\*\*\*10/);
  } finally {
    cleanup(path.dirname(path.dirname(dir)));
  }
});

test("logger validates its configuration", () => {
  assert.throws(() => createLogger({}), /directory/i);
  assert.throws(() => createLogger({ dir: tempDir(), echo: false, maxFiles: 0 }), /maxFiles/i);
  assert.throws(() => createLogger({ dir: tempDir(), echo: false, maxBytes: -1 }), /maxBytes/i);
});
