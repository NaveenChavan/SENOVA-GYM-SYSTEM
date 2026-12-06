export function clockMinutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isQuietHours(now, { start = "21:00", end = "08:00" } = {}) {
  const from = clockMinutes(start) ?? 21 * 60;
  const until = clockMinutes(end) ?? 8 * 60;
  const minute = now.getHours() * 60 + now.getMinutes();
  return from <= until ? minute >= from && minute < until : minute >= from || minute < until;
}
