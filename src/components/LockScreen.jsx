import { useEffect, useState } from "react";
import ProductBrand from "./ProductBrand";

const inputClass = "block w-full mt-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm";

function PinRecoveryForm({ onCancel, reloadStatus }) {
  const [info, setInfo] = useState(null);
  const [method, setMethod] = useState("offline");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    window.electron.ipcRenderer.invoke("get-pin-recovery-info").then((result) => {
      if (!active) return;
      if (!result.success) {
        setError(result.error);
        return;
      }
      setInfo(result);
      if (!result.machineHash && result.googleAvailable) setMethod("google");
    }).catch(() => { if (active) setError("Could not load PIN recovery. Try again."); });
    return () => { active = false; };
  }, []);

  async function resetPin(event) {
    event.preventDefault();
    if (busy || !info) return;
    setError("");
    if (pin !== confirmation) return setError("The two PINs must match.");
    setBusy(true);
    try {
      const ipc = window.electron.ipcRenderer;
      const result = method === "google" ? await ipc.invoke("reset-owner-pin-google", pin)
        : await ipc.invoke("reset-owner-pin-offline", { code, pin });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setPin("");
      setConfirmation("");
      setCode("");
      await reloadStatus();
    } catch {
      setError("Could not reset the Owner PIN. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const available = method === "google" ? info?.googleAvailable : Boolean(info?.machineHash);
  return (
    <form onSubmit={resetPin} className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-7 space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">Reset the Owner PIN</h1>
      {info?.machineHash && info?.googleAvailable && (
        <label className="block text-sm font-semibold text-slate-700">
          Recovery method
          <select className={inputClass} value={method} disabled={busy} onChange={(event) => { setMethod(event.target.value); setError(""); }}>
            <option value="offline">Offline reset code</option>
            <option value="google">Linked Google account</option>
          </select>
        </label>
      )}
      {info && !available && <p className="text-sm text-slate-600">PIN recovery is unavailable on this PC. Contact support.</p>}
      {info?.machineHash && method === "offline" && (
        <>
          <p className="text-sm text-slate-600">Give this PC ID to support to request a one-time code valid for 24 hours.</p>
          <code className="block break-all rounded-lg bg-slate-100 p-2 text-xs">{info.machineHash}</code>
          <label className="block text-sm font-semibold text-slate-700">
            Reset code
            <textarea className={inputClass} value={code} onChange={(event) => setCode(event.target.value)} maxLength={16384} rows={2} spellCheck={false} required disabled={busy} />
          </label>
        </>
      )}
      {info?.googleAvailable && method === "google" && <p className="text-sm text-slate-600">Use the Google account already linked to this PC. If prompted to sign in again, sign out of that account in your browser first.</p>}
      {available && (
        <>
          <label className="block text-sm font-semibold text-slate-700">
            New Owner PIN (6 to 8 digits)
            <input className={inputClass} type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(event) => setPin(event.target.value)} pattern="[0-9]{6,8}" maxLength={8} required disabled={busy} />
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            Confirm new PIN
            <input className={inputClass} type="password" inputMode="numeric" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} pattern="[0-9]{6,8}" maxLength={8} required disabled={busy} />
          </label>
          <button type="submit" disabled={busy} className="desk-button desk-primary w-full disabled:opacity-50">
            {busy ? "Waiting for recovery…" : method === "google" ? "Sign in with Google and reset PIN" : "Reset PIN"}
          </button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <button type="button" onClick={onCancel} disabled={busy} className="text-sm font-bold text-blue-700">Back to sign-in</button>
    </form>
  );
}

export default function LockScreen({ status, reloadStatus }) {
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [requestedRole, setRequestedRole] = useState("owner");
  const [showReset, setShowReset] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const needsSetup = status?.needsSetup;

  useEffect(() => {
    const until = Date.now() + (status?.retryAfterMs || 0);
    const update = () => setRemaining(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    update();
    if (until <= Date.now()) return;
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [status]);

  async function submit(event) {
    event.preventDefault();
    if (!status || busy) return;
    setError("");
    if (needsSetup && pin !== confirmation) return setError("The two PINs must match.");
    setBusy(true);
    try {
      const ipc = window.electron.ipcRenderer;
      const trainerId=requestedRole.startsWith("trainer:")?Number(requestedRole.split(":")[1]):undefined;
      const result = needsSetup
        ? await ipc.invoke("setup-owner-pin", pin)
        : await ipc.invoke("unlock-session", { role: trainerId?"trainer":requestedRole, pin,trainerId });
      if (!result.success) setError(result.error);
      setPin("");
      setConfirmation("");
      await reloadStatus();
    } catch {
      setError("Could not open the PIN session. Restart the app and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (showReset) {
    return (
      <main className="min-h-screen grid place-items-center bg-slate-100 p-6">
        <PinRecoveryForm onCancel={() => setShowReset(false)} reloadStatus={reloadStatus} />
      </main>
    );
  }
  return (
    <main className="min-h-screen grid place-items-center bg-slate-100 p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-7 space-y-5">
        <ProductBrand intro />
        <h1 className="text-2xl font-bold text-slate-900">{needsSetup ? "Set the Owner PIN" : "Unlock LiftRoster"}</h1>
        {needsSetup && <p className="text-sm text-slate-600">Choose a PIN with 6 to 8 digits. You can set a separate Staff PIN in Settings.</p>}
        {!needsSetup && (status?.hasStaff||status?.trainers?.length>0) && (
          <label className="block text-sm font-semibold text-slate-700">
            Role
            <select className={inputClass} value={requestedRole} onChange={(event) => setRequestedRole(event.target.value)}>
              <option value="owner">Owner</option>{status.hasStaff&&<option value="staff">Staff (shared PIN)</option>}{status.trainers?.map(t=><option key={t.id} value={"trainer:"+t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
        <label className="block text-sm font-semibold text-slate-700">
          PIN
          <input className={inputClass} type="password" inputMode="numeric" autoComplete={needsSetup ? "new-password" : "current-password"} value={pin} onChange={(event) => setPin(event.target.value)} pattern="[0-9]{6,8}" maxLength={8} required />
        </label>
        {needsSetup && (
          <label className="block text-sm font-semibold text-slate-700">
            Confirm PIN
            <input className={inputClass} type="password" inputMode="numeric" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} pattern="[0-9]{6,8}" maxLength={8} required />
          </label>
        )}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {remaining > 0 && <p className="text-sm text-slate-600">Try again in {remaining} seconds.</p>}
        <button type="submit" disabled={!status || busy || (!needsSetup && remaining > 0)} className="desk-button desk-primary w-full disabled:opacity-50">
          {needsSetup ? "Set PIN and continue" : "Unlock"}
        </button>
        {!needsSetup && status && (
          <button type="button" className="text-sm font-bold text-blue-700" onClick={() => { setPin(""); setError(""); setShowReset(true); }}>Forgot your PIN?</button>
        )}
      </form>
    </main>
  );
}
