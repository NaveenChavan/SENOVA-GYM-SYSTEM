import { planPrice } from "./plans.js";
import { parseAmount } from "./money.js";

export function membershipCharge(plans, planName, trainingPrice, override) {
  if (override !== "") return parseAmount(override);
  return parseAmount(planPrice(plans, planName) + trainingPrice);
}

export function outstandingFor(charge, received) {
  return parseAmount(Math.max(0, (parseAmount(charge) ?? 0) - (parseAmount(received) ?? 0)));
}

export function pricedTrainingOptions(plans = []) {
  if (!Array.isArray(plans)) return [];
  return plans.flatMap((plan) => {
    const match = typeof plan === "string" && /^(.+?)\s*-\s*₹\s*([\d,]+(?:\.\d{1,2})?)\s*$/.exec(plan);
    const price = match ? parseAmount(match[2].replaceAll(",", "")) : null;
    return price > 0 ? [{ name: match[1].trim(), price }] : [];
  });
}
