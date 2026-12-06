const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("document exports preserve app-data files and support ordinary confirmed replacements", (t) => {
  const { writeDocumentExport } = require("../backend/documentExport.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-export-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appData = path.join(dir, "app-data");
  const destination = path.join(dir, "receipt.pdf");
  fs.mkdirSync(appData);
  const dbPath = path.join(appData, "gym.db");
  fs.writeFileSync(dbPath, "fixture database");

  assert.throws(() => writeDocumentExport(dbPath, "replacement", appData), /outside SENOVA/i);
  fs.linkSync(dbPath, destination);
  writeDocumentExport(destination, "receipt PDF", appData);
  assert.equal(fs.readFileSync(dbPath, "utf8"), "fixture database");
  assert.equal(fs.readFileSync(destination, "utf8"), "receipt PDF");
});

test("document exports reject an aliased directory inside app data", (t) => {
  const { writeDocumentExport } = require("../backend/documentExport.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-export-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appData = path.join(dir, "app-data");
  const alias = path.join(dir, "alias");
  fs.mkdirSync(appData);
  fs.symlinkSync(appData, alias, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => writeDocumentExport(path.join(alias, "fake.pdf"), "payload", appData), /outside SENOVA/i);
  assert.deepEqual(fs.readdirSync(appData), []);
});
