import { formatDate } from "../utils/displayFormat";
import { useCallback, useEffect, useRef, useState } from "react";
import { useUI } from "../context/UIContext";
import useGymStore from "../store/gymStore";

const empty = { name: "", phone: "", source: "", nextFollowUp: "", status: "new", notes: "" };
const statusLabel = { new: "New", contacted: "Contacted", closed: "Closed", converted: "Converted" };
const inputClass = "mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm";
const actionClass = "text-sm font-semibold text-blue-700 disabled:opacity-50";

export default function EnquiriesPage({ onConvert }) {
  const { showToast } = useUI();
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const result = await window.electron?.ipcRenderer.invoke("get-enquiries");
      if (result?.success) setRows(result.data);
      else throw new Error(result?.error || "Could not load enquiries.");
    } catch (err) {
      showToast(err.message, "error");
      setRows((current) => current || []);
    }
  }, [showToast]);

  useEffect(() => { void refresh(); }, [refresh]);

  const update = (key, value) => setEditing((current) => ({ ...current, [key]: value }));

  async function save(event) {
    event.preventDefault();
    if (saving.current || !window.electron) return;
    saving.current = true;
    setBusy(true);
    try {
      const result = await window.electron.ipcRenderer.invoke("save-enquiry", editing);
      if (!result.success) throw new Error(result.error);
      setEditing(null);
      showToast("Enquiry saved.", "success");
      await refresh();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="flex items-center justify-between">
        <div className="workspace-page-title"><h2>Enquiries</h2><p>Track prospective members and their next follow-up.</p></div>
        {(rows?.length > 0 || editing) && <button type="button" onClick={() => setEditing({ ...empty })} disabled={readOnly || busy}
          className="desk-button desk-primary">New enquiry</button>}
      </div>
      {editing && <form onSubmit={save} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="font-semibold">{editing.id ? "Edit enquiry" : "New enquiry"}</h3>
        <fieldset disabled={readOnly || busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">Name<input required maxLength={80} value={editing.name}
            onChange={(e) => update("name", e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Mobile number<input required type="tel" value={editing.phone}
            onChange={(e) => update("phone", e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Source<input maxLength={80} value={editing.source || ""}
            onChange={(e) => update("source", e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Next follow-up<input type="date" value={editing.nextFollowUp || ""}
            onChange={(e) => update("nextFollowUp", e.target.value)} className={inputClass} /></label>
          <label className="text-sm">Status<select value={editing.status}
            onChange={(e) => update("status", e.target.value)} className={inputClass}>
            {["new", "contacted", "closed"].map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}
          </select></label>
          <label className="text-sm sm:col-span-2 lg:col-span-3">Notes<textarea maxLength={500} value={editing.notes || ""}
            onChange={(e) => update("notes", e.target.value)} className={inputClass} /></label>
        </fieldset>
        <div className="flex gap-3">
          <button type="submit" className={actionClass} disabled={readOnly || busy}>Save enquiry</button>
          <button type="button" className="text-sm text-slate-600" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
        </div>
      </form>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4">
        {rows?.length ? (
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs text-slate-600"><th>Name</th><th>Mobile number</th><th>Status</th><th>Next follow-up</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((row) => <tr key={row.id} className="border-t border-slate-100">
                <td className="py-3 font-semibold">{row.name}</td>
                <td className="pr-3">{row.phone}</td>
                <td className="pr-3">{statusLabel[row.status]}</td>
                <td className="whitespace-nowrap pr-3">{formatDate(row.nextFollowUp)}</td>
                <td>
                  {row.status !== "converted" && <div className="flex gap-3">
                    <button type="button" className={actionClass} disabled={readOnly || busy} onClick={() => setEditing(row)}>Edit</button>
                    {row.status !== "closed" && <button type="button" className={actionClass} disabled={readOnly || busy}
                      onClick={() => onConvert(row)}>Convert to member</button>}
                  </div>}
                </td>
              </tr>)}
            </tbody>
          </table>
        ) : (
          <div className="ui-empty">
            <p role="status">{rows ? "Add an enquiry to keep track of a prospective member." : "Loading enquiries…"}</p>
            {rows && !editing && <button type="button" className="desk-button desk-primary" onClick={() => setEditing({ ...empty })} disabled={readOnly || busy}>New enquiry</button>}
          </div>
        )}
      </div>
    </section>
  );
}
