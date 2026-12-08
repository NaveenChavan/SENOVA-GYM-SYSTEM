const { escapeHtml } = require("../shared/html.js");

function recoverySheetHtml({ gymName, folder, appVersion } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SENOVA Backup Recovery Sheet</title>
<style>
  body { color: #172033; font: 15px sans-serif; margin: 48px; line-height: 1.5 }
  h1 { font-size: 28px } h2 { font-size: 18px; margin-top: 28px }
  dd { margin: 0 0 12px; overflow-wrap: anywhere }
  .blank { height: 48px; border-bottom: 1px solid #555 }
</style></head><body>
<h1>Backup Recovery Sheet</h1>
<dl><dt>Gym</dt><dd>${escapeHtml(gymName || "SENOVA Gym")}</dd>
<dt>Automatic backup folder</dt><dd>${escapeHtml(folder || "No automatic folder configured")}</dd>
<dt>SENOVA Gym version</dt><dd>${escapeHtml(appVersion || "Unknown")}</dd></dl>
<h2>Restore a verified backup</h2>
<ol>
<li>On the replacement PC, install SENOVA Gym and set the local Owner PIN.</li>
<li>Open Settings, then choose Restore From Backup or select the backup from your linked cloud account.</li>
<li>Enter the original backup passphrase. Confirm the restore after reading the data replacement notice.</li>
<li>After restart, check the latest member, attendance and payment totals.</li>
</ol>
<h2>Backup passphrase</h2>
<p>Write the passphrase below only if you keep this sheet in a locked location. Anyone with the passphrase and archive can open the backup.</p>
<div class="blank"></div>
<p>Keep a weekly backup on a separate drive and test recovery monthly.</p>
</body></html>`;
}

module.exports = { recoverySheetHtml };
