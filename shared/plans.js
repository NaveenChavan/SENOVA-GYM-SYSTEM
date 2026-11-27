/**
 * Membership plans are objects { name, days, price }. Older installs stored
 * plain strings in settings.gymPlans; normalizePlans() upgrades them without
 * touching the database (the object form is saved the next time the owner
 * saves Settings).
 *
 * Strings whose name is not one of the four old defaults get 30 days and
 * needsReview: true, so Settings can ask the owner to confirm the duration.
 */
const LEGACY_DAYS = { Monthly: 30, "3 Months": 90, "6 Months": 180, "1 Year": 365 };
export const DEFAULT_PLAN_DAYS = 30;
export const MAX_PLAN_DAYS = 3650;

export const DEFAULT_PLANS = [
  { name: "Monthly", days: 30, price: 0 },
  { name: "3 Months", days: 90, price: 0 },
  { name: "6 Months", days: 180, price: 0 },
  { name: "1 Year", days: 365, price: 0 },
];

function fromString(name) {
  const trimmed = name.trim();
  if (Object.hasOwn(LEGACY_DAYS, trimmed)) return { name: trimmed, days: LEGACY_DAYS[trimmed], price: 0 };
  return { name: trimmed, days: DEFAULT_PLAN_DAYS, price: 0, needsReview: true };
}

function fromObject(plan) {
  const days = Math.floor(Number(plan.days));
  const price = Number(plan.price);
  const validDays = Number.isFinite(days) && days >= 1 && days <= MAX_PLAN_DAYS;
  return {
    name: String(plan.name ?? "").trim(),
    days: validDays ? days : DEFAULT_PLAN_DAYS,
    price: Number.isFinite(price) && price >= 0 ? price : 0,
    ...(plan.needsReview || !validDays ? { needsReview: true } : {}),
  };
}

/** Accepts undefined, the old string array, the new object array, or a mix. */
export function normalizePlans(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_PLANS.map((p) => ({ ...p }));
  const seen = new Set();
  const plans = [];
  for (const entry of raw) {
    const plan = typeof entry === "string" ? fromString(entry) : entry && typeof entry === "object" ? fromObject(entry) : null;
    if (!plan || !plan.name || seen.has(plan.name)) continue;
    seen.add(plan.name);
    plans.push(plan);
  }
  return plans.length ? plans : DEFAULT_PLANS.map((p) => ({ ...p }));
}

export function planDays(plans, planName) {
  const plan = plans.find((p) => p.name === planName);
  return plan ? plan.days : DEFAULT_PLAN_DAYS;
}

export function planPrice(plans, planName) {
  const plan = plans.find((p) => p.name === planName);
  return plan ? plan.price : 0;
}

/** Validation for the Settings editor. Returns an error message or null. */
export function validatePlans(plans) {
  const names = new Set();
  for (const plan of plans) {
    const name = String(plan.name ?? "").trim();
    if (!name) return "Every plan needs a name.";
    if (names.has(name.toLowerCase())) return `Plan name "${name}" is used twice.`;
    names.add(name.toLowerCase());
    if (!Number.isInteger(plan.days) || plan.days < 1 || plan.days > MAX_PLAN_DAYS) {
      return `"${name}": days must be a whole number from 1 to ${MAX_PLAN_DAYS}.`;
    }
    if (!Number.isFinite(plan.price) || plan.price < 0) return `"${name}": price cannot be negative.`;
  }
  return plans.length ? null : "Keep at least one plan.";
}
