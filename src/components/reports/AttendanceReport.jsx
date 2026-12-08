import React, { useState, useEffect, useCallback } from "react";
import ReportFilters from "./ReportFilters";
import ReportExportBar from "./ReportExportBar";
import PageControls from "../ui/PageControls";
import { localAttendanceTime } from "../../../shared/attendanceHours.js";
const windowElectron = window.electron || null;

import { localDateStr, addDays } from "../../../shared/dates.js";

const hourLabel = (hour) => `${String(hour).padStart(2, "0")}:00`;

const AttendanceReport = () => {
  const [data, setData] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [appliedRange, setAppliedRange] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    startDate: addDays(localDateStr(), -7),
    endDate: localDateStr(),
  });

  const fetchReport = useCallback((activeFilters, page = 1, includeSummary = true) => {
    if (!windowElectron) return;
    if (!activeFilters.startDate || !activeFilters.endDate) return;
    setError("");
    setLoading(true);
    windowElectron.ipcRenderer.send("get-report-attendance-range", {
      startDate: activeFilters.startDate,
      endDate: activeFilters.endDate, page, includeSummary,
    });
  }, []);

  useEffect(() => {
    if (!windowElectron) return;
    const handleResponse = (_e, arg) => {
      setLoading(false);
      if (arg.success) {
        setData(arg.data || []);
        if (arg.summary) setSummary(arg.summary);
        setPagination(arg.pagination);
        setAppliedRange(arg.range);
      } else setError(arg.error || "Could not load attendance.");
    };
    windowElectron.ipcRenderer.on("get-report-attendance-range-response", handleResponse);
    fetchReport(filters);
    return () => {
      windowElectron.ipcRenderer.removeListener("get-report-attendance-range-response", handleResponse);
    };
    // Mount-once: register the IPC listener and do the initial fetch. The range
    // is re-fetched explicitly via handleApply, not by re-running this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilterChange = (newFilters) => {
    setFilters(newFilters);
  };

  const handleApply = () => {
    fetchReport(filters);
  };

  const total = summary?.total ?? 0;
  const days = summary?.days ?? [];
  const hours = summary?.hours;
  const avgPerDay = days.length ? Math.round(total / days.length) : 0;
  const exportHeaders = ["Date", "Member Name", "Phone", "Check-in Time"];
  const range = appliedRange || filters;
  const loadExport = async () => {
    const result = await windowElectron.ipcRenderer.invoke("get-attendance-export", range);
    if (!result?.success) throw new Error(result?.error || "Could not load attendance for export.");
    const dayCount = new Set(result.rows.map(([date]) => date)).size;
    return { rows: result.rows, summaryCards: [
      { label: "Total Check-ins", value: result.rows.length },
      { label: "Days Covered", value: dayCount },
      { label: "Avg per Day", value: dayCount ? Math.round(result.rows.length / dayCount) : 0 },
    ] };
  };
  const rangeSlug = `${range.startDate}-to-${range.endDate}`;
  const maxHourCount = hours ? Math.max(...hours.counts) : 0;
  return (
    <div className="space-y-4">
      {/* Filters & Export */}
      <div className="flex flex-wrap items-start gap-3">
        <ReportFilters
          showDateRange
          filters={filters}
          onFilterChange={handleFilterChange}
          onApply={handleApply}
        />
        <ReportExportBar
          title="Attendance Report"
          subtitle={`${range.startDate} to ${range.endDate}`}
          headers={exportHeaders}
          loadExport={loadExport}
          csvFilename={`attendance-${rangeSlug}.csv`}
          pdfFilename={`attendance-${rangeSlug}.pdf`}
          disabled={loading || Boolean(error) || total === 0}
        />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Check-ins</p>
          <h3 className="text-xl font-black text-slate-900 mt-1 font-mono">{total}</h3>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Days Covered</p>
          <h3 className="text-xl font-black text-blue-600 mt-1 font-mono">{days.length}</h3>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Avg per Day</p>
          <h3 className="text-xl font-black text-emerald-600 mt-1 font-mono">{avgPerDay}</h3>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-xs text-slate-400 mt-3 font-bold">Loading report...</p>
        </div>
      ) : (
        <>
          {hours && <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <h4 className="font-bold">Peak check-in hours</h4>
            {maxHourCount > 0 ? <>
              <p className="text-sm text-slate-700">Busiest: {hours.peakHours.map(hourLabel).join(", ")} · {maxHourCount} check-ins per hour</p>
              <figure aria-label="Check-ins by local hour" className="grid gap-x-6 gap-y-2 md:grid-cols-2">
                {hours.counts.map((count, hour) => count > 0 && <div key={hour} className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2 text-sm">
                  <span>{hourLabel(hour)}</span>
                  <span aria-hidden="true" className="h-2 rounded bg-slate-100"><span className="block h-2 rounded bg-blue-600"
                    style={{ width: `${count * 100 / maxHourCount}%` }} /></span>
                  <span>{count}</span>
                </div>)}
              </figure>
            </> : <p className="text-sm text-slate-600">No recorded times for this date range.</p>}
            {hours.unknown > 0 && <p className="text-sm text-slate-600">Check-ins with an unreadable time: {hours.unknown}</p>}
            <ReportExportBar title="Peak check-in hours" subtitle={`${range.startDate} to ${range.endDate}`}
              headers={["Local hour", "Check-ins"]}
              rows={[...hours.counts.map((count, hour) => [hourLabel(hour), count]), ["Unknown", hours.unknown]]}
              csvFilename={`attendance-hours-${rangeSlug}.csv`} pdfFilename={`attendance-hours-${rangeSlug}.pdf`}
              disabled={Boolean(error) || total === 0} />
          </section>}
          {/* Daily Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 space-y-3">
            <h4 className="text-xs font-black text-slate-700 uppercase tracking-widest">Daily Breakdown</h4>
            {days.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">No attendance data for this range.</p>
            ) : (
              <div className="space-y-2 max-h-[200px] overflow-y-auto">
                {days.map(({ date, count }) => (
                  <div key={date} className="flex justify-between items-center bg-slate-50 border border-slate-100 rounded-xl px-4 py-2.5">
                    <span className="text-xs font-bold text-slate-700 font-mono">{date}</span>
                    <span className="text-xs font-black text-blue-600 font-mono">{count} check-ins</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Full Records Table */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            {data.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8 font-bold">No attendance records found.</p>
            ) : (
              <div className="max-h-[400px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#F8FAFC]">
                    <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      <th className="py-3 px-5">Date</th>
                      <th className="py-3 px-5">Member</th>
                      <th className="py-3 px-5">Phone</th>
                      <th className="py-3 px-5">Time</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs font-semibold divide-y divide-slate-100">
                    {data.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-5 font-mono text-slate-500">{a.date}</td>
                        <td className="py-2.5 px-5 font-bold text-slate-800">{a.memberName}</td>
                        <td className="py-2.5 px-5 font-mono text-slate-500">{a.phone}</td>
                        <td className="py-2.5 px-5 font-mono text-slate-500">{localAttendanceTime(a.checkInTime) || "Unknown"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pagination && <PageControls pagination={pagination} onPage={(page) => fetchReport(range, page, false)} label="Attendance report pages" />}
          </div>
        </>
      )}
    </div>
  );
};

export default AttendanceReport;
