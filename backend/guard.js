/**
 * One gate for every IPC handler that changes user data, money, settings or
 * the WhatsApp session (D-06).
 *
 * A2 enforces the main-process role before applying the license policy.
 *
 * The caller decides what "read-only" means (main.js uses the license state).
 * Returning an object instead of throwing keeps the existing event.reply
 * shape: handlers turn `denied.error` into their normal failure response.
 */
const READ_ONLY_MESSAGE =
  "LiftRoster is in view-and-export mode. Ask the Owner to check the license in Settings.";
const LOCKED_MESSAGE = "Unlock LiftRoster to continue.";
const OWNER_MESSAGE = "Only the Owner can do this.";

const OWNER_ACTIONS = new Set(["diet.settings", "session.trainerPin", "diet.supplement", "settings.telemetry", "member.delete", "member.erase", "member.export", "payment.adjust", "payment.pendingCorrect",
  "settings.save", "trainer.membership", "whatsapp.relink", "backup.create", "backup.restore", "backup.configure", "backup.cloudUpload", "license.activate", "app.update",
  "report.exportPdf", "report.exportCsv", "session.staffPin", "member.import"]);
const LICENSE_EXCEPTIONS = new Set(["attendance.mark", "member.faceDescriptor", "backup.create", "backup.restore",
  "license.activate", "app.update", "settings.telemetry", "report.exportPdf", "report.exportCsv", "member.export", "receipt.export", "attendance.kioskEnter"]);
const AUTH_ACTIONS = new Set(["session.setupOwner", "session.unlock", "session.lock", "session.activity", "session.recoverOwner"]);
const KIOSK_ACTIONS = new Set(["attendance.kioskMark", "attendance.kioskClose"]);

function createWriteGuard({ isReadOnly, getRole = () => "owner", isKioskSender = () => false, canStaffDietExport = () => false } = {}) {
  if (typeof isReadOnly !== "function") {
    throw new Error("createWriteGuard requires an isReadOnly() function.");
  }
  return function guardWrite(action, event) {
    if (typeof action !== "string" || !action.trim()) {
      throw new Error("guardWrite(action) requires a non-empty action name.");
    }
    if (AUTH_ACTIONS.has(action)) return null;
    if (KIOSK_ACTIONS.has(action)) {
      return isKioskSender(event) ? null : { action, error: "This action is only available in the attendance kiosk." };
    }
    const role = getRole();
    if (!role) return { action, error: LOCKED_MESSAGE };
    if(action==="diet.export"){
      if(role==="owner")return null;
      if(!canStaffDietExport())return {action,error:OWNER_MESSAGE};
      return isReadOnly()?{action,error:READ_ONLY_MESSAGE}:null;
    }
    if (role !== "owner" && OWNER_ACTIONS.has(action)) return { action, error: OWNER_MESSAGE };
    if (!LICENSE_EXCEPTIONS.has(action) && isReadOnly()) return { action, error: READ_ONLY_MESSAGE };
    return null;
  };
}

module.exports = { READ_ONLY_MESSAGE, LOCKED_MESSAGE, KIOSK_ACTIONS, createWriteGuard };
