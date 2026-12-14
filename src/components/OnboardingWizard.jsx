import { useState } from "react";
import { useUI } from "../context/UIContext";
import { DEFAULT_PLANS } from "../../shared/plans.js";
import { IconArrowRight, IconShieldCheck } from "../design/icons";
import { indianMobileDigits } from "../../shared/phone.js";
import DraftPolicies from "./DraftPolicies";
import RecoverySheetButton from "./RecoverySheetButton";
import GymIdentity from "./GymIdentity";
import GymLogoField from "./GymLogoField";
import ProductBrand from "./ProductBrand";
import useGymStore from "../store/gymStore";
const windowElectron = window.electron || null;

const INPUT_CLASS =
  "w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-600 transition-all";

const OnboardingWizard = ({ onWizardComplete, onOpenRecovery }) => {
  const [step, setStep] = useState("MANDATORY_SETUP");
  const [gymForm, setGymForm] = useState({
    gymName: "",
    gymLogo: "",
    gymPhone: "",
    trainerName: "",
    location: "",
  });
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const { showToast } = useUI();
  const refreshLicense = useGymStore((state) => state.refreshLicense);
  const licenseState = useGymStore((state) => state.licenseState);

  const handleSaveSetup = () => {
    if (logoBusy) return;
    if (
      !gymForm.gymName.trim() ||
      !indianMobileDigits(gymForm.gymPhone) ||
      !gymForm.trainerName.trim() ||
      !gymForm.location.trim()
    ) {
      setSetupError("Enter the gym name, a valid Indian mobile number, trainer name and address.");
      return;
    }
    setSetupError("");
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
          gymName: gymForm.gymName.trim(), gymPhone: indianMobileDigits(gymForm.gymPhone),
          ...(gymForm.gymLogo ? { gymLogo: gymForm.gymLogo } : {}),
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

  const profileStep = step === "MANDATORY_SETUP";
  const fields = [
    ["gymName", "Gym name", "e.g. Northside Strength", "text"],
    ["gymPhone", "Gym contact number", "10-digit mobile number", "tel"],
    ["trainerName", "Head trainer", "Full name", "text"],
    ["location", "Gym address", "Area and city", "text"],
  ];
  return (
    <main className="workspace-setup">
      <section className="setup-identity">
        <ProductBrand intro />
        <div className="setup-gym-profile">
          <h1>Set up your gym.</h1>
          {(gymForm.gymName.trim() || gymForm.gymLogo) &&
            <GymIdentity name={gymForm.gymName} logo={gymForm.gymLogo} />}
        </div>
        <p><IconShieldCheck size={19} /> Member records are stored on this computer.</p>
      </section>
      <section className="setup-content">
        <div className="setup-form">
          <div className="setup-steps" aria-label="Setup steps">
            <span aria-current={profileStep ? "step" : undefined}>Gym details</span>
            <IconArrowRight size={14} />
            <span aria-current={!profileStep ? "step" : undefined}>Activation</span>
          </div>
          <h2>{profileStep ? "Tell us about your gym" : "Activate this computer"}</h2>
          {profileStep ? (
            <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); handleSaveSetup(); }}>
              {fields.map(([name, label, placeholder, type]) => (
                <label className="setup-field" key={name}>
                  {label}
                  <input className={INPUT_CLASS} value={gymForm[name]} type={type} placeholder={placeholder} required
                    onChange={(event) => {
                      const value = event.target.value;
                      setGymForm((current) => ({ ...current, [name]: value }));
                    }} />
                  {name === "gymPhone" && <small>Displayed on gym bills and reminders.</small>}
                </label>
              ))}
              <GymLogoField logo={gymForm.gymLogo} busy={logoBusy} onBusyChange={setLogoBusy}
                onChange={(gymLogo) => setGymForm((current) => ({ ...current, gymLogo }))} />
              {setupError && <p className="text-sm text-rose-800" role="alert">{setupError}</p>}
              <button type="submit" className="setup-primary" disabled={logoBusy}>Continue <IconArrowRight size={17} /></button>
            </form>
          ) : (
            <div className="space-y-4">
              {licenseState && !licenseState.readOnly && <button className="setup-primary" disabled={activating} onClick={() => finishSetup()}>
                {licenseState.mode === "unactivated" ? `Continue offline · ${licenseState.daysLeft} days to activate`
                  : licenseState.mode === "trial" ? `Continue trial · ${licenseState.daysLeft} days left` : "Save gym setup"}
              </button>}
              {licenseState?.cloudEnabled && <button className="setup-secondary" disabled={activating} onClick={() => finishSetup("sign-in-cloud-license")}>Activate with Google</button>}
              <label className="setup-field">Offline license key
                <textarea className={INPUT_CLASS} rows={3} value={licenseKey} onChange={(event) => setLicenseKey(event.target.value)}
                  placeholder="Paste the key issued for this computer" />
              </label>
              <button type="button" className="setup-secondary" onClick={() => finishSetup("activate-license")} disabled={!licenseKey.trim() || activating}>Activate license</button>
              <RecoverySheetButton gymName={gymForm.gymName} disabled={activating} />
              <DraftPolicies />
              <button type="button" className="setup-link" disabled={activating} onClick={() => setStep("MANDATORY_SETUP")}>Back to gym details</button>
            </div>
          )}
          <button type="button" className="setup-link" onClick={onOpenRecovery} disabled={activating}>Restore an existing backup</button>
        </div>
      </section>
    </main>
  );
};

export default OnboardingWizard;
