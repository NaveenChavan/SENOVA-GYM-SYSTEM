import { formatDate, formatDateTime, formatMoney } from "../utils/displayFormat";
import { IconDownload, IconDumbbell, IconLock } from "../design/icons";
import React, { useState, useEffect, useRef } from "react";
import useGymStore from "../store/gymStore";
import { MESSAGE_TEMPLATE_KEYS } from "../../shared/messageTemplates.js";
import { useUI } from "../context/UIContext";
import PassphraseModal from "./PassphraseModal";
import UpdateSettings from "./UpdateSettings";
import DraftPolicies from "./DraftPolicies";
import RecoverySheetButton from "./RecoverySheetButton";
import { normalizePlans, validatePlans, DEFAULT_PLANS } from "../../shared/plans.js";
import { normalizeUpiVpa } from "../../shared/upi.js";
import { phoneCaptureAllowed, PHONE_CAPTURE_NETWORK_WARNING } from "../../shared/photoConsent.js";
import { describeBackupHealth } from "../../shared/backupHealth.js";
const windowElectron = window.electron || null;
const templateLabels = {
  bill: "Registration bill", dues_reminder: "Dues reminder", reminder_upcoming: "Expiry approaching",
  reminder_due: "Expiry date reminder", reminder_overdue: "Overdue reminder", welcome: "Welcome message",
  churn: "Member check-in", owner_summary: "Owner daily summary",
};

