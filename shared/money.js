/** Money helpers shared by the renderer and the main process. */

/**
 * Parses a user-entered amount. Returns a finite, non-negative number
 * rounded to 2 decimals, or null when the value is not acceptable.
 * Empty / undefined input counts as 0.
 */
export function parseAmount(value) {
  if (value === undefined || value === null || value === "") return 0;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  const cents = Math.round(n * 100);
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}
