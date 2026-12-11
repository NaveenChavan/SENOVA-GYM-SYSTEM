import { IconFileCsv, IconFilePdf, IconPrint } from "../../design/icons";
import React, { useState } from "react";
import { printReport } from "../../utils/printReport";
import { exportPdf } from "../../utils/exportPdf";
import { localDateStr } from "../../../shared/dates.js";
import { useUI } from "../../context/UIContext";
import useGymStore from "../../store/gymStore";
const windowElectron = window.electron || null;

/**
 * ReportExportBar — Reusable export toolbar for all reports.
 * Provides CSV, PDF, and Print buttons with consistent styling.
 * 
 * @param {Object} props
 * @param {string} props.title - Report title (used in PDF/Print headers)
 * @param {string[]} props.headers - Column headers for export
 * @param {Array<Array<string|number>>} props.rows - Data rows for export
 * @param {string} [props.subtitle] - Optional subtitle for PDF/Print
 * @param {Array<{label: string, value: string|number}>} [props.summaryCards] - Summary data for PDF/Print
 * @param {string} [props.csvFilename] - Default CSV filename
 * @param {string} [props.pdfFilename] - Default PDF filename
 * @param {boolean} [props.disabled] - Disable all export buttons (e.g., when no data)
 */
const ReportExportBar = ({
  title,
  headers,
  rows = [],
  loadExport,
  subtitle,
  summaryCards,
  csvFilename,
  pdfFilename,
  disabled = false,
}) => {
  const [exporting, setExporting] = useState(null); // 'csv' | 'pdf' | null
  const { showToast } = useUI();
  const owner = useGymStore((state) => state.role === "owner");
  if (!owner) return null;

  async function exportReport(format) {
    if (disabled || exporting || (!loadExport && rows.length === 0)) return;
    setExporting(format);
    try {
      const { rows: records, summaryCards: totals } = loadExport ? await loadExport() : { rows, summaryCards };
      if (!records.length) return;
      if (format === "csv" && windowElectron) {
        const result = await new Promise((resolve) => {
          windowElectron.ipcRenderer.once("export-report-csv-response", (_event, response) => resolve(response));
          windowElectron.ipcRenderer.send("export-report-csv", {
            headers, rows: records, defaultFilename: csvFilename || `report-${localDateStr()}.csv`,
          });
        });
        if (!result?.success && !result?.canceled) throw new Error(result?.error || "Could not export CSV.");
      } else if (format === "pdf") {
        const result = await exportPdf({ title, headers, rows: records, subtitle, summaryCards: totals,
          defaultFilename: pdfFilename || `report-${localDateStr()}.pdf` });
        if (!result?.success && !result?.canceled) throw new Error(result?.error || "Could not export PDF.");
      } else if (format === "print") {
        printReport({ title, headers, rows: records, subtitle, summaryCards: totals });
      }
    } catch (error) {
      showToast(error.message || "Could not export the report.", "error");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Export</span>

      {/* CSV Button */}
      <button
        onClick={() => exportReport("csv")}
        disabled={disabled || Boolean(exporting)}
        className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-all"
        title="Export as CSV"
      >
        {exporting === "csv" ? (
          <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
        ) : (
          <span><IconFileCsv size={18} className="inline-block shrink-0" /></span>
        )}
        CSV
      </button>

      {/* PDF Button */}
      <button
        onClick={() => exportReport("pdf")}
        disabled={disabled || Boolean(exporting)}
        className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-all"
        title="Export as PDF"
      >
        {exporting === "pdf" ? (
          <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
        ) : (
          <span><IconFilePdf size={18} className="inline-block shrink-0" /></span>
        )}
        PDF
      </button>

      {/* Print Button */}
      <button
        onClick={() => exportReport("print")}
        disabled={disabled || Boolean(exporting)}
        className="flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-all"
        title="Print Report"
      >
        <span><IconPrint size={18} className="inline-block shrink-0" /></span>
        Print
      </button>
    </div>
  );
};

export default ReportExportBar;
