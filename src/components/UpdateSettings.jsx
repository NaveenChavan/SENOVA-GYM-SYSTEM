import { useEffect, useState } from "react";
import { useUI } from "../context/UIContext";

export default function UpdateSettings({ blocked }) {
  const { showConfirm, showToast } = useUI();
  const [update, setUpdate] = useState(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    let mounted = true;
    async function load() {
      const status = await ipc.invoke("get-app-update-status").catch(() => null);
      if (mounted) setUpdate(status);
    }
    const unsubscribe = ipc.on("app-update-change", load);
    void load();
    return () => { mounted = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    ipc?.send("set-update-settings-open", !blocked);
    return () => ipc?.send("set-update-settings-open", false);
  }, [blocked]);

  async function run(install) {
    if (working || blocked) return;
    setWorking(true);
    try {
      if (install && !await showConfirm("Restart SENOVA Gym and install the verified update? Save your work before continuing.")) return;
      const result = await window.electron.ipcRenderer.invoke(install ? "install-app-update" : "check-app-update");
      if (!result?.success) throw new Error(result?.error || "The update could not be started.");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setWorking(false);
    }
  }

  if (!update) return null;
  const ready = update.status === "ready";
  const busy = working || ["checking", "installing"].includes(update.status);
  const details = {
    idle: "Check for an update.",
    checking: "Checking and downloading updates…",
    current: "SENOVA Gym is up to date.",
    ready: `Version ${update.version} is verified and ready to install.`,
    failed: update.error,
    installing: "Restarting to install the update…",
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
      <h4 className="text-xs font-black text-blue-600 uppercase tracking-widest">Software updates</h4>
      <p className="text-sm text-slate-700" role="status">{details[update.status]}</p>
      <button type="button" onClick={() => run(ready)} disabled={blocked || busy}
        className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-60">
        {ready ? "Restart to update" : "Check for updates"}
      </button>
    </section>
  );
}
