import { formatDate } from "../../utils/displayFormat";
import React from "react";
import useGymStore from "../../store/gymStore";

/** Trial / license status strip. Hidden while there is plenty of time left. */
const LicenseBanner = () => {
  const state = useGymStore((s) => s.licenseState);
  if (!state) return null;

  if (state.readOnly) {
    const messages = {
      "license-expired": "Your license has expired.",
      "trial-ended": "Your trial has ended.",
      "activation-required": "This PC needs to be activated.",
      "lease-expired": "This PC needs a license refresh.",
      "license-revoked": "This PC’s license was revoked. Contact support.",
      "clock-before-license": "Check this PC’s date and time.",
      "invalid-license": "This PC’s saved license could not be verified.",
    };
    return (
      <div className="mx-8 mt-6 bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-rose-700" role="alert">
        <p className="font-bold uppercase tracking-wide">View and export only</p>
        <p className="font-semibold mt-1">
          {messages[state.reason] || "This PC’s license needs attention."}{" "}
          An Owner can check the license in Settings. Viewing, exports, backups and attendance remain available.
        </p>
      </div>
    );
  }

  const warnBelow = state.mode === "trial" ? 10 : 14;
  if (!Number.isFinite(state.daysLeft)) return null;
  if (state.daysLeft > warnBelow && state.mode !== "offline-grace") return null;
  return (
    <div className="mx-8 mt-6 bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-bold text-amber-800">
      {{ trial: "Free trial", unactivated: "Activate this PC", "offline-grace": "Offline grace" }[state.mode] || "License"}: {state.daysLeft} day{state.daysLeft === 1 ? "" : "s"} left
      {state.expiresAt && state.mode !== "offline-grace" ? ` (valid through ${formatDate(state.expiresAt.slice(0, 10))}).` : "."}
    </div>
  );
};

export default LicenseBanner;
