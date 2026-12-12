import { useId, useRef } from "react";
import { PHOTO_CONSENT_NOTICE } from "../../shared/photoConsent.js";

export default function PhotoConsent({ checked, onChange }) {
  const notice = useRef(null);
  const titleId = useId();
  return (
    <div className="photo-consent">
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        Member agrees to photo and face matching.
      </label>
      <button type="button" className="ui-link" onClick={() => notice.current.showModal()}>Learn more</button>
      <dialog ref={notice} className="ui-dialog" aria-labelledby={titleId}>
        <h3 id={titleId}>Photo and face matching notice</h3>
        <p>{PHOTO_CONSENT_NOTICE}</p>
        <button type="button" className="desk-button" onClick={() => notice.current.close()}>Close</button>
      </dialog>
    </div>
  );
}