const SettingsPage = ({ openPlans = false }) => {
  const plansHeading = useRef(null);
  useEffect(() => {
    if (openPlans) plansHeading.current?.focus();
  }, [openPlans]);
  // Consume from centralized store
  const settings = useGymStore((state) => state.settings);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const licenseState = useGymStore((state) => state.licenseState);
  const refreshLicense = useGymStore((state) => state.refreshLicense);
  const { showToast, showConfirm } = useUI();
  const [licenseKey, setLicenseKey] = useState("");
  const [cloudLicenseBusy, setCloudLicenseBusy] = useState(false);
  const [crashSettingsBusy, setCrashSettingsBusy] = useState(false);
  const [staffPin, setStaffPin] = useState("");
  const [staffPinBusy, setStaffPinBusy] = useState(false);

  const [gymConfig, setGymConfig] = useState({
    gymName: "",
    gymLogo: "",
    gymPhone: "",
    trainerName: "",
    upiVpa: "",
    allowPhonePhotoCapture: false,
    gymPlans: DEFAULT_PLANS,
    personalPlans: ["PT Monthly - ₹5000", "PT 3 Months - ₹12000"],
    faceMatchThreshold: 0.5,
    whatsappDailyCap: 150,
    whatsappProvider: "whatsapp-web",
    whatsappLanguage: "en",
    whatsappQuietStart: "21:00",
    whatsappQuietEnd: "08:00",
    whatsappTemplateEnabled: {},
    ownerDailySummary: { enabled: false, phone: "", at: "18:00" },
  });

  const [newPlan, setNewPlan] = useState({ name: "", days: "30", price: "" });
  const [newPTPlan, setNewPTPlan] = useState("");

  // WhatsApp relink state — mirrors the status WhatsAppHistory.jsx tracks,
  // needed here too so the "Reconnect" button can disable itself mid-flow.
  const [waStatus, setWaStatus] = useState("INITIALIZING");
  const [isRelinking, setIsRelinking] = useState(false);

  // Backup & restore: which passphrase prompt is open and whether a call is running.
  const [passphraseMode, setPassphraseMode] = useState(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupTestResult, setBackupTestResult] = useState(null);
  const [cloudBackups, setCloudBackups] = useState(null);
  const [restoreCloudId, setRestoreCloudId] = useState(null);
  const backupHealth = describeBackupHealth(settings?.backupHealth);
  const cloudHealth = licenseState?.cloudEnabled && (settings?.cloudBackupEnabled || settings?.cloudBackupHealth)
    ? describeBackupHealth(settings.cloudBackupHealth, Date.now(), "cloud") : null;
  const tone = [backupHealth, cloudHealth].some((entry) => entry?.tone === "red") ? "red"
    : [backupHealth, cloudHealth].some((entry) => entry?.tone === "amber") ? "amber" : "green";
  const healthColor = {
    green: "border-slate-200 bg-slate-50 text-emerald-800",
    amber: "border-slate-200 bg-slate-50 text-amber-800",
    red: "border-slate-200 bg-slate-50 text-rose-800",
  }[tone];

  useEffect(() => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.send("request-whatsapp-status");

    const handleStatusUpdate = (_event, newStatus) => setWaStatus(newStatus);
    windowElectron.ipcRenderer.on("whatsapp-status-update", handleStatusUpdate);
    return () => {
      windowElectron.ipcRenderer.removeListener("whatsapp-status-update", handleStatusUpdate);
    };
  }, []);

  const relinkBusy = ["INITIALIZING", "RETRYING", "QR_READY", "NOT_CONFIGURED"].includes(waStatus) || isRelinking;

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

  async function saveStaffPin(event) {
    event.preventDefault();
    if (!windowElectron || staffPinBusy) return;
    setStaffPinBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("set-staff-pin", staffPin);
      if (!result.success) throw new Error(result.error);
      setStaffPin("");
      showToast("Staff PIN saved.", "success");
    } catch (error) {
      showToast(error.message || "Could not save the Staff PIN.", "error");
    } finally {
      setStaffPinBusy(false);
    }
  }

  const activateLicenseKey = async () => {
    if (!windowElectron) return;
    const result = await windowElectron.ipcRenderer.invoke("activate-license", licenseKey);
    if (result?.success) {
      showToast("License activated.", "success");
      setLicenseKey("");
      refreshLicense();
    } else {
      showToast(result?.error || "That license key was not accepted.", "error");
    }
  };

  const runCloudLicense = async (channel) => {
    if (!windowElectron || cloudLicenseBusy) return;
    setCloudLicenseBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke(channel);
      if (!result?.success) throw new Error(result?.error || "Could not update the cloud license.");
      await refreshLicense();
      showToast("License updated.", "success");
    } catch (error) {
      showToast(error.message || "Could not update the cloud license.", "error");
    } finally {
      setCloudLicenseBusy(false);
    }
  };

  async function toggleCrashReporting() {
    if (!windowElectron || crashSettingsBusy) return;
    const enabled = !settings?.crashTelemetryEnabled;
    if (enabled && !await showConfirm("Send anonymous crash diagnostics to SENOVA? Reports may include the app and OS versions and code locations. You can turn this off at any time.")) return;
    setCrashSettingsBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("configure-crash-telemetry", enabled);
      if (!result?.success) throw new Error(result?.error || "Could not save crash reporting.");
      showToast(enabled ? "Crash reporting is on." : "Crash reporting is off.", "success");
    } catch (error) {
      showToast(error.message || "Could not save crash reporting.", "error");
    } finally {
      setCrashSettingsBusy(false);
    }
  }

  const runBackupAction = async (channel, args, successMessage) => {
    setBackupBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke(channel, args);
      if (result?.success) showToast(successMessage(result), "success");
      else if (!result?.canceled) showToast(result?.error || "That did not work.", "error");
      if (result?.success || result?.canceled) setPassphraseMode(null);
      refreshAll();
    } catch (err) {
      showToast(err?.message || "That did not work.", "error");
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePassphraseSubmit = (passphrase) => {
    if (!windowElectron) return;
    if (passphraseMode === "backup") {
      runBackupAction("create-backup", { passphrase }, (r) => `Backup saved: ${r.filePath}`);
    } else if (passphraseMode === "restore") {
      runBackupAction("restore-backup", { passphrase }, () => "Backup restored. The app is restarting…");
    } else if (passphraseMode === "cloud-restore") {
      runBackupAction("restore-backup", { passphrase, cloudBackupId: restoreCloudId }, () => "Backup restored. The app is restarting…");
    } else if (passphraseMode === "cloud-upload") {
      runBackupAction("upload-cloud-backup", passphrase, () => {
        setCloudBackups(null);
        return "Encrypted cloud backup verified.";
      });
    } else if (passphraseMode === "auto") {
      runBackupAction("configure-auto-backup", { enabled: true, passphrase }, () => "Automatic daily backup is on.");
    } else if (passphraseMode === "test") {
      runBackupAction("test-backup-recovery", { passphrase }, ({ data }) => {
        setBackupTestResult(data);
        return "Backup recovery test passed.";
      });
    }
  };

  const startRestore = async (cloudId = null) => {
    const confirmed = await showConfirm(
      "Restoring replaces ALL current data (members, payments, attendance, settings) with the backup. The current database is kept as a .bak file next to it. The app restarts afterwards. Continue?",
    );
    if (confirmed) {
      setRestoreCloudId(cloudId);
      setPassphraseMode(cloudId ? "cloud-restore" : "restore");
    }
  };

  async function loadCloudBackups() {
    setBackupBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("list-cloud-backups");
      if (!result?.success) throw new Error(result?.error || "Could not list cloud backups.");
      setCloudBackups(result.data);
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBackupBusy(false);
    }
  }

  const turnOffAutoBackup = () =>
    runBackupAction("configure-auto-backup", { enabled: false }, () => "Automatic backup is off.");

  // Sync local form state from store settings when they load/change
  useEffect(() => {
    if (settings && settings.gymName) {
      setGymConfig({
        ...settings,
        upiVpa: settings.upiVpa || "",
        gymLogo: settings.gymLogo || "",
        allowPhonePhotoCapture: phoneCaptureAllowed(settings),
        gymPlans: normalizePlans(settings.gymPlans),
        personalPlans: settings.personalPlans || ["PT Monthly - ₹5000", "PT 3 Months - ₹12000"],
        faceMatchThreshold: Number.isFinite(Number(settings.faceMatchThreshold)) && Number(settings.faceMatchThreshold) > 0
          ? Number(settings.faceMatchThreshold)
          : 0.5,
        whatsappDailyCap: Number(settings.whatsappDailyCap) > 0 ? Number(settings.whatsappDailyCap) : 150,
        whatsappProvider: settings.whatsappProvider === "whatsapp-cloud" ? "whatsapp-cloud" : "whatsapp-web",
        whatsappLanguage: ["hi", "kn"].includes(settings.whatsappLanguage) ? settings.whatsappLanguage : "en",
        whatsappQuietStart: settings.whatsappQuietStart || "21:00",
        whatsappQuietEnd: settings.whatsappQuietEnd || "08:00",
        whatsappTemplateEnabled: settings.whatsappTemplateEnabled || {},
        ownerDailySummary: settings.ownerDailySummary || { enabled: false, phone: "", at: "18:00" },
      });
    }
  }, [settings]);

  const [logoBusy, setLogoBusy] = useState(false);

  async function chooseLogo(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || logoBusy) return;
    if (!/\.(png|jpe?g|svg)$/i.test(file.name) || file.size > 1024 * 1024) {
      showToast("Choose a PNG, JPG or SVG logo under 1 MB.", "error");
      return;
    }
    setLogoBusy(true);
    let url;
    try {
      const mime = /\.svg$/i.test(file.name) ? "image/svg+xml" : /\.png$/i.test(file.name) ? "image/png" : "image/jpeg";
      // Load as an image, where Chromium disables SVG scripts and external resources.
      // Only the rasterized PNG is saved or sent through IPC.
      const image = new Image();
      url = URL.createObjectURL(file.slice(0, file.size, mime));
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const gymLogo = canvas.toDataURL("image/png");
      setGymConfig((config) => ({ ...config, gymLogo }));
    } catch {
      showToast("Could not open that logo. Choose a valid PNG, JPG or SVG image.", "error");
    } finally {
      if (url) URL.revokeObjectURL(url);
      setLogoBusy(false);
    }
  }

  const handleSave = () => {
    if (logoBusy) return;
    if (!gymConfig.gymName || !gymConfig.gymPhone) {
      showToast(
        "Gym Name and WhatsApp Number are mandatory for initial onboarding!",
        "error",
      );
      return;
    }
    const plans = gymConfig.gymPlans.map((p) => ({
      name: String(p.name).trim(),
      days: Number(p.days),
      price: Number(p.price || 0),
      ...(p.needsReview ? { needsReview: true } : {}),
    }));
    const planError = validatePlans(plans);
    if (planError) {
      showToast(planError, "error");
      return;
    }
    const upiVpa = normalizeUpiVpa(gymConfig.upiVpa);
    if (upiVpa === null) return showToast("Enter a UPI address such as gym@bank, or leave it blank.", "error");
    if (windowElectron) {
      windowElectron.ipcRenderer.send("save-settings", { ...gymConfig, gymPlans: plans, upiVpa });
      windowElectron.ipcRenderer.once(
        "save-settings-response",
        (_event, arg) => {
          if (arg.success) {
            showToast("Settings saved.", "success");
            // Refresh centralized store so all pages get updated settings
            refreshAll();
          } else showToast(arg.error || "Could not save settings.", "error");
        },
      );
    }
  };

  const updateOwnerSummary = (values) => setGymConfig((current) => ({
    ...current,
    ownerDailySummary: { ...current.ownerDailySummary, ...values },
  }));

  const addPlan = () => {
    const name = newPlan.name.trim();
    if (!name) return;
    if (gymConfig.gymPlans.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      showToast(`A plan named "${name}" already exists.`, "error");
      return;
    }
    setGymConfig({
      ...gymConfig,
      gymPlans: [...gymConfig.gymPlans, { name, days: newPlan.days, price: newPlan.price || 0 }],
    });
    setNewPlan({ name: "", days: "30", price: "" });
  };

  const updatePlan = (index, field, value) => {
    setGymConfig({
      ...gymConfig,
      gymPlans: gymConfig.gymPlans.map((p, i) => {
        if (i !== index) return p;
        // Editing the duration counts as the owner confirming it.
        const { needsReview, ...rest } = p;
        return { ...(field === "days" ? rest : { ...rest, ...(needsReview ? { needsReview } : {}) }), [field]: value };
      }),
    });
  };

  const deletePlan = (index) => {
    setGymConfig({
      ...gymConfig,
      gymPlans: gymConfig.gymPlans.filter((_, i) => i !== index),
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

  if (openPlans) {
    return (
      <div className="workspace-section workspace-section-with-footer space-y-4">
        <header className="workspace-page-title">
          <h2>Plans</h2>
          <p>Manage membership durations, prices and personal training plans.</p>
        </header>
        <div className="settings-plans">
          {/* STANDARD PLAN MANAGER CONTAINER */}
          <div className="ui-card space-y-3">
            <h3 ref={plansHeading} tabIndex={-1} className="text-xs font-bold text-blue-600 uppercase tracking-widest">
               Membership plans
            </h3>
            <p className="text-xs text-slate-400 font-medium">
              Each plan has a duration in days and a price. The price pre-fills the amount at
              registration and renewal (you can still change it).
            </p>
            <div className="space-y-2">
              {gymConfig.gymPlans.map((p, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Plan name"
                    value={p.name}
                    onChange={(e) => updatePlan(index, "name", e.target.value)}
                    className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none"
                  />
                  <input
                    type="number"
                    min="1"
                    aria-label="Days"
                    value={p.days}
                    onChange={(e) => updatePlan(index, "days", e.target.value)}
                    className={`w-20 bg-slate-50 border rounded-xl px-2 py-2 text-xs font-bold focus:outline-none ${p.needsReview ? "border-amber-400 bg-slate-50" : "border-slate-200"}`}
                  />
                  <span className="text-xs text-slate-400 font-bold">days</span>
                  <input
                    type="number"
                    min="0"
                    aria-label="Price"
                    value={p.price}
                    onChange={(e) => updatePlan(index, "price", e.target.value)}
                    className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs font-bold focus:outline-none"
                  />
                  <span className="text-xs text-slate-400 font-bold">₹</span>
                  <button
                    onClick={() => deletePlan(index)}
                    className="text-slate-400 hover:text-rose-500 font-bold"
                    title="Remove plan"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {gymConfig.gymPlans.some((p) => p.needsReview) && (
                <p className="text-xs font-bold text-amber-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                   Plans with a highlighted duration were set to 30 days automatically. Check the
                  days, then save.
                </p>
              )}
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                placeholder="New plan name"
                value={newPlan.name}
                onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && addPlan()}
                className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none"
              />
              <input
                type="number"
                min="1"
                placeholder="Days"
                value={newPlan.days}
                onChange={(e) => setNewPlan({ ...newPlan, days: e.target.value })}
                className="w-20 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs font-bold focus:outline-none"
              />
              <input
                type="number"
                min="0"
                placeholder="₹ Price"
                value={newPlan.price}
                onChange={(e) => setNewPlan({ ...newPlan, price: e.target.value })}
                className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs font-bold focus:outline-none"
              />
              <button
                onClick={addPlan}
                className="bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-xl"
              >
                Add
              </button>
            </div>
          </div>

          {/* DYNAMIC PERSONAL TRAINING PLANS MANAGER */}
          <div className="ui-card space-y-3">
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest flex items-center gap-1">
              <span><IconDumbbell size={18} className="inline-block shrink-0" /></span> Personal training plans
            </h4>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="e.g. PT Monthly - ₹5,000"
                value={newPTPlan}
                onChange={(e) => setNewPTPlan(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPTPlan()}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none"
              />
              <button
                onClick={addPTPlan}
                className="desk-button whitespace-nowrap"
              >
                Add training plan
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {gymConfig.personalPlans.map((pt) => (
                <span
                  key={pt}
                  className="bg-slate-50 text-slate-600 text-xs font-bold px-2.5 py-1 rounded-md border border-slate-200 flex items-center gap-1.5 select-none"
                >
                  <span>{pt}</span>
                  <button
                    onClick={() => deletePTPlan(pt)}
                    className="text-slate-600 hover:text-rose-500 font-bold"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      <div className="workspace-sticky-footer">
        <button type="button" onClick={handleSave} className="desk-button desk-primary">Save changes</button>
      </div>
      </div>
    );
  }

  return (
    <div className="workspace-section workspace-section-with-footer space-y-5">
      <header className="workspace-page-title">
        <h2>Settings</h2>
        <p>Manage gym details, attendance, privacy and backups.</p>
      </header>

      <div className="ui-card space-y-5">
        <h3>Gym and communication</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="text-xs text-slate-600 font-bold md:col-span-2">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={gymConfig.allowPhonePhotoCapture}
                onChange={(event) => setGymConfig({ ...gymConfig, allowPhonePhotoCapture: event.target.checked })} />
              Allow phone photo capture
            </span>
            <span className="block mt-1 font-normal">{PHONE_CAPTURE_NETWORK_WARNING}</span>
          </label>
          <label className="text-xs text-slate-500 font-bold">
            Gym UPI address
            <input type="text" placeholder="gym@bank" maxLength={128} value={gymConfig.upiVpa}
              onChange={(event) => setGymConfig({ ...gymConfig, upiVpa: event.target.value })}
              className="mt-1.5 w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm" />
          </label>
          <div>
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              Gym name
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
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold tracking-wide text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
            <p className="text-xs text-slate-400 font-medium mt-1.5">
              This is just a display label used in outgoing bill/reminder
              text — it does not control which WhatsApp account actually
              sends messages. Use "Reconnect WhatsApp" below to change that.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            <span className="workspace-mark" aria-hidden="true">{gymConfig.gymLogo ? <img src={gymConfig.gymLogo} alt="" /> : (gymConfig.gymName.trim()[0] || "G").toLocaleUpperCase()}</span>
            <label className="text-sm font-semibold">Gym logo
              <input className="mt-1 block" type="file" accept=".png,.jpg,.jpeg,.svg" disabled={logoBusy} onChange={chooseLogo} />
              <span className="block text-xs font-normal text-slate-600">PNG, JPG or SVG · 1 MB maximum</span>
            </label>
            {gymConfig.gymLogo && <button type="button" className="desk-button" disabled={logoBusy}
              onClick={() => setGymConfig((config) => ({ ...config, gymLogo: "" }))}>Remove logo</button>}
          </div>

          <label className="text-xs text-slate-600 md:col-span-2">
            Messaging provider
            <select value={gymConfig.whatsappProvider} onChange={(event) => setGymConfig({ ...gymConfig, whatsappProvider: event.target.value })}
              className="mt-1 block rounded-xl border border-slate-200 bg-white p-2 text-sm">
              <option value="whatsapp-web">WhatsApp Web</option>
              <option value="whatsapp-cloud">WhatsApp Cloud API</option>
            </select>
            {gymConfig.whatsappProvider === "whatsapp-cloud" && <span className="mt-1 block">WhatsApp Cloud API is not configured.</span>}
          </label>
          <label className="text-xs text-slate-600 md:col-span-2">
            Message language
            <select value={gymConfig.whatsappLanguage} onChange={(event) => setGymConfig({ ...gymConfig, whatsappLanguage: event.target.value })}
              className="mt-1 block rounded-xl border border-slate-200 bg-white p-2 text-sm">
              <option value="en">English</option>
              <option value="hi">Hindi (draft)</option>
              <option value="kn">Kannada (draft)</option>
            </select>
          </label>

          {/* WHATSAPP RELINK — a distinct, more disruptive action from
              "Save Configuration" below: it logs out the currently
              connected WhatsApp number and forces a fresh QR scan. Never
              triggered automatically by editing the label field above. */}
          <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-amber-700 uppercase tracking-wide">
                Currently Linked WhatsApp Account
              </p>
              <p className="text-sm font-bold text-slate-800 mt-1">
                {settings?.whatsappLinkedNumber
                  ? `+${settings.whatsappLinkedNumber}`
                  : "Not linked yet"}
              </p>
              <p className="text-xs text-slate-500 mt-1">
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
              className="bg-blue-600 hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-xs px-4 py-3 rounded-xl transition-all uppercase tracking-wider whitespace-nowrap"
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
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
            />
            <p className="text-xs text-slate-400 font-medium mt-1.5">
              Maximum messages sent per day (default 150, max 500). Messages are sent one at a
              time, 20 to 45 seconds apart, to lower the risk of WhatsApp restricting the number.
            </p>
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-slate-500 block mb-1.5 font-bold">
              Head trainer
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

        <section className="space-y-3 rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-semibold">Automatic message quiet hours</h3>
          <div className="flex flex-wrap gap-3">
            <label className="text-sm">Start
              <input type="time" value={gymConfig.whatsappQuietStart}
                onChange={(event) => setGymConfig({ ...gymConfig, whatsappQuietStart: event.target.value })}
                className="block rounded-lg border border-slate-200 p-2" />
            </label>
            <label className="text-sm">End
              <input type="time" value={gymConfig.whatsappQuietEnd}
                onChange={(event) => setGymConfig({ ...gymConfig, whatsappQuietEnd: event.target.value })}
                className="block rounded-lg border border-slate-200 p-2" />
            </label>
          </div>
          <fieldset className="grid grid-cols-2 gap-2 text-sm">
            <legend className="mb-2 font-semibold">Message types</legend>
            {MESSAGE_TEMPLATE_KEYS.map((key) => <label key={key} className="flex items-center gap-2">
              <input type="checkbox" checked={gymConfig.whatsappTemplateEnabled[key] !== false} onChange={(event) =>
                setGymConfig({ ...gymConfig, whatsappTemplateEnabled: { ...gymConfig.whatsappTemplateEnabled, [key]: event.target.checked } })} />
              {templateLabels[key]}
            </label>)}
          </fieldset>
        </section>

        <section className="space-y-3 rounded-xl border border-slate-200 p-4">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={gymConfig.ownerDailySummary.enabled}
              onChange={(event) => updateOwnerSummary({ enabled: event.target.checked })} />
            Send an Owner daily summary by WhatsApp
          </label>
          {gymConfig.ownerDailySummary.enabled && <div className="flex flex-wrap gap-3">
            <label className="text-sm">Owner’s mobile number
              <input type="tel" value={gymConfig.ownerDailySummary.phone}
                onChange={(event) => updateOwnerSummary({ phone: event.target.value })}
                className="block rounded-lg border border-slate-200 p-2" />
            </label>
            <label className="text-sm">Send after
              <input type="time" value={gymConfig.ownerDailySummary.at}
                onChange={(event) => updateOwnerSummary({ at: event.target.value })}
                className="block rounded-lg border border-slate-200 p-2" />
            </label>
            <p className="w-full text-xs text-slate-600">Uses local time. Queued summaries wait until quiet hours end.</p>
          </div>}
        </section>

      </div>

      <div className="bg-white border border-slate-200 p-6 rounded-2xl space-y-4">
        <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-1">
          Face-scan attendance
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
          <p className="text-xs text-slate-400 font-semibold mt-1.5">
            Lower = stricter match (fewer false accepts, more false rejects).
            Higher = looser match. Default is 0.50; the new value applies the
            next time Face Scan mode is opened (existing sessions keep using
            the threshold they started with — no restart of the app required).
          </p>
        </div>
      </div>
      <div className="bg-white border border-slate-200 p-6 rounded-2xl space-y-3">
        <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-1">
          <span><IconLock size={18} className="inline-block shrink-0" /></span> License
        </h4>
        <p className="text-xs font-bold text-slate-700">
          {!licenseState ? "Checking…"
            : licenseState.readOnly ? "This PC is in view-and-export mode."
            : licenseState.mode === "unactivated" ? `Activate within ${licenseState.daysLeft} day(s).`
            : licenseState.mode === "trial" ? `Free trial: ${licenseState.daysLeft} day(s) left.`
            : licenseState.mode === "offline-grace" ? `Offline grace: ${licenseState.daysLeft} day(s) left.`
            : `Licensed (${licenseState.plan}). Valid through ${formatDate(licenseState.expiresAt?.slice(0, 10))}.`}
        </p>
        {licenseState?.cloudEnabled && (
          <div className="flex flex-wrap items-center gap-2">
            {licenseState.email && <p className="text-xs text-slate-600">{licenseState.email}</p>}
            <button type="button" disabled={cloudLicenseBusy} onClick={() => runCloudLicense("sign-in-cloud-license")} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">
              {licenseState.email ? "Sign in again with Google" : "Activate with Google"}
            </button>
            {licenseState.email && (
              <button type="button" disabled={cloudLicenseBusy} onClick={() => runCloudLicense("refresh-cloud-license")} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">
                Refresh license
              </button>
            )}
          </div>
        )}
        <textarea
          value={licenseKey}
          onChange={(e) => setLicenseKey(e.target.value)}
          rows={2}
          placeholder="Paste this PC’s offline license key"
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-blue-600"
        />
        <button
          onClick={activateLicenseKey}
          disabled={!licenseKey.trim()}
          className="bg-blue-600 hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-all"
        >
          Activate License
        </button>
      </div>

      <form onSubmit={saveStaffPin} className="bg-white border border-slate-200 p-6 rounded-2xl space-y-3">
        <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest">Staff PIN</h4>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-bold text-slate-600">
            New Staff PIN (6 to 8 digits)
            <input type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,8}" maxLength={8} required value={staffPin} onChange={(event) => setStaffPin(event.target.value)} className="block mt-1 rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </label>
          <button type="submit" disabled={staffPinBusy} className="rounded-xl bg-blue-600 disabled:opacity-60 text-white px-4 py-2.5 text-xs font-bold">Save Staff PIN</button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 p-6 rounded-2xl space-y-4">
        <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-1">
          <span><IconDownload size={18} className="inline-block shrink-0" /></span> Backup & Restore
        </h4>
        <p className="text-xs text-slate-500 font-semibold leading-relaxed">
          Protection for the local database depends on your operating system’s credential store.
          The fallback key offers no reliable protection for stored data. A backup uses a passphrase
          you choose and can be restored on another PC. Keep the passphrase safe.
        </p>
        <section className={`space-y-2 rounded-xl border p-4 ${healthColor}`}>
          <h5 className="font-bold">Backup health</h5>
          <p className="text-sm">{backupHealth.text}</p>
          {settings?.backupHealth?.verifiedAt && <p className="text-sm">
            Last verified {formatDateTime(settings.backupHealth.verifiedAt)}
          </p>}
          {cloudHealth && <p className="text-sm">
            {cloudHealth.text}
            {settings.cloudBackupHealth?.verifiedAt && ` Last verified ${formatDateTime(settings.cloudBackupHealth.verifiedAt)}.`}
          </p>}
          <p className="text-xs">Keep a copy on a USB drive each week and test recovery monthly.</p>
          <button type="button" disabled={backupBusy} onClick={() => { setBackupTestResult(null); setPassphraseMode("test"); }}
            className="rounded-lg border border-current px-3 py-2 text-sm font-semibold">Test backup recovery</button>
          <RecoverySheetButton disabled={backupBusy} />
          {backupTestResult && <p role="status" className="text-sm">
            {backupTestResult.formatVersion === 1 ? "Legacy backup passed the integrity check." : "Backup integrity and totals verified."}
            {" "}{backupTestResult.memberCount} members, {backupTestResult.paymentCount} payments, {formatMoney(backupTestResult.paymentSum)} in the ledger.
          </p>}
        </section>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => setPassphraseMode("backup")}
            disabled={backupBusy}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs px-4 py-3 rounded-xl transition-all"
          >
            Create Backup Now
          </button>
          <button
            onClick={() => startRestore()}
            disabled={backupBusy}
            className="bg-slate-50 hover:bg-slate-50 disabled:opacity-60 text-rose-600 border border-slate-200 font-bold text-xs px-4 py-3 rounded-xl transition-all"
          >
            Restore From Backup
          </button>
        </div>

        <div className="border-t border-slate-100 pt-4 space-y-2">
          <p className="text-xs font-bold text-slate-700">Automatic daily backup</p>
          {settings?.autoBackupEnabled ? (
            <>
              <p className="text-xs text-slate-500 font-semibold">
                On. Folder: <span className="">{settings.autoBackupFolder}</span>
                {" • "}Last backup: <span className="">{settings.autoBackupLast || "not yet"}</span>
                {" • "}Keeps the newest 7.
              </p>
              <button
                onClick={turnOffAutoBackup}
                disabled={backupBusy}
                className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs px-4 py-2.5 rounded-xl transition-all"
              >
                Turn Off
              </button>
            </>
          ) : (
            <button
              onClick={() => setPassphraseMode("auto")}
              disabled={backupBusy}
              className="bg-blue-600 hover:bg-blue-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-all"
            >
              Turn On…
            </button>
          )}
          {settings?.autoBackupError && (
            <p className="text-xs font-bold text-rose-600">Last automatic backup failed: {settings.autoBackupError}</p>
          )}
        </div>
        {licenseState?.cloudEnabled && (
          <section className="border-t border-slate-100 pt-4 space-y-3">
            <h5 className="text-xs font-bold text-slate-700">Encrypted cloud backups</h5>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPassphraseMode("cloud-upload")} disabled={backupBusy || !licenseState.features?.cloudBackup} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">Back up to cloud now</button>
              <button type="button" onClick={loadCloudBackups} disabled={backupBusy || !licenseState.email} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">List cloud backups</button>
              <button type="button" disabled={backupBusy || (!settings?.cloudBackupEnabled && (!settings?.autoBackupEnabled || !licenseState.features?.cloudBackup))}
                onClick={() => runBackupAction("configure-cloud-backup", !settings?.cloudBackupEnabled, () =>
                  settings?.cloudBackupEnabled ? "Automatic cloud backup is off." : "Automatic cloud backup is on.")}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60"
              >{settings?.cloudBackupEnabled ? "Turn off automatic cloud backup" : "Turn on automatic cloud backup"}</button>
            </div>
            {cloudBackups?.length === 0 && <p className="text-xs text-slate-600">No cloud backups found.</p>}
            {cloudBackups?.length > 0 && (
              <ul className="space-y-2">
                {cloudBackups.map(({ id, createdAt, sizeBytes }) => (
                  <li key={id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                    <span>{formatDateTime(createdAt)} · {(sizeBytes / 1_000_000).toFixed(2)} MB</span>
                    <button type="button" onClick={() => startRestore(id)} disabled={backupBusy} className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold disabled:opacity-60">Restore</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {licenseState?.cloudEnabled && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h4 className="text-xs font-bold text-blue-600 uppercase tracking-widest">Crash reporting</h4>
          <p className="text-sm text-slate-700">Send the app and OS versions, an anonymous installation ID, and sanitized crash locations to SENOVA.</p>
          <button type="button" disabled={crashSettingsBusy} onClick={toggleCrashReporting} aria-pressed={Boolean(settings?.crashTelemetryEnabled)}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">
            {settings?.crashTelemetryEnabled ? "Turn off crash reporting" : "Turn on crash reporting"}
          </button>
        </section>
      )}

      <DraftPolicies />
      <UpdateSettings blocked={Boolean(passphraseMode || backupBusy || cloudLicenseBusy || crashSettingsBusy || staffPinBusy || isRelinking)} />

      <div className="workspace-sticky-footer">
        <button type="button" onClick={handleSave} className="desk-button desk-primary">Save changes</button>
      </div>

      {passphraseMode && (
        <PassphraseModal
          title={passphraseMode === "test" ? "Test backup recovery" : passphraseMode === "restore" ? "Restore From Backup"
            : passphraseMode === "cloud-restore" ? "Restore Cloud Backup" : passphraseMode === "cloud-upload" ? "Create Cloud Backup"
              : passphraseMode === "auto" ? "Automatic Backup" : "Create Backup"}
          description={
            passphraseMode === "cloud-restore" ? "Enter the passphrase used to create the selected backup."
              : passphraseMode === "cloud-upload" ? "Choose a passphrase to encrypt the backup before uploading it."
                : ["restore", "test"].includes(passphraseMode)
              ? "Enter the passphrase that was used when this backup was created, then pick the backup file."
              : passphraseMode === "auto"
                ? "Choose a passphrase for the daily backups. Then pick a folder. The operating system’s credential store protects the passphrase on this PC."
                : "Choose a passphrase to protect the backup file. You will then pick the folder to save it in."
          }
          confirm={["backup", "auto", "cloud-upload"].includes(passphraseMode)}
          busy={backupBusy}
          onSubmit={handlePassphraseSubmit}
          onClose={() => setPassphraseMode(null)}
        />
      )}
    </div>
  );
};

export default SettingsPage;
