import { PHOTO_CONSENT_NOTICE } from "../../shared/photoConsent.js";

export default function PhotoConsent({ checked, onChange }) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-xs text-slate-700">
      <p className="font-bold">DRAFT — owner/lawyer review</p>
      <p>{PHOTO_CONSENT_NOTICE}</p>
      <label className="flex items-start gap-2 font-semibold">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5" />
        The member has read the notice and agrees to photo and face matching.
      </label>
    </div>
  );
}
