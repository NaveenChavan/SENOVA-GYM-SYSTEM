import { formatDate } from "../utils/displayFormat";
import { useEffect, useRef, useState } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import { localDateStr } from "../../shared/dates.js";
import { MEASUREMENT_FIELDS } from "../../shared/progress.js";

const inputClass = "mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm";

export default function MemberProgress({ memberId, owner }) {
  const { showToast } = useUI();
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const [month, setMonth] = useState(() => localDateStr().slice(0, 7));
  const [draft, setDraft] = useState(null);
  const [card, setCard] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    let active = true;
    setError("");
    setCard(null);
    ipc.invoke("get-member-progress", { memberId, month }).then((result) => {
      if (!active) return;
      if (result.success) setCard(result.data);
      else setError(result.error);
    }).catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [memberId, month, revision]);

  async function submit(channel, payload) {
    if (pending.current || !window.electron) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await window.electron.ipcRenderer.invoke(channel, { ...payload, memberId });
      if (result.success) {
        if (channel === "add-member-measurement") {
          setMonth(payload.takenOn.slice(0, 7));
          setRevision((value) => value + 1);
          setDraft(null);
          showToast("Measurement recorded.", "success");
        } else showToast("Progress card saved.", "success");
      } else if (!result.canceled) showToast(result.error, "error");
    } catch (failure) {
      showToast(failure.message, "error");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const measured = card?.measurements || [];
  const weights = measured.filter(({ weightKg }) => weightKg != null);
  const maxWeight = weights.reduce((max, { weightKg }) => Math.max(max, weightKg), 0);
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">Member progress</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">Month
            <input type="month" value={month} max={localDateStr().slice(0, 7)} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }}
              disabled={busy} className={inputClass} />
          </label>
          {!readOnly && <button type="button" disabled={busy} className="rounded-lg border border-slate-200 p-2 text-sm"
            onClick={() => setDraft({ takenOn: localDateStr() })}>Add measurement</button>}
          {owner && <button type="button" disabled={busy || !measured.length} className="rounded-lg bg-blue-700 p-2 text-sm text-white disabled:opacity-50"
            onClick={() => void submit("save-progress-card", { month })}>Save monthly PDF</button>}
        </div>
      </div>
      {draft && <form className="space-y-3 rounded-lg border border-slate-200 p-3" onSubmit={(e) => {
        e.preventDefault();
        void submit("add-member-measurement", draft);
      }}>
        <fieldset disabled={busy || readOnly} className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Measurement date
            <input required type="date" value={draft.takenOn} max={localDateStr()} onChange={(e) => update("takenOn", e.target.value)} className={inputClass} />
          </label>
          {MEASUREMENT_FIELDS.map(([key, label]) => (
            <label key={key} className="text-sm">{label}
              <input type="number" min="0.01" step="any" max={key === "bodyFatPct" ? 100 : undefined}
                value={draft[key] ?? ""} onChange={(e) => update(key, e.target.value)} className={inputClass} />
            </label>
          ))}
          <label className="text-sm sm:col-span-3">Notes
            <textarea maxLength={500} value={draft.notes || ""} onChange={(e) => update("notes", e.target.value)} className={inputClass} />
          </label>
        </fieldset>
        <div className="flex gap-3">
          <button type="submit" disabled={busy || readOnly} className="text-sm font-bold text-blue-700">Save measurement</button>
          <button type="button" disabled={busy} onClick={() => setDraft(null)} className="text-sm text-slate-600">Cancel</button>
        </div>
      </form>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!error && !card && <p role="status" className="text-sm text-slate-600">Loading measurements…</p>}
      {card && !measured.length && <p className="text-sm text-slate-600">No measurements for this month.</p>}
      {weights.length > 0 && <figure className="space-y-2">
        <figcaption className="text-sm font-semibold">Weight by measurement date</figcaption>
        {weights.map(({ id, takenOn, weightKg }) => <div key={id} className="grid grid-cols-[6rem_1fr_5rem] items-center gap-2 text-xs">
          <span>{takenOn}</span>
          <span aria-hidden="true" className="h-2 rounded bg-slate-100"><span className="block h-2 rounded bg-blue-600"
            style={{ width: `${(weightKg / maxWeight) * 100}%` }} /></span>
          <span>{weightKg} kg</span>
        </div>)}
      </figure>}
      {measured.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="text-xs text-slate-600"><th>Date</th>
            {MEASUREMENT_FIELDS.map(([key, label]) => <th key={key}>{label}</th>)}<th>Notes</th></tr></thead>
          <tbody>{measured.map((row) => <tr key={row.id} className="border-t border-slate-100">
            <td className="py-2 pr-3">{formatDate(row.takenOn)}</td>
            {MEASUREMENT_FIELDS.map(([key]) => <td key={key}>{row[key] ?? "—"}</td>)}
            <td className="break-words">{row.notes}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  );
}
