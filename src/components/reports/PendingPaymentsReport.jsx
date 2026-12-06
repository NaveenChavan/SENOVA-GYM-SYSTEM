import React, { useState, useEffect, useCallback, useRef } from "react";
import ReportFilters from "./ReportFilters";
import ReportExportBar from "./ReportExportBar";
import { localDateStr } from "../../../shared/dates.js";
import CollectDuesModal from "../CollectDuesModal";
import useGymStore from "../../store/gymStore";
import { useUI } from "../../context/UIContext";
const windowElectron = window.electron || null;
const bands = ["All", "0–7", "8–30", "31+", "Unknown"];
const amounts = [
  ["Cash", "cash"], ["UPI", "upi"], ["Other payments", "other"],
  ["Collected", "collected"], ["Adjustments", "adjustments"], ["Net ledger total", "net"],
];
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

const PendingPaymentsReport = () => {
  const { showToast } = useUI();
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [todayCollection, setTodayCollection] = useState(null);
  const [closing, setClosing] = useState(null);
  const [closingDate, setClosingDate] = useState(localDateStr);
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
      setTodayCollection(arg.todayCollection);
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

  const visible = band === "All" ? data : data.filter((member) => member.age?.band === band);
  const totalPending = visible.reduce((acc, m) => acc + Number(m.amountPending || 0), 0);
  const exportHeaders = ["Name", "Phone", "Plan", "Amount Paid", "Amount Pending", "Expiry Date", "Status", "Days since expiry"];
  const exportRows = visible.map((m) => [m.name, m.phone, m.plan, m.amountPaid, m.amountPending, m.expiryDate, m.status, m.age?.days ?? ""]);
  const summaryCards = [
    { label: "Members with Dues", value: visible.length },
    { label: "Total Pending", value: rupees.format(totalPending) },
  ];

  if (loading && !todayCollection) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p className="text-xs text-slate-400 mt-3 font-bold">Loading report...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-busy={loading}>
      {todayCollection && <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="font-bold">Today’s collection</h3>
        <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
          {amounts.slice(0, 4).map(([label, key]) => <div key={key}>
            <dt className="text-xs text-slate-600">{label}</dt><dd className="font-mono font-bold">{rupees.format(todayCollection[key])}</dd>
          </div>)}
        </dl>
      </section>}
      {/* Filters & Export Bar */}
      <div className="flex flex-wrap items-start gap-3">
        <ReportFilters
          showPlan
          showTrainer
          showStatus
          filters={filters}
          onFilterChange={setFilters}
        />
        <label className="text-sm">Days since membership expiry
          <select value={band} onChange={(e) => setBand(e.target.value)} className="ml-2 rounded-lg border border-slate-200 p-2">
            {bands.map((option) => <option key={option}>{option}</option>)}
          </select>
        </label>
        <ReportExportBar
          title="Pending Payments Report"
          headers={exportHeaders}
          rows={exportRows}
          summaryCards={summaryCards}
          csvFilename={`pending-payments-${localDateStr()}.csv`}
          pdfFilename={`pending-payments-${localDateStr()}.pdf`}
          disabled={loading || visible.length === 0}
        />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Members with Dues</p>
          <h3 className="text-xl font-black text-slate-900 mt-1 font-mono">{visible.length}</h3>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Pending</p>
          <h3 className="text-xl font-black text-rose-500 mt-1 font-mono">{rupees.format(totalPending)}</h3>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-x-auto">
        {visible.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8 font-bold">No pending payments found.</p>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-widest text-slate-400 bg-[#F8FAFC]/60">
                <th className="py-3 px-5">Name</th>
                <th className="py-3 px-5">Phone</th>
                <th className="py-3 px-5">Plan</th>
                <th className="py-3 px-5">Paid</th>
                <th className="py-3 px-5">Pending</th>
                <th className="py-3 px-5">Expiry</th>
                <th className="py-3 px-5">Days overdue</th>
                <th className="py-3 px-5">Actions</th>
              </tr>
            </thead>
            <tbody className="text-xs font-semibold divide-y divide-slate-100">
              {visible.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/50">
                  <td className="py-3 px-5 font-bold text-slate-800">{m.name}</td>
                  <td className="py-3 px-5 font-mono text-slate-500">{m.phone}</td>
                  <td className="py-3 px-5 text-slate-600">{m.plan}</td>
                  <td className="py-3 px-5 font-mono text-emerald-600">₹{m.amountPaid || 0}</td>
                  <td className="py-3 px-5 font-mono text-rose-500 font-black">₹{m.amountPending}</td>
                  <td className="py-3 px-5 font-mono text-slate-500">{m.expiryDate || "—"}</td>
                  <td className="py-3 px-5 font-mono text-slate-500">{m.age?.days ?? "—"}</td>
                  <td className="py-3 px-5">
                    <div className="flex gap-3">
                      <button type="button" disabled={loading || readOnly} onClick={() => setCollecting(m)}
                        className="text-blue-700 disabled:opacity-50">Collect</button>
                      <button type="button" disabled={loading || readOnly || reminding || m.remindersEnabled !== 1}
                        onClick={() => remind(m.id)} className="text-blue-700 disabled:opacity-50">Remind</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {closing && <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Daily closing</h3>
          <label className="text-sm">Ledger date
            <input type="date" value={closingDate} onChange={(e) => { if (e.target.value) setClosingDate(e.target.value); }}
              className="ml-2 rounded-lg border border-slate-200 p-2" />
          </label>
        </div>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {amounts.map(([label, key]) => <div key={key}>
            <dt className="text-xs text-slate-600">{label}</dt><dd className="font-mono font-bold">{rupees.format(closing[key])}</dd>
          </div>)}
        </dl>
        <ReportExportBar title="Daily closing" subtitle={closing.date} headers={["Ledger date", "Category", "Amount (INR)"]}
          rows={amounts.map(([label, key]) => [closing.date, label, closing[key].toFixed(2)])}
          csvFilename={`daily-closing-${closing.date}.csv`} pdfFilename={`daily-closing-${closing.date}.pdf`} disabled={loading} />
      </section>}
      {collecting && <CollectDuesModal member={collecting} onClose={() => setCollecting(null)}
        onDone={() => { setCollecting(null); fetchReport(filters, closingDate); }} />}
    </div>
  );
};

export default PendingPaymentsReport;
