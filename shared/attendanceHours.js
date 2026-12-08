const CLOCK = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?:\s*(AM|PM))?$/i;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function localAttendanceTime(value) {
  if (typeof value !== "string") return null;
  const clock = CLOCK.exec(value.trim());
  if (clock) {
    const hour = Number(clock[1]);
    const period = clock[3]?.toUpperCase();
    if (period ? hour < 1 || hour > 12 : hour > 23) return null;
    const localHour = period ? hour % 12 + (period === "PM" ? 12 : 0) : hour;
    return `${String(localHour).padStart(2, "0")}:${clock[2]}`;
  }
  if (!INSTANT.test(value)) return null;
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return null;
  return `${String(instant.getHours()).padStart(2, "0")}:${String(instant.getMinutes()).padStart(2, "0")}`;
}

export function summarizeAttendanceHours(rows) {
  const counts = Array(24).fill(0);
  let unknown = 0;
  for (const { checkInTime, count = 1 } of rows) {
    const clock = localAttendanceTime(checkInTime);
    if (clock) counts[Number(clock.slice(0, 2))] += count;
    else unknown += count;
  }
  const largest = Math.max(...counts);
  const peakHours = largest ? counts.flatMap((count, hour) => count === largest ? [hour] : []) : [];
  return { counts, unknown, peakHours };
}
