import React, { useState } from "react";
import { useUI } from "../context/UIContext";
import { DEFAULT_PLANS } from "../../shared/plans.js";
import DraftPolicies from "./DraftPolicies";
import RecoverySheetButton from "./RecoverySheetButton";
import useGymStore from "../store/gymStore";
const windowElectron = window.electron || null;

const INPUT_CLASS =
  "w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-600 transition-all";

const OnboardingWizard = ({ onWizardComplete, onOpenRecovery }) => {
  const [step, setStep] = useState("MANDATORY_SETUP");
  const [gymForm, setGymForm] = useState({
    gymName: "",
    gymPhone: "",
    trainerName: "",
    location: "",
  });
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const { showToast } = useUI();
  const refreshLicense = useGymStore((state) => state.refreshLicense);
  const licenseState = useGymStore((state) => state.licenseState);

  const handleSaveSetup = () => {
    if (
      !gymForm.gymName.trim() ||
      !gymForm.gymPhone.trim() ||
      !gymForm.trainerName.trim() ||
      !gymForm.location.trim()
    ) {
      showToast("All workspace parameters are strictly mandatory!", "error");
      return;
    }
    setStep("LICENSE_GATE");
  };

  async function finishSetup(channel) {
    if (!windowElectron || activating) return;
    setActivating(true);
    try {
      const ipc = windowElectron.ipcRenderer;
      if (channel) {
        const activation = await ipc.invoke(channel, ...(channel === "activate-license" ? [licenseKey] : []));
        if (!activation?.success) throw new Error(activation?.error || "Could not activate this PC.");
        if (activation.data?.readOnly) throw new Error("The current license cannot activate this PC.");
        await refreshLicense();
      }
      const result = await new Promise((resolve) => {
        ipc.once("save-settings-response", (_event, response) => resolve(response));
        ipc.send("save-settings", {
          gymName: gymForm.gymName.trim(), gymPhone: gymForm.gymPhone.trim(),
          trainerName: gymForm.trainerName.trim(), location: gymForm.location.trim(), gymPlans: DEFAULT_PLANS,
        });
      });
      if (!result?.success) throw new Error(result?.error || "Could not save gym setup.");
      showToast("Setup complete.", "success");
      onWizardComplete();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center font-sans p-6 text-slate-800 select-none">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-8 shadow-xl space-y-6">
        {/* TOP PANEL BRANDING */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center font-black text-white text-xl shadow-lg shadow-blue-600/20">
            S
          </div>
          <h1 className="text-xl font-black text-slate-900 tracking-tight">
            Welcome to SENOVA Gym
          </h1>
          <p className="text-xs text-slate-400">
            Set up your gym. Member records are stored on this computer.
          </p>
        </div>

        <button type="button" onClick={onOpenRecovery} disabled={activating} className="text-sm font-semibold text-blue-700">Open backup settings</button>

        {/* STEP 1: SETUP PROFILE */}
        {step === "MANDATORY_SETUP" && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-wider border-b border-slate-100 pb-2">
              Your Gym Details
            </h3>
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="text-xs text-slate-500 block mb-1 font-semibold">
                  Gym Name *
                </label>
                <input
                  type="text"
                  value={gymForm.gymName}
                  onChange={(e) => setGymForm({ ...gymForm, gymName: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="Your gym's name"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1 font-semibold">
                  Gym Contact Number *
                </label>
                <input
                  type="tel"
                  value={gymForm.gymPhone}
                  onChange={(e) => setGymForm({ ...gymForm, gymPhone: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="10-digit mobile number"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Shown in WhatsApp bills and reminders. It does not choose the WhatsApp account.
                </p>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1 font-semibold">
                  Head Trainer Name *
                </label>
                <input
                  type="text"
                  value={gymForm.trainerName}
                  onChange={(e) => setGymForm({ ...gymForm, trainerName: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="Head trainer's full name"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1 font-semibold">
                  Gym Address *
                </label>
                <input
                  type="text"
                  value={gymForm.location}
                  onChange={(e) => setGymForm({ ...gymForm, location: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="Area, city"
                />
              </div>
            </div>
            <button
              onClick={handleSaveSetup}
              className="w-full bg-blue-600 text-white font-bold text-sm py-3.5 rounded-xl hover:bg-blue-700 transition-all uppercase tracking-wider mt-2"
            >
              Continue
            </button>
          </div>
        )}

        {/* STEP 2: TRIAL OR LICENSE KEY */}
        {step === "LICENSE_GATE" && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-wider border-b border-slate-100 pb-2 text-center">
              Start Using SENOVA Gym
            </h3>

            {licenseState && !licenseState.readOnly && (
              <button type="button" onClick={() => finishSetup()} disabled={activating}
                className="w-full rounded-xl border border-blue-600 bg-blue-50 px-4 py-3 text-left text-sm font-bold disabled:opacity-60">
                {licenseState.mode === "unactivated" ? `Continue offline · ${licenseState.daysLeft} day(s) to activate`
                  : licenseState.mode === "trial" ? `Continue trial · ${licenseState.daysLeft} day(s) left` : "Save gym setup"}
              </button>
            )}
            {licenseState?.cloudEnabled && (
              <button type="button" onClick={() => finishSetup("sign-in-cloud-license")} disabled={activating}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-left text-sm font-bold disabled:opacity-60">Activate with Google</button>
            )}

            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm text-slate-900">I have an offline license key</h4>
              <textarea
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                rows={3}
                placeholder="Paste the license key issued for this PC"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-blue-600"
              />
              <button
                onClick={() => finishSetup("activate-license")}
                disabled={!licenseKey.trim() || activating}
                className="w-full bg-slate-900 text-white font-bold text-xs py-3 rounded-xl hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all"
              >
                {activating ? "Checking…" : "Activate License"}
              </button>
            </div>
            <RecoverySheetButton gymName={gymForm.gymName} disabled={activating} />
            <DraftPolicies />
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingWizard;
