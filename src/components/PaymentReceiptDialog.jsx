import { useRef, useState } from "react";
import { useUI } from "../context/UIContext";

export default function PaymentReceiptDialog({ no, onClose }) {
  const { showToast } = useUI();
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (saving.current || !window.electron) return;
    saving.current = true;
    setBusy(true);
    try {
      const result = await window.electron.ipcRenderer.invoke("save-payment-receipt", no);
      if (result.success) showToast("Receipt PDF saved.", "success");
      else if (!result.canceled) showToast(result.error, "error");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="payment-receipt-title" className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <div>
          <h3 id="payment-receipt-title" className="text-lg font-bold text-slate-900">Receipt #{no}</h3>
          <p className="text-sm text-slate-600">Payment recorded.</p>
        </div>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">Done</button>
          <button type="button" onClick={save} disabled={busy} className="rounded-lg bg-blue-700 px-3 py-2 text-sm text-white disabled:opacity-50">Save PDF</button>
        </div>
      </section>
    </div>
  );
}
