/**
 * Pure conversion of browser error events into the `renderer-error` payload
 * (A0-T4b). Shared by the renderer (src/main.jsx) and node:test; the main
 * process still owns the 5/min limit, the 4 KB cap and phone masking.
 */

function describeReason(value) {
  if (value instanceof Error) {
    return {
      message: value.message || value.name || "Unknown renderer error",
      stack: value.stack || "",
    };
  }
  if (typeof value === "string") return { message: value, stack: "" };
  if (value && typeof value === "object") {
    if (typeof value.message === "string" && value.message) {
      return { message: value.message, stack: typeof value.stack === "string" ? value.stack : "" };
    }
    try {
      return { message: JSON.stringify(value), stack: "" };
    } catch {
      return { message: String(value), stack: "" };
    }
  }
  return { message: String(value ?? "Unknown renderer error"), stack: "" };
}

/** Shapes a window "error" event (ErrorEvent-like) into { message, stack }. */
export function windowErrorPayload(event) {
  const base = describeReason(event?.error);
  const message = (typeof event?.message === "string" && event.message) || base.message;
  const location = [event?.filename, event?.lineno, event?.colno]
    .filter((part) => part !== undefined && part !== null && part !== "")
    .join(":");
  return {
    message: location ? `${message} (${location})` : message,
    stack: base.stack,
  };
}

/** Shapes a window "unhandledrejection" reason into { message, stack }. */
export function rejectionPayload(reason) {
  return describeReason(reason);
}
