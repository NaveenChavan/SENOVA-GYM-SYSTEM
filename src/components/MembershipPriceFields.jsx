import { planPrice } from "../../shared/plans.js";
import { formatMoney } from "../utils/displayFormat";

export default function MembershipPriceFields({ prefix, draft, plans, training, update, charge }) {
  if (!draft.plan) return null;
  const base = planPrice(plans, draft.plan);
  const extra = training.find((option) => option.name === draft.trainingPlan)?.price ?? 0;
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
      <p>{base > 0
        ? <>Plan price <strong>{formatMoney(base)}</strong>{extra > 0 && <> + {formatMoney(extra)} personal training</>}</>
        : "No price set for this plan. Set it in Plans."}</p>
      <div className={training.length ? "grid gap-3 sm:grid-cols-2" : undefined}>
        {training.length > 0 && <label className="block" htmlFor={`${prefix}-training-plan`}>
          Personal training fee
          <select className="mt-1 w-full" id={`${prefix}-training-plan`} value={draft.trainingPlan}
            onChange={(event) => {
              const selected = training.find(({ name }) => name === event.target.value);
              const total = base + (selected?.price ?? 0);
              update({ trainingPlan: event.target.value, charge: "", amountPaid: total ? String(total) : "" });
            }}>
            <option value="">No extra fee</option>
            {training.map(({ name, price }, index) => <option key={index} value={name}>{name} · {formatMoney(price)}</option>)}
          </select>
        </label>}
        <label className="block" htmlFor={`${prefix}-charge`}>Custom price charged (optional)
          <input type="number" min="0" step="0.01" className="mt-1 w-full" id={`${prefix}-charge`}
            placeholder={formatMoney(base + extra)} value={draft.charge} onChange={(event) => {
              const value = event.target.value;
              update({ charge: value, amountPaid: value || (base + extra ? String(base + extra) : "") });
            }} />
        </label>
      </div>
      {draft.charge !== "" && charge !== null && <p>Price charged <strong>{formatMoney(charge)}</strong></p>}
      {(draft.charge !== "" || (draft.amountPaid !== "" && Number(draft.amountPaid) !== base + extra)) &&
        <button type="button" className="text-blue-700 underline" onClick={() =>
          update({ charge: "", amountPaid: base + extra > 0 ? String(base + extra) : "" })}>
          Reset to plan price
        </button>}
    </div>
  );
}
