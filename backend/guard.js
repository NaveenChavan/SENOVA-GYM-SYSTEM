/**
 * One gate for every IPC handler that changes user data, money, settings or
 * the WhatsApp session (D-06).
 *
 * A0 applies the license/read-only part. A2 will pass `currentRole` in and
 * enforce owner-only actions here — handlers never do their own role checks.
 *
 * The caller decides what "read-only" means (main.js uses the license state).
 * Returning an object instead of throwing keeps the existing event.reply
 * shape: handlers turn `denied.error` into their normal failure response.
 */
const READ_ONLY_MESSAGE =
  "Your trial or subscription has ended, so SENOVA Gym is in view-and-export mode. Enter a license key in Settings to add members or send messages.";

function createWriteGuard({ isReadOnly } = {}) {
  if (typeof isReadOnly !== "function") {
    throw new Error("createWriteGuard requires an isReadOnly() function.");
  }
  return function guardWrite(action) {
    if (typeof action !== "string" || !action.trim()) {
      throw new Error("guardWrite(action) requires a non-empty action name.");
    }
    if (isReadOnly()) return { action, error: READ_ONLY_MESSAGE };
    return null;
  };
}

module.exports = { READ_ONLY_MESSAGE, createWriteGuard };
