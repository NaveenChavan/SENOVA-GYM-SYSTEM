import { IconChevronDown } from "../../design/icons";
import React, { useRef, useState } from "react";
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
  const disclosure = useRef(null);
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

  const formats = [["csv", "CSV"], ["pdf", "PDF"], ["print", "Print"]];
  const unavailable = disabled || Boolean(exporting) || (!loadExport && rows.length === 0);
  const close = () => {
    disclosure.current.open = false;
    disclosure.current.querySelector("summary").focus();
  };
  return (
    <details ref={disclosure} className="report-export" onKeyDown={(event) => {
      if (event.key === "Escape" && disclosure.current.open) {
        event.stopPropagation();
        close();
      }
    }}>
      <summary aria-disabled={unavailable} className="desk-button" onClick={(event) => {
        if (unavailable) event.preventDefault();
      }}>{exporting ? "Exporting…" : "Export"} <IconChevronDown size={15} /></summary>
      <div className="report-export-options" aria-label="Export options">
        {formats.map(([format, label]) => (
          <button key={format} type="button" disabled={unavailable} onClick={() => {
            close();
            void exportReport(format);
          }}>{label}</button>
        ))}
      </div>
    </details>
  );
};

export default ReportExportBar;
