/** Validate the local address format without claiming the account was verified. */
export function normalizeUpiVpa(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return "";
  return value.length <= 128 && /^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/i.test(value) ? value : null;
}

export function buildUpiPaymentUrl({ vpa, gymName = "SENOVA Gym", amount, note = "Membership payment" }) {
  const payee = normalizeUpiVpa(vpa);
  const entered = String(amount ?? "").trim();
  if (!payee || !/^\d+(?:\.\d{1,2})?$/.test(entered)) return null;
  const cents = Math.round(Number(entered) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  const params = new URLSearchParams({ pa: payee, pn: gymName, am: (cents / 100).toFixed(2), cu: "INR", tn: note });
  return `upi://pay?${params.toString().replaceAll("+", "%20")}`;
}
