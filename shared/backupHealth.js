const RECENT_MS = 36 * 60 * 60 * 1000;

export function describeBackupHealth(status, now = Date.now()) {
  if (status?.result === "failed") return { tone: "red", text: "The last backup attempt failed." };
  const verifiedAt = Date.parse(status?.verifiedAt);
  if (status?.result !== "verified" || !Number.isFinite(verifiedAt)) return { tone: "red", text: "No verified local backup." };
  const age = now - verifiedAt;
  if (age < 0 || age >= RECENT_MS) return { tone: "amber", text: "Create a fresh verified backup." };
  return { tone: "green", text: "A local backup passed verification within the last 36 hours." };
}
