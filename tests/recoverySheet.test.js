const { test } = require("node:test");
const assert = require("node:assert/strict");
const { recoverySheetHtml } = require("../backend/recoverySheet.js");

test("the recovery sheet escapes the gym and folder and leaves the passphrase field blank", () => {
  const html = recoverySheetHtml({ gymName: "<Gym>", folder: "C:\\Backups & USB", appVersion: "1.0.0-beta.1",
    passphrase: "raw passphrase must not appear" });
  assert.match(html, /&lt;Gym&gt;/);
  assert.match(html, /Backups &amp; USB/);
  assert.match(html, /Backup passphrase/);
  assert.match(html, /Restore From Backup/);
  assert.doesNotMatch(html, /raw passphrase/);
  assert.match(recoverySheetHtml({}), /No automatic folder configured/);
});

test("Windows packaging keeps the pinned app identity, data and isolated preloads", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { validateConfiguration } = require("app-builder-lib/out/util/config/config");
  const { build } = require("../package.json");
  await validateConfiguration(build, { isEnabled: false });
  assert.equal(build.appId, "xyz.senovadigital.gym");
  assert.equal(build.win.executableName, "SENOVA Gym");
  assert.deepEqual(build.win.target, [{ target: "nsis", arch: ["x64"] }]);
  assert.equal(build.nsis.deleteAppDataOnUninstall, false);
  assert.equal(build.win.verifyUpdateCodeSignature, true);
  for (const preload of ["preload.js", "preload-kiosk.js"]) assert.ok(build.files.includes(preload));
  const icon = fs.readFileSync(path.resolve(__dirname, "..", build.win.icon));
  assert.equal(icon.readUInt16LE(2), 1);
  assert.ok(Array.from({ length: icon.readUInt16LE(4) }, (_, index) => icon.readUInt8(6 + index * 16)).includes(0));
});
