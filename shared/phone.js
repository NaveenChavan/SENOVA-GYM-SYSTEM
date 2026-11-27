/** Phone helpers shared by the renderer and the main process. */

/**
 * Normalises an Indian mobile number to WhatsApp's "91XXXXXXXXXX" form.
 *  - 10 digits            -> "91" + digits  (including numbers that start with 91)
 *  - 12 digits, start 91  -> as is
 * Spaces, dashes, dots, brackets and a leading "+" are stripped first.
 * Anything else (11 digits, 0-prefixed, letters, empty) returns null.
 */
export function normalizeIndianPhone(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim();
  if (!/^\+?[\d\s\-.()]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  return null;
}

/** WhatsApp chat id for a normalised number, or null when the number is invalid. */
export function toChatId(input) {
  const normalized = normalizeIndianPhone(input);
  return normalized ? `${normalized}@c.us` : null;
}
