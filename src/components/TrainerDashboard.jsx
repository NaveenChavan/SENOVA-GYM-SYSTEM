import React, { useState, useEffect } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import { indianMobileDigits } from "../../shared/phone.js";
import { localDateStr } from "../../shared/dates.js";
import { normalizePlans } from "../../shared/plans.js";
const windowElectron = window.electron || null;

const TrainerDashboard = ({ onViewMembership }) => {
  // Consume from centralized store
  const trainers = useGymStore((state) => state.trainers);
  const members = useGymStore((state) => state.members);
  const plans = useGymStore((state) => state.settings.gymPlans);
  const owner = useGymStore((state) => state.role === "owner");
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast, showConfirm } = useUI();

  const [membership, setMembership] = useState(null);
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [membershipError, setMembershipError] = useState("");
  const [form, setForm] = useState({
    name: "",
    specialization: "Bodybuilding",
    phone: "",
  });

  // null = registering a new trainer; otherwise the id of the trainer being edited.
  const [editingId, setEditingId] = useState(null);
  const emptyForm = { name: "", specialization: "Bodybuilding", phone: "" };

  const showToastRef = React.useRef(showToast);
  React.useEffect(() => { showToastRef.current = showToast; }, [showToast]);

  // Listen for mutation-specific responses (add/delete trainer)
  useEffect(() => {
    if (!windowElectron) return;

    const handleAdd = (_e, arg) => {
      if (arg.success) {
        showToastRef.current("Trainer added.", "success");
        setForm({ name: "", specialization: "Bodybuilding", phone: "" });
        refreshAll();
      } else {
        showToastRef.current(arg.error || "Failed to add trainer.", "error");
      }
    };
    const handleUpdate = (_e, arg) => {
      if (arg.success) {
        showToastRef.current("Trainer updated successfully!", "success");
        setEditingId(null);
        setForm({ name: "", specialization: "Bodybuilding", phone: "" });
        refreshAll();
      } else {
        showToastRef.current(arg.error || "Failed to update trainer.", "error");
      }
    };
    const handleDelete = (_e, arg) => {
      if (arg.success) {
        showToastRef.current("Trainer removed.", "success");
        refreshAll();
      } else {
        showToastRef.current(arg.error || "Failed to delete trainer.", "error");
      }
    };

    windowElectron.ipcRenderer.on("add-trainer-response", handleAdd);
    windowElectron.ipcRenderer.on("update-trainer-response", handleUpdate);
    windowElectron.ipcRenderer.on("delete-trainer-response", handleDelete);

    return () => {
      windowElectron.ipcRenderer.removeListener("update-trainer-response", handleUpdate);
      windowElectron.ipcRenderer.removeListener("add-trainer-response", handleAdd);
      windowElectron.ipcRenderer.removeListener("delete-trainer-response", handleDelete);
    };
  }, [refreshAll]);

  const handleSave = () => {
    const trimmedName = form.name.trim();
    const trimmedPhone = indianMobileDigits(form.phone);

    if (!trimmedName || !trimmedPhone)
      return showToast("Enter the trainer’s name and a valid Indian mobile number.", "error");

    if (!/^[A-Za-z][A-Za-z\s.-]*$/.test(trimmedName))
      return showToast("Name must contain only letters, spaces, dots or hyphens. Numbers are not allowed.", "error");

    if (!windowElectron) return;
    const payload = { name: trimmedName, specialization: form.specialization, phone: trimmedPhone };
    if (editingId !== null) windowElectron.ipcRenderer.send("update-trainer", { id: editingId, ...payload });
    else windowElectron.ipcRenderer.send("add-trainer", payload);
  };

  const startEdit = (trainer) => {
    setEditingId(trainer.id);
    setForm({ name: trainer.name, specialization: trainer.specialization, phone: trainer.phone || "" });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleDeleteTrainer = async (id) => {
    const confirmed = await showConfirm(
      "Delete this trainer? Assigned clients will switch to General Training. Any trainer membership and attendance history will be kept.",
    );
    if (confirmed) {
      if (windowElectron) windowElectron.ipcRenderer.send("delete-trainer", id);
    }
  };

  function membershipAction(trainer) {
    if (!trainer) return null;
    const linked = members.find((member) => member.trainerId === trainer.id);
    if (linked) return <button type="button" className="desk-button" onClick={() => onViewMembership(linked.id)}>Open trainer membership</button>;
    if (!owner) return null;
    return <button type="button" className="desk-button" onClick={() => {
      setMembershipError("");
      setMembership({ trainerId: trainer.id, name: trainer.name, plan: "Staff", startDate: localDateStr(), endDate: "" });
    }}>Add trainer membership</button>;
  }

  async function saveMembership(event) {
    event.preventDefault();
    if (membershipBusy || !windowElectron) return;
    setMembershipBusy(true);
    setMembershipError("");
    try {
      const { trainerId, plan, startDate, endDate } = membership;
      const reply = await windowElectron.ipcRenderer.invoke("create-trainer-membership", { trainerId, plan, startDate, endDate });
      if (!reply.success) throw new Error(reply.error);
      refreshAll();
      showToast("Trainer membership added.", "success");
      setMembership(null);
    } catch (error) {
      setMembershipError(error.message);
    } finally {
      setMembershipBusy(false);
    }
  }

  return (
    <div className="workspace-section space-y-6">
      <header className="workspace-page-title">
        <h2>Trainers</h2>
        <p>Manage trainers and member assignments.</p>
      </header>

      {membership && <div className="fixed inset-0 z-50 grid place-items-center ui-scrim p-4">
        <form role="dialog" aria-modal="true" aria-labelledby="trainer-membership-title" onSubmit={saveMembership}
          className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <h3 id="trainer-membership-title" className="font-bold">Add trainer membership</h3>
            <p className="text-sm text-slate-600">{membership.name} · Complimentary membership</p>
          </div>
          <label className="block text-sm">Plan
            <select className="mt-1 w-full" value={membership.plan} onChange={(event) => setMembership({ ...membership, plan: event.target.value })}>
              <option value="Staff">Staff</option>
              {normalizePlans(plans).filter(({ name }) => name !== "Staff").map(({ name }) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">Start date
              <input className="mt-1 w-full" type="date" required value={membership.startDate}
                onChange={(event) => setMembership({ ...membership, startDate: event.target.value })} />
            </label>
            <label className="text-sm">End date (optional)
              <input className="mt-1 w-full" type="date" min={membership.startDate} value={membership.endDate}
                onChange={(event) => setMembership({ ...membership, endDate: event.target.value })} />
            </label>
          </div>
          {membershipError && <p className="status-danger text-sm" role="alert">{membershipError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="desk-button" disabled={membershipBusy} onClick={() => setMembership(null)}>Cancel</button>
            <button type="submit" className="desk-button desk-primary" disabled={membershipBusy}>Create membership</button>
          </div>
        </form>
      </div>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/80 p-4 rounded-2xl space-y-4 h-fit">
          <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest">
            {editingId !== null ? " Edit Trainer" : " Register New Trainer"}
          </h3>
          <input
            type="text"
            placeholder="Trainer Full Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-600 focus:bg-white transition-all font-semibold"
          />
          <input
            type="tel"
            placeholder="Mobile Number"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-600 focus:bg-white transition-all font-bold"
          />
          <select
            value={form.specialization}
            onChange={(e) =>
              setForm({ ...form, specialization: e.target.value })
            }
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-600 focus:bg-white transition-all font-bold"
          >
            <option>Bodybuilding</option>
            <option>Powerlifting</option>
            <option>Weightlifting</option>
            <option>General Fitness & Fat Loss</option>
          </select>
          <button
            onClick={handleSave}
            className="w-full bg-blue-600 text-white font-bold text-sm py-3.5 rounded-xl hover:bg-blue-700 transition-all uppercase tracking-wider pt-3"
          >
            {editingId !== null ? "Save Changes" : "Add Trainer"}
          </button>
          {editingId !== null && membershipAction(trainers.find(({ id }) => id === editingId))}
          {editingId !== null && (
            <button
              onClick={cancelEdit}
              className="w-full bg-slate-100 text-slate-600 font-bold text-sm py-3 rounded-xl hover:bg-slate-200 transition-all"
            >
              Cancel
            </button>
          )}
        </div>

        <div className="lg:col-span-2 space-y-4">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest px-1">
             Trainers ({trainers.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {trainers.map((t) => (
              <div
                key={t.id}
                className="bg-white border border-slate-200/80 p-4 rounded-2xl space-y-4 flex flex-col justify-between"
              >
                <div>
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-bold text-slate-900 text-base">
                        {t.name}
                      </h4>
                      <p className="text-xs text-slate-400 font-bold tracking-wide">
                        {t.phone}
                      </p>
                    </div>
                    <span className="bg-blue-50 text-blue-600 text-xs font-bold px-2.5 py-0.5 rounded-full border border-slate-200 uppercase">
                      {t.specialization}
                    </span>
                  </div>

                  <div className="border-t border-slate-100 mt-3 pt-3">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                      Mapped Clients ({t.clients?.length || 0}):
                    </p>
                    {!t.clients || t.clients.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">
                        No direct clients linked under this expert track.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-[120px] overflow-y-auto pr-1">
                        {t.clients.map((c, idx) => (
                          <div
                            key={idx}
                            className="bg-slate-50 border border-slate-100 p-2 rounded-xl flex justify-between items-center text-xs"
                          >
                            <span className="font-bold text-slate-800">
                               {c.name}
                            </span>
                            <span className="text-xs text-slate-400 font-bold">
                              {c.phone}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {membershipAction(t)}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md text-xs font-bold">
                    {t.assignedClients || 0} Active Counter
                  </span>
                  <button
                    onClick={() => startEdit(t)}
                    className="text-blue-600 hover:text-blue-700 text-xs font-bold inline-flex items-center gap-1"
                  >
                     Edit
                  </button>
                  <button
                    onClick={() => handleDeleteTrainer(t.id)}
                    className="text-rose-500 hover:text-rose-600 text-xs font-bold inline-flex items-center gap-1"
                  >
                     Delete Trainer
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TrainerDashboard;
