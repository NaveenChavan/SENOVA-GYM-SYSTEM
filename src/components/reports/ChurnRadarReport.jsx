import { formatDate } from "../../utils/displayFormat";
import { useEffect, useRef, useState } from "react";
import useGymStore from "../../store/gymStore";
import { useUI } from "../../context/UIContext";

const reasons = {
  "no-visit": "No visits for 7 days",
  "visits-down": "Weekly visits down by at least half",
  expiring: "Expires within 10 days with fewer than 2 visits in 14 days",
};

export default function ChurnRadarReport() {
  const { showToast } = useUI();
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    let active = true;
    function onMessage(_event, result) {
      if (!pending.current) return;
      pending.current = false;
      setSending(false);
      showToast(result.success ? "Check-in message queued." : result.error, result.success ? "success" : "error");
    }
    ipc.on("send-whatsapp-bill-response", onMessage);
    ipc.invoke("get-churn-radar").then((result) => {
      if (!active) return;
      if (result.success) setRows(result.data);
      else setError(result.error);
    }).catch((failure) => { if (active) setError(failure.message); });
    return () => {
      active = false;
      ipc.removeListener("send-whatsapp-bill-response", onMessage);
    };
  }, [showToast]);

  function send(memberId) {
    if (pending.current || !window.electron) return;
    pending.current = true;
    setSending(true);
    window.electron.ipcRenderer.send("send-whatsapp-bill", { memberId, type: "churn" });
  }

  if (error) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!rows) return <p role="status" className="text-sm text-slate-600">Loading churn radar…</p>;
  return (
    <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 font-bold">Churn radar</h3>
      {rows.length ? (
        <table className="w-full text-left text-sm">
          <thead><tr className="text-xs text-slate-600"><th>Member</th><th>Last visit</th><th>Expiry</th><th>Why they’re listed</th><th>Action</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="py-2 pr-3 font-semibold">{row.name}</td>
                <td className="whitespace-nowrap pr-3">{formatDate(row.lastVisit)}</td>
                <td className="whitespace-nowrap pr-3">{formatDate(row.expiryDate)}</td>
                <td className="py-2 pr-3">{row.reasons.map((reason) => <p key={reason}>{reasons[reason]}</p>)}</td>
                <td>
                  <button type="button" onClick={() => send(row.id)} disabled={sending || readOnly || row.remindersEnabled !== 1}
                    className="text-blue-700 disabled:opacity-50">Send check-in message</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-slate-600">No members match the current attendance rules.</p>}
    </section>
  );
}
