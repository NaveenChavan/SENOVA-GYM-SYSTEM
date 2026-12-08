import { useState } from "react";
import { useUI } from "../context/UIContext";

export default function RecoverySheetButton({ gymName, disabled }) {
  const [saving, setSaving] = useState(false);
  const { showToast } = useUI();

  async function save() {
    if (saving || disabled || !window.electron) return;
    setSaving(true);
    try {
      const result = await window.electron.ipcRenderer.invoke("save-backup-recovery-sheet", gymName);
      if (result?.success) showToast("Recovery sheet saved.", "success");
      else if (!result?.canceled) throw new Error(result?.error || "Could not save the recovery sheet.");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <button type="button" onClick={save} disabled={disabled || saving}
      className="rounded-lg border border-current px-3 py-2 text-sm font-semibold disabled:opacity-60">
      {saving ? "Saving…" : "Save recovery sheet"}
    </button>
  );
}
