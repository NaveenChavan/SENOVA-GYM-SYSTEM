/**
 * Runs the node:test suites under tests/ using Electron's bundled Node
 * (ELECTRON_RUN_AS_NODE=1). The native SQLite module is compiled for
 * Electron's ABI, so plain `node` cannot load it.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const electronBinary = require("electron");
const testsDir = path.join(__dirname, "..", "tests");
const files = fs
  .readdirSync(testsDir)
  .filter((f) => f.endsWith(".test.js"))
  .map((f) => path.join("tests", f));

const result = spawnSync(electronBinary, ["--test", ...files], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
});
process.exit(result.status ?? 1);
