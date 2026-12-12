import { formatMoney } from "../utils/displayFormat";
import { useRef, useState } from "react";
import { useUI } from "../context/UIContext";

export default function BalanceCorrectionModal({ kind, member, onClose, onDone }) {
  const { showToast } = useUI();
  const collected = kind === "collected";
  const [amount, setAmount] = useState(collected ? "" : String(member.amountPending ?? 0));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const title = collected ? "Correct collected amount" : "Waive or correct pending";
  const fieldClass = "block w-full mt-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900";

  async function submit(event) {
    event.preventDefault();
    if (submitting.current || !window.electron) return;
    submitting.current = true;
    setBusy(true);
    try {
      const response = await window.electron.ipcRenderer.invoke(collected ? "correct-collected" : "correct-pending", {
        memberId: member.id,
        reason,
        [collected ? "amount" : "pending"]: amount,
      });
      if (!response?.success) throw new Error(response?.error || "Could not save the correction.");
      showToast("Correction saved.", "success");
      onDone();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 ui-scrim flex items-center justify-center z-50">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-md mx-4 p-6 space-y-4" role="dialog" aria-modal="true" aria-label={title}>
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-600">
          {collected ? `Recorded collection ${formatMoney(member.amountPaid ?? 0)}. Enter a signed change.` : `Pending balance ${formatMoney(member.amountPending ?? 0)}. Enter 0 to waive it in full.`}
        </p>
        <label className="block text-xs font-bold text-slate-600">
          {collected ? "Change in collected amount (₹)" : "New pending balance (₹)"}
          <input className={fieldClass} type="number" step="0.01" min={collected ? undefined : 0} value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </label>
        <label className="block text-xs font-bold text-slate-600">
          Reason
          <textarea className={fieldClass} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} required />
        </label>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">Cancel</button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold disabled:opacity-60">Save correction</button>
        </div>
      </form>
    </div>
  );
}
