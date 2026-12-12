import { useState } from "react";
import { useUI } from "../context/UIContext";

const fields = [
  ["name", "Member name", true], ["phone", "Mobile number", true], ["plan", "Plan", true],
  ["joinDate", "Joining date", true], ["expiryDate", "Expiry date"], ["age", "Age"], ["sex", "Sex"],
  ["amountPaid", "Amount already paid"], ["amountPending", "Amount pending"], ["paymentMode", "Payment method"],
];
const buttonClass = "rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold disabled:opacity-50";

function SharedNumbers({ rows }) {
  if (!rows?.length) return null;
  return <div className="space-y-1">
    <p className="font-semibold">Separate members on shared mobile numbers</p>
    <ul className="max-h-40 overflow-y-auto">
      {rows.map(({ name, phone }, index) => <li key={index}>{name} · {phone}</li>)}
    </ul>
  </div>;
}

export default function MemberImportWizard({ onClose, onImported }) {
  const { showConfirm } = useUI();
  const [file, setFile] = useState(null);
  const [mapping, setMapping] = useState({});
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function perform(channel, payload, onSuccess) {
    if (busy || !window.electron) return;
    setBusy(true);
    setError("");
    try {
      const reply = await window.electron.ipcRenderer.invoke(channel, payload);
      if (reply.success) onSuccess(reply);
      else if (!reply.canceled) setError(reply.error || "Could not complete this import step.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function choose() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setMapping({});
    void perform("choose-member-import", undefined, setFile);
  }

  function validate() {
    const columns = Object.fromEntries(Object.entries(mapping).filter(([, value]) => value !== "").map(([key, value]) => [key, Number(value)]));
    setPreview(null);
    void perform("preview-member-import", columns, setPreview);
  }

  function commit() {
    void perform("commit-member-import", undefined, (value) => {
      setResult(value);
      setPreview(null);
      onImported();
    });
  }

  async function undoImport() {
    const confirmed = await showConfirm("Undo this import and restart SENOVA? You can undo only while the database is unchanged since the import.");
    if (confirmed) void perform("restore-backup", { undoImport: result.snapshotName }, () => {
      setResult({ undone: true });
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center ui-scrim p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="import-members-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-auto rounded-2xl bg-white p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 id="import-members-title" className="text-lg font-bold text-slate-900">Import members</h3>
          <button type="button" className={buttonClass} onClick={onClose} disabled={busy}>Close</button>
        </div>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {result?.undone ? <p role="status">Import undone. SENOVA is restarting.</p> : result ? (
          <div className="rounded-xl bg-slate-50 p-3 text-sm text-emerald-900">
            <p>{result.imported} members imported. Automatic reminders are off for these members.</p>
            <SharedNumbers rows={result.shared} />
            <p className="mt-1 text-xs">Pre-import safety copy {result.snapshotName}</p>
            <button type="button" className={`${buttonClass} mt-3`} onClick={undoImport} disabled={busy}>Undo last import</button>
          </div>
        ) : (
          <>
            <button type="button" className={buttonClass} onClick={choose} disabled={busy}>Choose CSV or XLSX</button>
            {file && (
              <>
                <p className="text-sm text-slate-700">{file.filename} · {file.count} rows</p>
                <p className="text-xs text-slate-500">Use the first row for column names and enter text dates as YYYY-MM-DD.</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {fields.map(([field, title, required]) => (
                    <label key={field} className="text-xs text-slate-600 font-semibold">
                      {title}{required ? " (required)" : ""}
                      <select value={mapping[field] ?? ""} disabled={busy}
                        onChange={(event) => { setMapping({ ...mapping, [field]: event.target.value }); setPreview(null); }}
                        className="block mt-1 w-full rounded-lg border border-slate-200 bg-white p-2">
                        <option value="">{required ? "Select a column" : "Skip"}</option>
                        {file.headers.map((header, index) => <option key={index} value={String(index)}>{index + 1} · {header || "Unnamed"}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <button type="button" className={buttonClass} onClick={validate} disabled={busy}>Preview import</button>
              </>
            )}
            {preview && (
              <div className="space-y-3 rounded-xl bg-slate-50 p-3 text-sm">
                <p>{preview.ready} eligible · {preview.errors.length} excluded</p>
                <SharedNumbers rows={preview.shared} />
                {preview.errors.length > 0 && <ul className="max-h-40 overflow-y-auto text-xs text-rose-700 space-y-1">
                  {preview.errors.map(({ row, message }) => <li key={row}>Row {row} · {message}</li>)}
                </ul>}
                <button type="button" className={`${buttonClass} bg-blue-700 text-white`} onClick={commit} disabled={busy || !preview.ready}>
                  Import {preview.ready} eligible members
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
