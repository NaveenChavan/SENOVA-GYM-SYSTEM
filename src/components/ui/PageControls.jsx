export default function PageControls({ pagination, onPage, disabled = false, label }) {
  const { start, end, total, page, pages } = pagination;
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs">
      <span className="text-slate-600" aria-live="polite">{start + 1}–{end} of {total.toLocaleString()}</span>
      <div className="flex items-center gap-3">
        <button type="button" disabled={disabled || page === 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-50">Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" disabled={disabled || page === pages} onClick={() => onPage(page + 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-50">Next</button>
      </div>
    </nav>
  );
}
