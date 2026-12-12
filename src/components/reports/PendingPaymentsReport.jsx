import React, { useState, useEffect, useCallback, useRef } from "react";
import { matchesMemberSearch } from "../../../shared/phone.js";
import ReportFilters from "./ReportFilters";
import ReportExportBar from "./ReportExportBar";
import { localDateStr, memberStatus } from "../../../shared/dates.js";
import CollectDuesModal from "../CollectDuesModal";
import useGymStore from "../../store/gymStore";
import { formatDate, formatMoney } from "../../utils/displayFormat";
import { useUI } from "../../context/UIContext";
const windowElectron = window.electron || null;
const bands = ["All", "0–7", "8–30", "31+", "Unknown"];
const amounts = [
  ["Cash", "cash"], ["UPI", "upi"], ["Other payments", "other"],
  ["Collected", "collected"], ["Adjustments", "adjustments"], ["Net ledger total", "net"],
];

const PendingPaymentsReport = () => {
  const { showToast } = useUI();
  const members = useGymStore((state) => state.members);
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [closing, setClosing] = useState(null);
  const [closingDate, setClosingDate] = useState(localDateStr);
  const [search, setSearch] = useState("");
  const [band, setBand] = useState("All");
  const [filters, setFilters] = useState({ plan: "", trainer: "", status: "" });
  const [collecting, setCollecting] = useState(null);
  const sendingReminder = useRef(false);
  const [reminding, setReminding] = useState(false);

  const fetchReport = useCallback((activeFilters, date) => {
    if (!windowElectron) return;
    setLoading(true);
    const payload = { closingDate: date };
    if (activeFilters.plan) payload.plan = activeFilters.plan;
    if (activeFilters.trainer) payload.trainer = activeFilters.trainer;
    if (activeFilters.status) payload.status = activeFilters.status;
    windowElectron.ipcRenderer.send("get-report-pending-payments", payload);
  }, []);

  useEffect(() => {
    if (!windowElectron) return;
    const handleResponse = (_e, arg) => {
      setLoading(false);
      if (!arg.success) {
        showToast(arg.error || "Could not load the dues report.", "error");
        return;
      }
      setData(arg.data || []);
      setClosing(arg.closing);
    };
    const handleReminder = (_e, arg) => {
      sendingReminder.current = false;
      setReminding(false);
      showToast(arg.success ? "WhatsApp reminder queued." : arg.error || "Could not queue the reminder.", arg.success ? "success" : "warning");
    };
    windowElectron.ipcRenderer.on("get-report-pending-payments-response", handleResponse);
    windowElectron.ipcRenderer.on("send-whatsapp-bill-response", handleReminder);
    return () => {
      windowElectron.ipcRenderer.removeListener("get-report-pending-payments-response", handleResponse);
      windowElectron.ipcRenderer.removeListener("send-whatsapp-bill-response", handleReminder);
    };
  }, [showToast]);

  useEffect(() => { fetchReport(filters, closingDate); }, [fetchReport, filters, closingDate]);

  function remind(memberId) {
    if (!windowElectron || sendingReminder.current) return;
    sendingReminder.current = true;
    setReminding(true);
    windowElectron.ipcRenderer.send("send-whatsapp-bill", { memberId, type: "reminder" });
  }

  const query = search.trim();
  const dues = data.filter((member) => (band === "All" || member.age?.band === band)
    && (!query || matchesMemberSearch(member, query)));
  const paidMatches = query && band === "All" ? members.filter((member) =>
    !(Number(member.amountPending) > 0) && matchesMemberSearch(member, query)
    && (!filters.plan || member.plan === filters.plan)
    && (!filters.trainer || String(member.assignedTrainerId) === filters.trainer)
    && (!filters.status || memberStatus(member) === filters.status)) : [];
  const visible = [...dues, ...paidMatches];
  const totalPending = dues.reduce((acc, m) => acc + Number(m.amountPending || 0), 0);
  const exportHeaders = ["Name", "Phone", "Plan", "Amount Paid", "Amount Pending", "Expiry Date", "Status", "Days since expiry"];
  const exportRows = dues.map((m) => [m.name, m.phone, m.plan, m.amountPaid, m.amountPending, m.expiryDate, m.status, m.age?.days ?? ""]);
  const summaryCards = [
    { label: "Members with Dues", value: dues.length },
    { label: "Total Pending", value: formatMoney(totalPending) },
  ];

  if (loading && !closing) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p className="text-xs text-slate-400 mt-3 font-bold">Loading report...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-busy={loading}>
      {closing && <section className="ui-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Daily closing</h3>
          <label className="text-sm">Ledger date
            <input type="date" value={closingDate} onChange={(e) => { if (e.target.value) setClosingDate(e.target.value); }}
              className="ml-2 rounded-lg border border-slate-200 p-2" />
          </label>
        </div>
        <dl className="closing-totals">
          {amounts.map(([label, key]) => <div key={key}>
            <dt className="text-xs text-slate-600">{label}</dt><dd className="font-bold">{formatMoney(closing[key])}</dd>
          </div>)}
        </dl>
        <ReportExportBar title="Daily closing" subtitle={formatDate(closing.date)} headers={["Ledger date", "Category", "Amount (INR)"]}
          rows={amounts.map(([label, key]) => [closing.date, label, closing[key].toFixed(2)])}
          csvFilename={`daily-closing-${closing.date}.csv`} pdfFilename={`daily-closing-${closing.date}.pdf`} disabled={loading} />
      </section>}
      {/* Filters & Export Bar */}
      <div className="payment-filters">
        <input type="search" aria-label="Search payments by name or mobile" placeholder="Search name or mobile"
          value={search} onChange={(event) => setSearch(event.target.value)} className="rounded-lg border border-slate-200 p-2 text-sm" />
        <ReportFilters
          showPlan
          showTrainer
          showStatus
          filters={filters}
          onFilterChange={setFilters}
        />
        <label className="text-sm"><span className="sr-only">Days since membership expiry</span>
          <select value={band} onChange={(e) => setBand(e.target.value)} className="ml-2 rounded-lg border border-slate-200 p-2">
            {bands.map((option) => <option value={option} key={option}>{option === "All" ? "All overdue ages" : option}</option>)}
          </select>
        </label>
        <ReportExportBar
          title="Pending Payments Report"
          headers={exportHeaders}
          rows={exportRows}
          summaryCards={summaryCards}
          csvFilename={`pending-payments-${localDateStr()}.csv`}
          pdfFilename={`pending-payments-${localDateStr()}.pdf`}
          disabled={loading || dues.length === 0}
        />
      </div>

      <div className="quiet-stats" aria-label="Filtered dues summary">
        <div><span>Members with dues</span><strong>{dues.length}</strong></div>
        <div><span>Dues pending</span><strong className="status-danger">{formatMoney(totalPending)}</strong></div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        {visible.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8 font-bold">{query ? "No matching members." : "No pending payments found."}</p>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-widest text-slate-400 bg-slate-50">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Paid</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4">Expiry</th>
                <th className="py-3 px-4">Days overdue</th>
                <th className="py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="text-xs font-semibold divide-y divide-slate-100">
              {visible.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/50">
                  <td className="py-3 px-4 font-bold text-slate-800">{m.name}</td>
                  <td className="py-3 px-4 text-slate-500">{m.phone}</td>
                  <td className="py-3 px-4 text-slate-600">{m.plan}</td>
                  <td className="py-3 px-4">{formatMoney(m.amountPaid || 0)}</td>
                  <td className={`py-3 px-4 font-semibold ${m.amountPending > 0 ? "status-danger" : "text-slate-600"}`}>{m.amountPending > 0 ? formatMoney(m.amountPending) : "No dues"}</td>
                  <td className="py-3 px-4 text-slate-500">{formatDate(m.expiryDate)}</td>
                  <td className="py-3 px-4 text-slate-500">{m.age?.days ?? "—"}</td>
                  <td className="py-3 px-4">
                    {m.amountPending > 0 && <div className="flex gap-3">
                      <button type="button" disabled={loading || readOnly} onClick={() => setCollecting(m)}
                        className="ui-link disabled:opacity-50">Collect</button>
                      <button type="button" disabled={loading || readOnly || reminding || m.remindersEnabled !== 1}
                        onClick={() => remind(m.id)} className="ui-link disabled:opacity-50">Remind</button>
                    </div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {collecting && <CollectDuesModal member={collecting} onClose={() => setCollecting(null)}
        onDone={() => { setCollecting(null); fetchReport(filters, closingDate); }} />}
    </div>
  );
};

export default PendingPaymentsReport;
