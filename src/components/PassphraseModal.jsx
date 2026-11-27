import React, { useState } from "react";

const MIN_LENGTH = 8;

/**
 * Asks for a backup passphrase. `confirm` shows a second field (creating a
 * passphrase); without it the modal asks for an existing one (restoring).
 */
const PassphraseModal = ({ title, description, confirm = false, busy = false, onSubmit, onClose }) => {
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");

  const tooShort = passphrase.length < MIN_LENGTH;
  const mismatch = confirm && passphrase !== repeat;
  const canSubmit = !busy && !tooShort && !mismatch;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md mx-4 p-6 space-y-5">
        <div className="flex justify-between items-start">
          <div>
            <h3 className="text-lg font-black text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500 font-medium mt-1">{description}</p>
          </div>
          <button onClick={onClose} disabled={busy} className="text-slate-400 hover:text-slate-600 text-lg font-bold">
            ✕
          </button>
        </div>

        <div className="space-y-3">
          <input
            type="password"
            autoFocus
            placeholder={`Passphrase (at least ${MIN_LENGTH} characters)`}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold focus:outline-none focus:border-blue-600"
          />
          {confirm && (
            <input
              type="password"
              placeholder="Repeat passphrase"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold focus:outline-none focus:border-blue-600"
            />
          )}
          {confirm && (
            <p className="text-[11px] font-bold text-amber-600">
              If you forget this passphrase the backup cannot be opened. There is no reset.
            </p>
          )}
        </div>

        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 px-4 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-200 transition-all"
          >
            Cancel
          </button>
          <button
            onClick={() => onSubmit(passphrase)}
            disabled={!canSubmit}
            className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all"
          >
            {busy ? "Working…" : "Continue"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PassphraseModal;
