import { useEffect, useState } from "react";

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
      const result = needsSetup
        ? await ipc.invoke("setup-owner-pin", pin)
        : await ipc.invoke("unlock-session", { role: requestedRole, pin });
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

  const inputClass = "block w-full mt-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm";
  return (
    <main className="min-h-screen grid place-items-center bg-slate-100 p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-7 shadow-sm space-y-5">
        <h1 className="text-2xl font-black text-slate-900">{needsSetup ? "Set the Owner PIN" : "Unlock SENOVA Gym"}</h1>
        {needsSetup && <p className="text-sm text-slate-600">Choose a PIN with 6 to 8 digits. You can set a separate Staff PIN in Settings.</p>}
        {!needsSetup && status?.hasStaff && (
          <label className="block text-sm font-semibold text-slate-700">
            Role
            <select className={inputClass} value={requestedRole} onChange={(event) => setRequestedRole(event.target.value)}>
              <option value="owner">Owner</option><option value="staff">Staff</option>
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
        <button type="submit" disabled={!status || busy || (!needsSetup && remaining > 0)} className="w-full rounded-xl bg-blue-700 disabled:bg-slate-300 px-4 py-3 text-sm font-bold text-white">
          {needsSetup ? "Set PIN and continue" : "Unlock"}
        </button>
        {!needsSetup && status && (
          <button type="button" className="text-sm font-bold text-blue-700" onClick={() => setShowReset(!showReset)}>Forgot your PIN?</button>
        )}
        {showReset && <p className="text-sm text-slate-600">Offline reset codes are pending. Contact support for help recovering the Owner PIN.</p>}
      </form>
    </main>
  );
}
