import React, { useState } from "react";
import { useUI } from "../context/UIContext";
import { DEFAULT_PLANS } from "../../shared/plans.js";
import useGymStore from "../store/gymStore";
const windowElectron = window.electron || null;

const INPUT_CLASS =
  "w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-600 transition-all";

const OnboardingWizard = ({ onWizardComplete }) => {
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

  const saveGymSettings = () => {
    windowElectron?.ipcRenderer.send("save-settings", {
      gymName: gymForm.gymName.trim(),
      gymPhone: gymForm.gymPhone.trim(),
      trainerName: gymForm.trainerName.trim(),
      location: gymForm.location.trim(),
      gymPlans: DEFAULT_PLANS,
    });
  };

  // The 30-day trial starts automatically the first time the app runs; this just finishes setup.
  const startTrial = () => {
    saveGymSettings();
    showToast("Setup complete. Your 30-day free trial has started.", "success");
    onWizardComplete();
  };

  const activateWithKey = async () => {
    if (!windowElectron || activating) return;
    setActivating(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("activate-license", licenseKey);
      if (!result?.success) {
        showToast(result?.error || "That license key was not accepted.", "error");
        return;
      }
      saveGymSettings();
      await refreshLicense();
      showToast("License activated.", "success");
      onWizardComplete();
    } finally {
      setActivating(false);
    }
  };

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
            Set up your gym. Everything stays on this computer.
          </p>
        </div>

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

            <div
              onClick={startTrial}
              className="border-2 border-blue-600 bg-blue-50/10 rounded-xl p-4 cursor-pointer hover:bg-blue-50/40 transition-all"
            >
              <div className="flex justify-between items-center">
                <div>
                  <h4 className="font-black text-slate-900 text-sm">Start 30-Day Free Trial</h4>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Full features. After 30 days the app switches to view-and-export only until a
                    license key is entered. Your data is never deleted.
                  </p>
                </div>
                <span className="text-xs font-extrabold text-blue-600 whitespace-nowrap">Free</span>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm text-slate-900">I have a license key</h4>
              <textarea
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                rows={3}
                placeholder="Paste your license key here"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-blue-600"
              />
              <button
                onClick={activateWithKey}
                disabled={!licenseKey.trim() || activating}
                className="w-full bg-slate-900 text-white font-bold text-xs py-3 rounded-xl hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all"
              >
                {activating ? "Checking…" : "Activate License"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingWizard;
