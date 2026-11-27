import React from "react";
import useGymStore from "../../store/gymStore";

/** Trial / license status strip. Hidden while there is plenty of time left. */
const LicenseBanner = () => {
  const state = useGymStore((s) => s.licenseState);
  if (!state) return null;

  if (state.mode === "expired") {
    return (
      <div className="mx-8 mt-6 bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-700" role="alert">
        <p className="font-black uppercase tracking-wide">View and export only</p>
        <p className="font-semibold mt-1">
          {state.reason === "license-expired" ? "Your license has expired." : "Your 30-day trial has ended."}{" "}
          You can still view and export all data. Adding members and sending WhatsApp messages are turned off until
          you enter a license key in Settings. Nothing has been deleted.
        </p>
      </div>
    );
  }

  const warnBelow = state.mode === "trial" ? 10 : 14;
  if (state.daysLeft > warnBelow) return null;
  return (
    <div className="mx-8 mt-6 bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs font-bold text-amber-800">
      {state.mode === "trial" ? "Free trial" : "License"}: {state.daysLeft} day{state.daysLeft === 1 ? "" : "s"} left
      (valid through {state.expiresAt}).
    </div>
  );
};

export default LicenseBanner;
