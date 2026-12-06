import { MESSAGE_TEMPLATE_KEYS } from "./messageTemplates.js";
import { clockMinutes } from "./quietHours.js";

export function isMessageTypeEnabled(type, switches = {}) {
  const template = type === "reminder_due_today" ? "reminder_due"
    : /^reminder_overdue(?:_[1-3])?$/.test(type) ? "reminder_overdue" : type;
  return MESSAGE_TEMPLATE_KEYS.includes(template) && switches?.[template] !== false;
}

export function validateMessagePreferences(input, previous = {}) {
  const start = Object.hasOwn(input, "whatsappQuietStart") ? input.whatsappQuietStart : previous.whatsappQuietStart ?? "21:00";
  const end = Object.hasOwn(input, "whatsappQuietEnd") ? input.whatsappQuietEnd : previous.whatsappQuietEnd ?? "08:00";
  if (clockMinutes(start) === null || clockMinutes(end) === null || start === end) {
    throw new Error("Choose two valid and different quiet-hour times.");
  }
  if (Object.hasOwn(input, "whatsappTemplateEnabled")) {
    const values = input.whatsappTemplateEnabled;
    if (!values || typeof values !== "object" || Array.isArray(values)
        || Object.entries(values).some(([key, enabled]) => !MESSAGE_TEMPLATE_KEYS.includes(key) || typeof enabled !== "boolean")) {
      throw new Error("Choose on or off for each message type.");
    }
  }
}
