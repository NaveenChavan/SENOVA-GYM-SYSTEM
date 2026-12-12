/**
 * IPC channel classification for the write guard (D-06).
 *
 * GUARDED_CHANNELS are the handlers that change user data, money, settings or
 * the WhatsApp or PIN session and Owner-only exports. Each calls guardWrite
 * first. The guard's explicit exceptions preserve recovery and attendance
 * under a read-only license while still checking the active role.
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
  "create-trainer-membership": "trainer.membership",
  "add-trainer": "trainer.add",
  "update-trainer": "trainer.update",
  "delete-trainer": "trainer.delete",
  "save-settings": "settings.save",
  "configure-crash-telemetry": "settings.telemetry",
  "send-whatsapp-bill": "whatsapp.sendBill",
  "retry-whatsapp-message": "whatsapp.retry",
  "relink-whatsapp": "whatsapp.relink",
  "configure-auto-backup": "backup.configure",
  "create-backup": "backup.create",
  "restore-backup": "backup.restore",
  "list-cloud-backups": "backup.restore",
  "upload-cloud-backup": "backup.cloudUpload",
  "configure-cloud-backup": "backup.configure",
  "activate-license": "license.activate",
  "sign-in-cloud-license": "license.activate",
  "refresh-cloud-license": "license.activate",
  "check-app-update": "app.update",
  "set-update-settings-open": "app.update",
  "install-app-update": "app.update",
  "mark-attendance": "attendance.mark",
  "save-face-descriptor": "member.faceDescriptor",
  "export-report-pdf": "report.exportPdf",
  "save-backup-recovery-sheet": "report.exportPdf",
  "export-report-csv": "report.exportCsv",
  "get-attendance-export": "report.exportCsv",
  "start-camera-session": "camera.start",
  "stop-camera-session": "camera.stop",
  "camera-session-status": "camera.status",
  "open-android-capture": "camera.openAndroid",
  "setup-owner-pin": "session.setupOwner",
  "unlock-session": "session.unlock",
  "lock-session": "session.lock",
  "session-activity": "session.activity",
  "reset-owner-pin-offline": "session.recoverOwner",
  "reset-owner-pin-google": "session.recoverOwner",
  "set-staff-pin": "session.staffPin",
  "export-member-data": "member.export",
  "erase-member": "member.erase",
  "choose-member-import": "member.import",
  "preview-member-import": "member.import",
  "commit-member-import": "member.import",
  "save-payment-receipt": "receipt.export",
  "save-enquiry": "enquiry.save",
  "add-member-measurement": "measurement.add",
  "save-progress-card": "member.export",
  "start-attendance-kiosk": "attendance.kioskEnter",
  "mark-kiosk-attendance": "attendance.kioskMark",
  "close-attendance-kiosk": "attendance.kioskClose",
  "test-backup-recovery": "backup.restore",
});

const UNGUARDED_CHANNELS = Object.freeze([
  // reads
  "get-members",
  "get-trainers",
  "get-settings",
  "get-license-status",
  "get-app-update-status",
  "get-member-photo",
  "get-face-data",
  "get-data-warnings",
  "get-today-attendance",
  "get-attendance-history",
  "get-message-log",
  "get-report-summary",
  "get-churn-radar",
  "get-enquiries",
  "get-member-progress",
  "get-member-activity",
  "get-kiosk-face-data",
  "get-report-pending-payments",
  "get-report-expiring-members",
  "get-report-attendance-range",
  "get-report-revenue-summary",
  "get-report-member-growth",
  "get-report-trainer-load",
  "request-whatsapp-status",
  "get-log-path",
  "get-role-status",
  "get-pin-recovery-info",
  // renderer crash report — rate-limited and truncated in main.js, not a write
  "renderer-error",
]);

module.exports = { GUARDED_CHANNELS, UNGUARDED_CHANNELS };
