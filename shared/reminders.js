/**
 * Expiry-reminder policy and message text. Pure: no database, no clock.
 *
 * Stages per expiry cycle:
 *   upcoming   2 days before expiry          (once)
 *   due_today  on the expiry date            (once)
 *   overdue_1..overdue_3  after expiry, at least OVERDUE_REPEAT_DAYS apart,
 *                         and never later than OVERDUE_MAX_DAYS_AFTER_EXPIRY.
 * A renewal changes expiryDate, which starts a new cycle.
 */
import { daysBetween } from "./dates.js";

export const UPCOMING_DAYS_BEFORE = 2;
export const OVERDUE_MAX_REMINDERS = 3;
export const OVERDUE_REPEAT_DAYS = 3;
export const OVERDUE_MAX_DAYS_AFTER_EXPIRY = 30;
export const OVERDUE_STAGES = Array.from({ length: OVERDUE_MAX_REMINDERS }, (_, i) => `overdue_${i + 1}`);

/**
 * Picks the next reminder stage that is due, or null.
 * @param {string} expiryDate  YYYY-MM-DD
 * @param {string} today       YYYY-MM-DD (local)
 * @param {Object<string,string>} sent  stage -> local date (YYYY-MM-DD) it was sent/queued
 */
export function selectReminderStage({ expiryDate, today, sent = {} }) {
  if (!expiryDate) return null;
  const diff = daysBetween(today, expiryDate); // expiry - today
  if (diff === UPCOMING_DAYS_BEFORE) return sent.upcoming ? null : "upcoming";
  if (diff === 0) return sent.due_today ? null : "due_today";
  if (diff > 0) return null;

  if (-diff > OVERDUE_MAX_DAYS_AFTER_EXPIRY) return null;
  const nextIndex = OVERDUE_STAGES.findIndex((stage) => !sent[stage]);
  if (nextIndex === -1) return null; // already sent the maximum
  if (nextIndex === 0) return OVERDUE_STAGES[0];
  const previousSentOn = sent[OVERDUE_STAGES[nextIndex - 1]];
  return daysBetween(previousSentOn, today) >= OVERDUE_REPEAT_DAYS ? OVERDUE_STAGES[nextIndex] : null;
}

/**
 * Chooses which due reminders to enqueue now: oldest expiry first, at most
 * `slots` of them. The rest stay unmarked and are picked up on a later scan,
 * so a long gap (app closed for days) never produces a burst.
 */
export function planReminderBatch(candidates, slots) {
  if (!(slots > 0)) return [];
  return [...candidates]
    .sort((a, b) => (a.member.expiryDate < b.member.expiryDate ? -1 : a.member.expiryDate > b.member.expiryDate ? 1 : a.member.id - b.member.id))
    .slice(0, slots);
}

/** Clamp the owner-configured daily limit to a sane range. */
export const DEFAULT_DAILY_CAP = 150;
export function resolveDailyCap(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DAILY_CAP;
  return Math.min(n, 500);
}

// ─── Message text ────────────────────────────────────────────

export function buildReminderMessage(stage, member, gymName, gymPhone) {
  const displayGymName = gymName || "Your Gym";
  const contactLine = gymPhone ? `\n*Contact us:* ${gymPhone}` : "";
  const firstName = (member.name || "").split(" ")[0] || member.name;

  if (stage === "upcoming") {
    return `*Membership Expiring Soon*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* is due to expire in 2 days, on *${member.expiryDate}*.\n\nRenew now to avoid any break in your fitness routine.${contactLine}\n\nRegards,\n${displayGymName}`;
  }
  if (stage === "due_today") {
    return `*Membership Expiring Today*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* expires today (*${member.expiryDate}*).\n\nRenew now to avoid any break in your fitness routine.${contactLine}\n\nRegards,\n${displayGymName}`;
  }
  return `*Membership Expired*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* expired on *${member.expiryDate}*. Your access is currently on hold.\n\nPlease renew and clear any pending dues at the earliest to resume your fitness routine without interruption.${contactLine}\n\nRegards,\n${displayGymName}`;
}

/** Registration bill (type "bill") or pending-dues reminder (type "reminder"). */
export function buildBillMessage(data, issuedOn) {
  const { name, plan, amountPaid, amountPending, expiryDate, gymName, gymPhone, type } = data;
  const displayGymName = (gymName || "Your Gym").toUpperCase();
  const contactLine = gymPhone ? `📞 Contact: ${gymPhone}\n` : "";

  if (type === "reminder") {
    return `🏋 *${displayGymName}*\n*PAYMENT REMINDER*\n———————————————\n\nDear *${name}*,\n\nThis is a reminder that your membership has a pending balance.\n\n🧾 *Bill Summary*\n• Plan: ${plan}\n• Amount Due: ₹${amountPending}\n• Membership Expiry: ${expiryDate}\n\nKindly clear the outstanding amount at the front desk at your earliest convenience.\n\n${contactLine}———————————————\n_This is an automated message from ${displayGymName}. Thank you for being a valued member._`;
  }
  return `🏋 *${displayGymName}*\n*MEMBERSHIP INVOICE*\n———————————————\n\nDear *${name}*,\n\nWelcome aboard! Your registration is confirmed. Here are your billing details:\n\n🧾 *Bill Summary*\n• Plan: ${plan}\n• Amount Paid: ₹${amountPaid}${Number(amountPending) > 0 ? `\n• Amount Pending: ₹${amountPending}` : ""}\n• Valid Till: ${expiryDate}\n• Issued On: ${issuedOn}\n\n${contactLine}———————————————\n_Thank you for choosing ${displayGymName}. We look forward to helping you reach your fitness goals!_`;
}

export function buildChurnMessage(memberName, gymName) {
  const firstName = memberName.trim().split(/\s+/)[0];
  return `Hi ${firstName}, this is ${gymName || "your gym"}. We’d be happy to help you plan your next visit. Reply if you’d like a hand getting back into your routine.`;
}
