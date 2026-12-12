import React, { useState, useEffect } from "react";
import { formatMoney } from "../../utils/displayFormat";
const windowElectron = window.electron || null;

const ReportSummaryCards = () => {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!windowElectron) return;
    const handleResponse = (_e, arg) => {
      setLoading(false);
      if (arg.success) setSummary(arg.data);
    };
    windowElectron.ipcRenderer.on("get-report-summary-response", handleResponse);
    windowElectron.ipcRenderer.send("get-report-summary");
    return () => {
      windowElectron.ipcRenderer.removeListener("get-report-summary-response", handleResponse);
    };
  }, []);

  if (loading) {
    return <p role="status" className="text-sm text-slate-600">Loading report totals…</p>;
  }

  if (!summary) return null;

  const stats = [
    ["Revenue to date, rounded", formatMoney(summary.totalRevenue || 0)],
    ["Dues pending, rounded", formatMoney(summary.totalPending || 0), "status-danger"],
    ["Active members", summary.activeMembers || 0],
    ["Expiring in 7 days", summary.expiringMembers || 0, "status-warn"],
    ["Today’s check-ins", summary.todayAttendance || 0],
  ];

  return (
    <dl className="quiet-stats" aria-label="Report totals">
      {stats.map(([label, value, tone]) => (
        <div key={label}><dt>{label}</dt><dd className={tone}>{value}</dd></div>
      ))}
    </dl>
  );
};

export default ReportSummaryCards;
