/**
 * IPC channel classification for the write guard (D-06).
 *
 * GUARDED_CHANNELS are the handlers that change user data, money, settings or
 * the WhatsApp session. Each one must call guardWrite("<action>") as its first
 * statement, and is refused while the license/trial is in read-only mode.
 *
 * UNGUARDED_CHANNELS are reads/exports plus the explicit read-only exceptions
 * the owner approved:
 *   - mark-attendance, save-face-descriptor — daily door operation, no money
 *   - create-backup, restore-backup         — the customer's own data must stay
 *                                             recoverable even after expiry (A8
 *                                             must preserve license rows on restore)
 *   - activate-license                      — the way out of read-only mode
 *
 * Every channel registered with ipcMain.on/handle in main.js must be in exactly
 * one list. scripts/check-ipc-guards.js (and tests/ipcGuards.test.js) fail when a
 * new channel is unclassified, listed twice, or a guarded handler is missing
 * its guard.
 */
const GUARDED_CHANNELS = Object.freeze({
  "add-member": "member.add",
  "update-member": "member.update",
  "renew-member": "member.renew",
  "record-payment": "payment.record",
  "correct-collected": "payment.adjust",
  "correct-pending": "payment.pendingCorrect",
  "delete-member": "member.delete",
  "freeze-member": "member.freeze",
  "unfreeze-member": "member.unfreeze",
  "add-trainer": "trainer.add",
  "update-trainer": "trainer.update",
  "delete-trainer": "trainer.delete",
  "save-settings": "settings.save",
  "send-whatsapp-bill": "whatsapp.sendBill",
  "retry-whatsapp-message": "whatsapp.retry",
  "relink-whatsapp": "whatsapp.relink",
  "configure-auto-backup": "backup.configure",
});

const UNGUARDED_CHANNELS = Object.freeze([
  // reads
  "get-members",
  "get-trainers",
  "get-settings",
  "get-license-status",
  "get-member-photo",
  "get-face-data",
  "get-data-warnings",
  "get-today-attendance",
  "get-attendance-history",
  "get-message-log",
  "get-report-summary",
  "get-report-pending-payments",
  "get-report-expiring-members",
  "get-report-attendance-range",
  "get-report-revenue-summary",
  "get-report-member-growth",
  "get-report-trainer-load",
  "request-whatsapp-status",
  "get-log-path",
  // renderer crash report — rate-limited and truncated in main.js, not a write
  "renderer-error",
  // exports / backup / license entry
  "export-report-pdf",
  "export-report-csv",
  "create-backup",
  "restore-backup",
  "activate-license",
  // camera
  "start-camera-session",
  "stop-camera-session",
  // read-only exceptions (see file comment)
  "mark-attendance",
  "save-face-descriptor",
]);

module.exports = { GUARDED_CHANNELS, UNGUARDED_CHANNELS };
