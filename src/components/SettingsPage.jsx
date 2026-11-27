import React, { useState, useEffect } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
const windowElectron = window.electron || null;

const SettingsPage = () => {
  // Consume from centralized store
  const settings = useGymStore((state) => state.settings);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast, showConfirm } = useUI();

  const [gymConfig, setGymConfig] = useState({
    gymName: "",
    gymPhone: "",
    trainerName: "",
    gymPlans: ["Monthly", "3 Months", "6 Months", "1 Year"],
    personalPlans: ["PT Monthly - ₹5000", "PT 3 Months - ₹12000"],
    faceMatchThreshold: 0.5,
    whatsappDailyCap: 150,
  });

  const [newPlan, setNewPlan] = useState("");
  const [newPTPlan, setNewPTPlan] = useState("");

  // WhatsApp relink state — mirrors the status WhatsAppHistory.jsx tracks,
  // needed here too so the "Reconnect" button can disable itself mid-flow.
  const [waStatus, setWaStatus] = useState("INITIALIZING");
  const [isRelinking, setIsRelinking] = useState(false);

  useEffect(() => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.send("request-whatsapp-status");

    const handleStatusUpdate = (_event, newStatus) => setWaStatus(newStatus);
    windowElectron.ipcRenderer.on("whatsapp-status-update", handleStatusUpdate);
    return () => {
      windowElectron.ipcRenderer.removeListener("whatsapp-status-update", handleStatusUpdate);
    };
  }, []);

  const relinkBusy = ["INITIALIZING", "RETRYING", "QR_READY"].includes(waStatus) || isRelinking;

  const handleRelinkWhatsApp = async () => {
    const confirmed = await showConfirm(
      "This will log out the currently connected WhatsApp number and require scanning a new QR code to link a different one. Continue?",
    );
    if (!confirmed || !windowElectron) return;

    setIsRelinking(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("relink-whatsapp");
      if (result?.success) {
        showToast(
          "WhatsApp session cleared. Go to the WhatsApp tab to scan the new QR code.",
          "success",
        );
      } else {
        showToast(result?.error || "Could not relink WhatsApp.", "error");
      }
    } catch (err) {
      showToast(err?.message || "Could not relink WhatsApp.", "error");
    } finally {
      setIsRelinking(false);
    }
  };

  // Sync local form state from store settings when they load/change
  useEffect(() => {
    if (settings && settings.gymName) {
      setGymConfig({
        ...settings,
        gymPlans: settings.gymPlans || ["Monthly", "3 Months", "6 Months", "1 Year"],
        personalPlans: settings.personalPlans || ["PT Monthly - ₹5000", "PT 3 Months - ₹12000"],
        faceMatchThreshold: Number.isFinite(Number(settings.faceMatchThreshold)) && Number(settings.faceMatchThreshold) > 0
          ? Number(settings.faceMatchThreshold)
          : 0.5,
        whatsappDailyCap: Number(settings.whatsappDailyCap) > 0 ? Number(settings.whatsappDailyCap) : 150,
      });
    }
  }, [settings]);

  const handleSave = () => {
    if (!gymConfig.gymName || !gymConfig.gymPhone) {
      showToast(
        "Gym Name and WhatsApp Number are mandatory for initial onboarding!",
        "error",
      );
      return;
    }
    if (windowElectron) {
      windowElectron.ipcRenderer.send("save-settings", gymConfig);
      windowElectron.ipcRenderer.once(
        "save-settings-response",
        (_event, arg) => {
          if (arg.success) {
            showToast("Gym Profile Configuration Saved Successfully!", "success");
            // Refresh centralized store so all pages get updated settings
            refreshAll();
          }
        },
      );
    }
  };

  const addPlan = () => {
    const trimmed = newPlan.trim();
    if (trimmed && !gymConfig.gymPlans.includes(trimmed)) {
      setGymConfig({
        ...gymConfig,
        gymPlans: [...gymConfig.gymPlans, trimmed],
      });
      setNewPlan("");
    }
  };

  const deletePlan = (planToDelete) => {
    setGymConfig({
      ...gymConfig,
      gymPlans: gymConfig.gymPlans.filter((p) => p !== planToDelete),
    });
  };

  const addPTPlan = () => {
    const trimmed = newPTPlan.trim();
    if (trimmed && !gymConfig.personalPlans.includes(trimmed)) {
      setGymConfig({
        ...gymConfig,
        personalPlans: [...gymConfig.personalPlans, trimmed],
      });
      setNewPTPlan("");
    }
  };

  const deletePTPlan = (planToDelete) => {
    setGymConfig({
      ...gymConfig,
      personalPlans: gymConfig.personalPlans.filter((p) => p !== planToDelete),
    });
  };

  return (
    <div className="p-8 space-y-6 bg-[#F8FAFC] min-h-screen font-sans text-slate-800">
      <div className="flex justify-between items-center bg-white border border-slate-200/80 p-5 rounded-2xl shadow-sm">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center text-xl font-bold">
            ⚙️
          </div>
          <div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              SENOVA Software Setup Desk
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure your local business credentials and manage core systemic
              arrays.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              Gym Master Branding Name
            </label>
            <input
              type="text"
              value={gymConfig.gymName}
              onChange={(e) =>
                setGymConfig({ ...gymConfig, gymName: e.target.value })
              }
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
          </div>
          <div>
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              WhatsApp Gateway Phone Number
            </label>
            <input
              type="tel"
              value={gymConfig.gymPhone}
              onChange={(e) =>
                setGymConfig({ ...gymConfig, gymPhone: e.target.value })
              }
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold tracking-wide font-mono text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
            <p className="text-[10px] text-slate-400 font-medium mt-1.5">
              This is just a display label used in outgoing bill/reminder
              text — it does not control which WhatsApp account actually
              sends messages. Use "Reconnect WhatsApp" below to change that.
            </p>
          </div>

          {/* WHATSAPP RELINK — a distinct, more disruptive action from
              "Save Configuration" below: it logs out the currently
              connected WhatsApp number and forces a fresh QR scan. Never
              triggered automatically by editing the label field above. */}
          <div className="md:col-span-2 bg-amber-50/60 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-xs font-black text-amber-700 uppercase tracking-wide">
                Currently Linked WhatsApp Account
              </p>
              <p className="text-sm font-mono font-bold text-slate-800 mt-1">
                {settings?.whatsappLinkedNumber
                  ? `+${settings.whatsappLinkedNumber}`
                  : "Not linked yet"}
              </p>
              <p className="text-[10px] text-slate-500 mt-1">
                Status: <span className="font-bold">{waStatus}</span>
                {settings?.whatsappLinkedNumber &&
                  gymConfig.gymPhone &&
                  !settings.whatsappLinkedNumber.includes(
                    gymConfig.gymPhone.replace(/\D/g, "").slice(-10),
                  ) && (
                    <span className="text-amber-600 font-bold">
                      {" "}
                      — differs from the label above
                    </span>
                  )}
              </p>
            </div>
            <button
              onClick={handleRelinkWhatsApp}
              disabled={relinkBusy}
              className="bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs px-4 py-3 rounded-xl transition-all uppercase tracking-wider whitespace-nowrap"
            >
              {isRelinking || waStatus === "INITIALIZING" || waStatus === "RETRYING"
                ? "Reconnecting…"
                : waStatus === "QR_READY"
                  ? "Awaiting QR Scan…"
                  : "Reconnect WhatsApp"}
            </button>
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              WhatsApp Daily Message Limit
            </label>
            <input
              type="number"
              min="10"
              max="500"
              value={gymConfig.whatsappDailyCap}
              onChange={(e) =>
                setGymConfig({ ...gymConfig, whatsappDailyCap: Number(e.target.value) })
              }
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
            <p className="text-[10px] text-slate-400 font-medium mt-1.5">
              Maximum messages sent per day (default 150, max 500). Messages are sent one at a
              time, 20 to 45 seconds apart, to lower the risk of WhatsApp restricting the number.
            </p>
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              Head Trainer Name
            </label>
            <input
              type="text"
              value={gymConfig.trainerName}
              onChange={(e) =>
                setGymConfig({ ...gymConfig, trainerName: e.target.value })
              }
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
          {/* STANDARD PLAN MANAGER CONTAINER */}
          <div className="space-y-3">
            <h4 className="text-xs font-black text-blue-600 uppercase tracking-widest">
              🎛️ Standard Membership Plans
            </h4>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="e.g. 3 Months"
                value={newPlan}
                onChange={(e) => setNewPlan(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPlan()}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none"
              />
              <button
                onClick={addPlan}
                className="bg-slate-900 text-white text-xs font-bold px-3 py-2 rounded-xl"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {gymConfig.gymPlans.map((p) => (
                <span
                  key={p}
                  className="bg-slate-50 text-slate-700 text-[10px] font-bold px-2.5 py-1 rounded-md border border-slate-200 flex items-center gap-1.5 select-none"
                >
                  <span>{p}</span>
                  <button
                    onClick={() => deletePlan(p)}
                    className="text-slate-400 hover:text-rose-500 font-bold"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* DYNAMIC PERSONAL TRAINING PLANS MANAGER */}
          <div className="space-y-3">
            <h4 className="text-xs font-black text-purple-600 uppercase tracking-widest flex items-center gap-1">
              <span>🏋️‍♂️</span> PT / MENTORSHIP LEDGERS
            </h4>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="e.g. PT Monthly - ₹5000"
                value={newPTPlan}
                onChange={(e) => setNewPTPlan(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPTPlan()}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none"
              />
              <button
                onClick={addPTPlan}
                className="bg-purple-600 text-white text-xs font-bold px-3 py-2 rounded-xl whitespace-nowrap"
              >
                Add Bracket
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {gymConfig.personalPlans.map((pt) => (
                <span
                  key={pt}
                  className="bg-purple-50 text-purple-600 text-[10px] font-black px-2.5 py-1 rounded-md border border-purple-100 flex items-center gap-1.5 select-none"
                >
                  <span>{pt}</span>
                  <button
                    onClick={() => deletePTPlan(pt)}
                    className="text-purple-400 hover:text-rose-500 font-bold"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        <button
          onClick={handleSave}
          className="w-full bg-blue-600 text-white font-bold text-sm py-4 rounded-xl shadow-lg shadow-blue-600/10 hover:bg-blue-700 transition-all uppercase tracking-wider"
        >
          Save Configuration & Initialize Platform
        </button>
      </div>

      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
        <h4 className="text-xs font-black text-blue-600 uppercase tracking-widest flex items-center gap-1">
          <span>🙂</span> Face-Scan Attendance Tuning
        </h4>
        <div>
          <label className="text-xs text-slate-500 block mb-1.5 font-bold">
            Match Threshold ({gymConfig.faceMatchThreshold?.toFixed(2) ?? "0.50"})
          </label>
          <input
            type="range"
            min="0.30"
            max="0.70"
            step="0.01"
            value={gymConfig.faceMatchThreshold ?? 0.5}
            onChange={(e) =>
              setGymConfig({ ...gymConfig, faceMatchThreshold: Number(e.target.value) })
            }
            className="w-full"
          />
          <p className="text-[11px] text-slate-400 font-semibold mt-1.5">
            Lower = stricter match (fewer false accepts, more false rejects).
            Higher = looser match. Default is 0.50; the new value applies the
            next time Face Scan mode is opened (existing sessions keep using
            the threshold they started with — no restart of the app required).
          </p>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
