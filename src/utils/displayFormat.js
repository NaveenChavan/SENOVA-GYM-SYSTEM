import { localAttendanceTime } from "../../shared/attendanceHours.js";
import { addDays, isDateStr, localDateStr } from "../../shared/dates.js";

const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
const wholeRupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const rupeesWithPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export function formatDate(value) {
  if (!isDateStr(value) || addDays(value, 0) !== value) return "—";
  return shortDate.format(new Date(value + "T00:00:00Z"));
}

export function formatMonth(value) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return "—";
  return shortMonth.format(new Date(value + "-01T00:00:00Z"));
}

export function formatTime(value) {
  const clock = localAttendanceTime(value);
  if (!clock) return "—";
  const [hours, minutes] = clock.split(":");
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "am" : "pm"}`;
}

export function formatDateTime(value, clock) {
  const date = isDateStr(value) ? formatDate(value) : formatInstantDate(value);
  if (date === "—") return date;
  const time = formatTime(clock ?? value);
  return time === "—" ? date : `${date}, ${time}`;
}

function formatInstantDate(value) {
  if (typeof value !== "string" || !localAttendanceTime(value)) return "—";
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? "—" : formatDate(localDateStr(instant));
}

export function formatMoney(value) {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  const rounded = Number(amount.toFixed(2));
  return (Number.isInteger(rounded) ? wholeRupees : rupeesWithPaise).format(rounded);
}
