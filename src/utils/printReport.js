import interUrl from "../assets/fonts/InterVariable.woff2?url";
import { formatDateTime } from "./displayFormat";
import { escapeHtml } from "../../shared/html.js";
/**
 * printReport.js — HTML Iframe Print Utility
 * 
 * Renders a clean HTML report in a hidden iframe and triggers the native print dialog.
 * Completely isolated from the app UI (no sidebar, tabs, or navigation in print output).
 */

/**
 * @param {Object} options
 * @param {string} options.title - Report title displayed at the top
 * @param {string[]} options.headers - Table column headers
 * @param {Array<Array<string|number>>} options.rows - Table data rows
 * @param {string} [options.subtitle] - Optional subtitle (e.g., date range)
 * @param {Array<{label: string, value: string|number}>} [options.summaryCards] - Optional summary data
 */
export function printReport({ title, headers, rows, subtitle, summaryCards }) {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.top = "-10000px";
  iframe.style.left = "-10000px";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow.document;
  const style = getComputedStyle(document.documentElement);
  const tokens = ["canvas", "surface", "border", "ink", "muted"]
    .map((name) => `--ui-${name}: ${style.getPropertyValue(`--ui-${name}`).trim()}`).join("; ");
  const fontUrl = escapeHtml(new URL(interUrl, window.location.href).href);

  const summaryHtml = summaryCards && summaryCards.length > 0
    ? `<div class="summary-row">${summaryCards.map(c => `<div class="summary-card"><span class="label">${escapeHtml(c.label)}</span><span class="value">${escapeHtml(c.value)}</span></div>`).join("")}</div>`
    : "";

  const tableHtml = rows.length > 0
    ? `<table>
        <thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>`
    : `<p class="empty">No data available.</p>`;

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <title>${escapeHtml(title)}</title>
  <style>
    @font-face { font-family: Inter; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
    :root { ${tokens}; font-variant-numeric: tabular-nums; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: Inter, sans-serif; padding: 24px; color: var(--ui-ink); font-size: 12px; }
    .header { text-align: center; margin-bottom: 16px; border-bottom: 2px solid var(--ui-border); padding-bottom: 12px; }
    .header h1 { font-size: 18px; font-weight: 900; color: var(--ui-ink); }
    .header p { font-size: 12px; color: var(--ui-muted); margin-top: 4px; }
    .summary-row { display: flex; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
    .summary-card { background: var(--ui-canvas); border: 1px solid var(--ui-border); border-radius: 6px; padding: 8px 14px; flex: 1; min-width: 120px; }
    .summary-card .label { display: block; font-size: 12px; font-weight: 700; color: var(--ui-muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .summary-card .value { display: block; font-size: 14px; font-weight: 900; color: var(--ui-ink); margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: var(--ui-canvas); border: 1px solid var(--ui-border); padding: 6px 10px; text-align: left; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--ui-muted); }
    td { border: 1px solid var(--ui-border); padding: 5px 10px; font-size: 12px; color: var(--ui-ink); }
    tr:nth-child(even) { background: var(--ui-canvas); }
    .empty { text-align: center; color: var(--ui-muted); padding: 32px; font-size: 12px; }
    .footer { margin-top: 16px; text-align: center; font-size: 12px; color: var(--ui-muted); border-top: 1px solid var(--ui-border); padding-top: 8px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(title)}</h1>
    ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
    <p>Generated: ${formatDateTime(new Date().toISOString())}</p>
  </div>
  ${summaryHtml}
  ${tableHtml}
  <div class="footer">LiftRoster by SENOVA Digital Labs</div>
</body>
</html>`);
  doc.close();

  // Wait for content to render before printing
  iframe.contentWindow.focus();
  setTimeout(() => {
    iframe.contentWindow.print();
    // Cleanup after print dialog closes
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 1000);
  }, 250);
}
