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
