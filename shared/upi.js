/** Validate the local address format without claiming the account was verified. */
export function normalizeUpiVpa(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return "";
  return value.length <= 128 && /^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/i.test(value) ? value : null;
}
