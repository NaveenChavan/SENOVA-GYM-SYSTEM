import { daysBetween, daysRemaining, isDateStr, memberStatus } from "../../shared/dates.js";

export function membersNeedingAttention(members, today) {
  return members.flatMap((member) => {
    const status = memberStatus(member, today);
    const days = daysRemaining(member.expiryDate, today);
    const expiry = status === "Expired" && days >= -7 ? "expired"
      : status === "Active" && days !== null && days <= 7 ? "expiring" : null;
    const hasDues = Number(member.amountPending) > 0;
    return expiry || hasDues ? [{ member, expiry, hasDues, days }] : [];
  }).sort((left, right) => {
    const order = (left.expiry ? left.days : 8) - (right.expiry ? right.days : 8);
    return order || (left.member.name || "").localeCompare(right.member.name || "");
  });
}

export function membershipRemaining(member, today) {
  const start = member.cycleStart || member.joinDate;
  if (member.status === "Frozen" || !isDateStr(start) || !isDateStr(member.expiryDate) || start > member.expiryDate) return null;
  const total = daysBetween(start, member.expiryDate) + 1;
  const left = daysBetween(today, member.expiryDate) + 1;
  return Math.round(100 * Math.max(0, Math.min(total, left)) / total);
}
