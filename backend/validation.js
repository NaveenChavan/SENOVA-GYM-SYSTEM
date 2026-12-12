/**
 * Server-side input validation for member / trainer IPC payloads. Mirrors the
 * renderer rules (name, 10-digit phone) and adds the checks the renderer
 * cannot enforce on its own (finite non-negative amounts, age 0-100, dates).
 * Each validator returns { error } or { value } with cleaned values.
 */
const { outstandingFor } = require("../shared/membershipPricing.js");
const { parseAmount } = require("../shared/money.js");
const { addDays, isDateStr } = require("../shared/dates.js");
const { indianMobileDigits } = require("../shared/phone.js");

const NAME_RE = /^[A-Za-z][A-Za-z\s.-]*$/;
const MAX_PHOTO_CHARS = 6_000_000; // ~4.5 MB of image data as base64
const MEMBER_STATUSES = ["Active", "Frozen"];
const SPECIALIZATIONS = ["Bodybuilding", "Powerlifting", "Weightlifting", "General Fitness & Fat Loss"];

function cleanName(raw) {
  const name = String(raw ?? "").trim();
  if (!name) return { error: "Name is required." };
  if (name.length > 80) return { error: "Name is too long." };
  if (!NAME_RE.test(name)) return { error: "Name must contain only letters, spaces, dots or hyphens." };
  return { value: name };
}

function cleanPhone(raw) {
  const phone = indianMobileDigits(raw);
  if (!phone) return { error: "Enter a valid Indian mobile number with 10 digits." };
  return { value: phone };
}

function cleanAge(raw) {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  const age = Number(raw);
  if (!Number.isInteger(age) || age < 5 || age > 100) return { error: "Age must be a whole number from 5 to 100." };
  return { value: age };
}

function cleanDate(raw, label, required) {
  if (raw === undefined || raw === null || raw === "") {
    return required ? { error: `${label} is required.` } : { value: null };
  }
  return isDateStr(raw) ? { value: raw } : { error: `${label} is not a valid date.` };
}

function cleanText(raw, label, max, required = false) {
  const text = String(raw ?? "").trim();
  if (!text) return required ? { error: `${label} is required.` } : { value: "" };
  if (text.length > max) return { error: `${label} is too long.` };
  return { value: text };
}

/** Runs [key, result] pairs; returns the first error or the collected values. */
function collect(entries) {
  const value = {};
  for (const [key, result] of entries) {
    if (result.error) return { error: result.error };
    value[key] = result.value;
  }
  return { value };
}

function cleanAmount(raw, label) {
  const amount = parseAmount(raw);
  return amount === null ? { error: `${label} must be zero or a positive number.` } : { value: amount };
}

function membershipAmounts(data) {
  const paid = cleanAmount(data.amountPaid, "Amount paid");
  if (data.cycleCharge === undefined) {
    return [["amountPaid", paid], ["amountPending", cleanAmount(data.amountPending, "Amount pending")]];
  }
  const charge = cleanAmount(data.cycleCharge, "Price charged");
  return [
    ["amountPaid", paid],
    ["cycleCharge", charge],
    ["amountPending", { value: outstandingFor(charge.value, paid.value) }],
  ];
}

function cleanPhoto(raw) {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  if (typeof raw !== "string" || !raw.startsWith("data:image/") || raw.length > MAX_PHOTO_CHARS) {
    return { error: "Photo is not a valid image or is too large." };
  }
  return { value: raw };
}

function cleanTrainerId(raw) {
  const id = String(raw ?? "None");
  return id === "None" || /^\d+$/.test(id) ? { value: id } : { error: "Invalid trainer." };
}

/** add-member / update-member payload. `isNew` makes dates and plan required. */
function validateMemberInput(data, { isNew }) {
  const d = data || {};
  const checks = [
    ["name", cleanName(d.name)],
    ["phone", cleanPhone(d.phone)],
    ["age", cleanAge(d.age)],
    ["sex", cleanText(d.sex, "Sex", 20)],
    ["plan", cleanText(d.plan, "Plan", 100, isNew)],
    ["paymentMode", cleanText(d.paymentMode, "Payment mode", 30)],
    ["joinDate", cleanDate(d.joinDate, "Joining date", isNew)],
    ["expiryDate", cleanDate(d.expiryDate, "Expiry date", isNew)],
    ["assignedTrainerId", cleanTrainerId(d.assignedTrainerId)],
    ["photo", cleanPhoto(d.photo)],
  ];
  if (isNew) {
    checks.push(...membershipAmounts(d));
  } else {
    if (d.status != null) {
      checks.push(["status", MEMBER_STATUSES.includes(d.status) ? { value: d.status } : { error: "Invalid status." }]);
    }
  }
  return collect(checks);
}

/** Renewal payload: id, plan, amounts and expiry date. */
function validateRenewalInput(data) {
  const d = data || {};
  return collect([
    ["plan", cleanText(d.plan, "Plan", 100, true)],
    ["paymentMode", cleanText(d.paymentMode, "Payment mode", 30)],
    ...membershipAmounts(d),
    ["expiryDate", cleanDate(d.expiryDate, "Expiry date", true)],
    ["startDate", cleanDate(d.startDate, "Start date", false)],
    ["notes", cleanText(d.notes, "Notes", 300)],
  ]);
}

function validateTrainerInput(data) {
  const d = data || {};
  const specialization = SPECIALIZATIONS.includes(d.specialization)
    ? { value: d.specialization }
    : { error: "Invalid specialization selected." };
  return collect([
    ["name", cleanName(d.name)],
    ["phone", cleanPhone(d.phone)],
    ["specialization", specialization],
  ]);
}

function validateEnquiryInput(data) {
  const { name, phone, source, notes, nextFollowUp, status = "new" } = data || {};
  if (!["new", "contacted", "closed"].includes(status)) return { error: "Choose a valid enquiry status." };
  const followUp = cleanDate(nextFollowUp, "Follow-up date", false);
  if (followUp.value && addDays(followUp.value, 0) !== followUp.value) return { error: "Enter a valid follow-up date." };
  return collect([
    ["name", cleanName(name)], ["phone", cleanPhone(phone)], ["source", cleanText(source, "Source", 80)],
    ["notes", cleanText(notes, "Notes", 500)], ["nextFollowUp", followUp], ["status", { value: status }],
  ]);
}

module.exports = { validateMemberInput, validateRenewalInput, validateTrainerInput, validateEnquiryInput, SPECIALIZATIONS };
