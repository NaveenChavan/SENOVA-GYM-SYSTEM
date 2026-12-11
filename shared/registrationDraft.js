export function validateRegistrationChoices(draft, plans) {
  if (!plans.some(({ name }) => name === draft.plan)) return "Choose a membership plan.";
  const amount = Number(draft.amountPaid);
  if (!String(draft.amountPaid ?? "").trim() || !Number.isFinite(amount) || amount < 0) {
    return "Enter the amount received. Enter 0 if no payment was collected.";
  }
  if (amount > 0 && !draft.paymentMode) return "Choose the payment method used.";
  return null;
}
