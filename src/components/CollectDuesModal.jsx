import { outstandingFor } from "../../shared/membershipPricing.js";
import { formatMoney } from "../utils/displayFormat";
import React, { useState, useEffect, useRef } from "react";
import { useUI } from "../context/UIContext";
import PaymentUpiQr from "./PaymentUpiQr";
import PaymentReceiptDialog from "./PaymentReceiptDialog";
const windowElectron = window.electron || null;

const PAYMENT_MODES = ["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"];

/**
 * Collect Dues modal, shared by MembersList (row menu) and MemberProfilePage.
 * Sends "record-payment"; the main process adds a 'dues' payment row and
 * reduces the member's pending amount (never below 0).
 * Mounted only while open, so it is the single listener on its response channel.
 */
const CollectDuesModal = ({ member, onClose, onDone }) => {
  const { showToast } = useUI();
  const balance = Number(member.amountPending) || 0;
  const [amount, setAmount] = useState(balance ? String(balance) : "");
  const [mode, setMode] = useState("Cash");
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (!windowElectron) return;
    const handleResponse = (_e, arg) => {
      pendingRef.current = false;
      setBusy(false);
      if (arg.success) {
        showToast(
          arg.remaining > 0 ? `Payment recorded. ${formatMoney(arg.remaining)} still pending.` : "Payment recorded. Dues cleared.",
          "success",
        );
        if (arg.receipt) setReceipt(arg.receipt);
        else onDone();
      } else {
        showToast(arg.error || "Could not record payment.", "error");
      }
    };
    windowElectron.ipcRenderer.on("record-payment-response", handleResponse);
    return () => windowElectron.ipcRenderer.removeListener("record-payment-response", handleResponse);
  }, [showToast, onDone]);

  const handleSubmit = () => {
    if (pendingRef.current) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return showToast("Enter an amount greater than zero.", "error");
    if (!windowElectron) return;
    pendingRef.current = true;
    setBusy(true);
    windowElectron.ipcRenderer.send("record-payment", { memberId: member.id, amount: value, mode });
  };

  if (receipt) return <PaymentReceiptDialog no={receipt} onClose={onDone} />;
  return (
    <div className="fixed inset-0 ui-scrim flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md max-h-[90vh] overflow-auto mx-4 p-6 space-y-5">
        <div className="flex justify-between items-center">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Collect dues</h3>
            <p className="text-xs text-slate-400 font-semibold mt-0.5">
              {member.name} • {member.phone}
            </p>
          </div>
          <button onClick={onClose} disabled={busy} className="text-slate-400 hover:text-slate-600 text-lg font-bold">
            ✕
          </button>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-bold text-rose-600">
          Pending balance: <span className="font-bold">{formatMoney(member.amountPending || 0)}</span>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="dues-received" className="text-sm text-slate-600 block mb-1.5 font-semibold">Amount received (₹)</label>
            <input
              id="dues-received"
              type="number"
              min="0" step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
            />
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
              <span>Outstanding after payment {formatMoney(outstandingFor(balance, amount))}</span>
              {Number(amount) !== balance && <button type="button" className="text-blue-700 underline"
                onClick={() => setAmount(String(balance))}>Reset to pending balance</button>}
            </div>
          </div>
          <div>
            <label htmlFor="dues-mode" className="text-sm text-slate-600 block mb-1.5 font-semibold">Payment method</label>
            <select
              id="dues-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>

        <PaymentUpiQr mode={mode} amount={amount} note="Membership dues" />
        <div className="flex gap-3 pt-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="desk-button flex-1"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="desk-button desk-primary flex-1"
          >
            Record payment received
          </button>
        </div>
      </div>
    </div>
  );
};

export default CollectDuesModal;
