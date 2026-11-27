import React, { useState, useEffect, useRef } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CameraCapture from "./CameraCapture";
import CollectDuesModal from "./CollectDuesModal";

const windowElectron = window.electron || null;

const getDaysRemaining = (expiryDate) => {
  if (!expiryDate) return null;
  const diff = Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
  return diff;
};

const getLocalDate = (date) => {
  const d = date || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Same plan → duration mapping used at registration (MembersPage) and
// renewal (MembersList): "3 Months" → 90 days, "6 Months" → 180 days,
// "1 Year"/"...1..." → 365 days, everything else (e.g. "Monthly") → 30 days.
const getPlanDays = (plan) => {
  if (!plan) return 30;
  if (plan.includes("3")) return 90;
  if (plan.includes("6")) return 180;
  if (plan.includes("1") || plan.toLowerCase().includes("year")) return 365;
  return 30;
};

// Recomputes expiryDate from joinDate + plan — used so editing the Joining
// Date or Plan in the profile-edit form keeps Expiry Date in sync, exactly
// like registration/renewal already do.
const calculateExpiry = (plan, joinDate) => {
  const days = getPlanDays(plan);
  const base = joinDate ? new Date(joinDate) : new Date();
  if (isNaN(base.getTime())) return "";
  const expiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return getLocalDate(expiry);
};

const getMemberStatus = (member) => {
  if (member.status === "Frozen") return "Frozen";
  const days = getDaysRemaining(member.expiryDate);
  if (days === null) return member.status;
  if (days < 0) return "Expired";
  return "Active";
};

const getAvatarStyles = (name) => {
  const firstLetter = name ? name.trim().charAt(0).toUpperCase() : "M";
  const bgColors = [
    "bg-blue-50 text-blue-600",
    "bg-purple-50 text-purple-600",
    "bg-amber-50 text-amber-600",
    "bg-rose-50 text-rose-600",
    "bg-emerald-50 text-emerald-600",
    "bg-cyan-50 text-cyan-600",
  ];
  const charCode = firstLetter.charCodeAt(0);
  return {
    letter: firstLetter,
    colorClass: bgColors[charCode % bgColors.length],
  };
};

/**
 * Full-page, standalone member profile view. Reached by clicking a member's
 * name/avatar (or the "Info" button) in MembersList. Two-column layout:
 * photo/identity on the left, editable details on the right. Editing lives
 * entirely here now — MembersList's row-level "Edit Details" action was
 * removed in favor of this page (see MembersList.jsx).
 */
const MemberProfilePage = ({ memberId, onBack }) => {
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast } = useUI();

  const member = members.find((m) => String(m.id) === String(memberId));

  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [isDuesOpen, setIsDuesOpen] = useState(false);
  const [faceDescriptorState, setFaceDescriptorState] = useState("idle"); // idle|computing|ready|no-face|error
  const pendingUpdateRef = useRef(false);

  // Listen for the update response — shared "update-member" channel with
  // MembersList's freeze/renew flows elsewhere in the app, so this only
  // reacts while a save from this page is actually in flight.
  useEffect(() => {
    if (!windowElectron) return;

    const handleUpdateResponse = (_e, arg) => {
      if (!pendingUpdateRef.current) return;
      pendingUpdateRef.current = false;
      if (arg.success) {
        showToast("Member updated successfully!", "success");
        setIsEditing(false);
        refreshAll();
      } else {
        showToast(arg.error || "Failed to update member.", "error");
      }
    };

    windowElectron.ipcRenderer.on("update-member-response", handleUpdateResponse);
    return () => {
      windowElectron.ipcRenderer.removeListener("update-member-response", handleUpdateResponse);
    };
  }, [refreshAll, showToast]);

  if (!member) {
    return (
      <div className="p-8 space-y-6 bg-[#F8FAFC] min-h-screen font-sans text-slate-800">
        <button
          onClick={onBack}
          className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5"
        >
          ← Back to Members Directory
        </button>
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-8 text-center text-sm font-bold text-slate-400">
          Member not found. It may have been deleted.
        </div>
      </div>
    );
  }

  const avatar = getAvatarStyles(member.name);
  const trainer = trainers.find((t) => String(t.id) === String(member.assignedTrainerId));
  const status = getMemberStatus(member);
  const daysRemaining = getDaysRemaining(member.expiryDate);

  const startEdit = () => {
    setEditForm({
      ...member,
      assignedTrainerId: member.assignedTrainerId || "None",
    });
    setFaceDescriptorState("idle");
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setIsEditing(false);
    setEditForm({});
    setFaceDescriptorState("idle");
  };

  // Mirrors MembersList.computeEditPhotoDescriptor / MembersPage's descriptor
  // flow: recompute the face descriptor immediately when the photo is
  // retaken here, instead of leaving a stale one until a later Face Scan
  // backfill.
  const computePhotoDescriptor = async (dataUrl) => {
    setFaceDescriptorState("computing");
    try {
      const lib = await import("../services/faceRecognition");
      await lib.loadModels();
      await lib.warmup();
      const descriptor = await lib.computeDescriptorFromDataUrl(dataUrl);
      if (descriptor) {
        setEditForm((prev) => ({ ...prev, _newFaceDescriptor: lib.descriptorToArray(descriptor) }));
        setFaceDescriptorState("ready");
      } else {
        setEditForm((prev) => ({ ...prev, _newFaceDescriptor: null }));
        setFaceDescriptorState("no-face");
      }
    } catch (error) {
      console.error("[MemberProfilePage] Failed to compute face descriptor on photo retake:", error);
      setEditForm((prev) => ({ ...prev, _newFaceDescriptor: null }));
      setFaceDescriptorState("error");
    }
  };

  const handlePhotoCapture = (base64Photo) => {
    setEditForm((prev) => ({ ...prev, photo: base64Photo, _photoChanged: true }));
    computePhotoDescriptor(base64Photo);
  };

  const handleSave = () => {
    const trimmedName = (editForm.name || "").trim();
    const trimmedPhone = (editForm.phone || "").trim().replace(/^\+91/, "");

    if (!trimmedName || !trimmedPhone)
      return showToast("Name and Mobile Number cannot be empty.", "error");

    if (!/^[A-Za-z][A-Za-z\s.-]*$/.test(trimmedName))
      return showToast("Name must contain only letters, spaces, dots or hyphens. Numbers are not allowed.", "error");

    if (!/^\d{10}$/.test(trimmedPhone))
      return showToast("Mobile number must be exactly 10 digits (numeric only).", "error");

    if (pendingUpdateRef.current) return;

    if (windowElectron) {
      pendingUpdateRef.current = true;
      windowElectron.ipcRenderer.send("update-member", {
        id: editForm.id,
        name: trimmedName,
        phone: trimmedPhone,
        age: editForm.age,
        sex: editForm.sex,
        plan: editForm.plan,
        paymentMode: editForm.paymentMode,
        amountPaid: editForm.amountPaid,
        amountPending: editForm.amountPending,
        status: editForm.status,
        assignedTrainerId: editForm.assignedTrainerId || "None",
        joinDate: editForm.joinDate || null,
        joinTime: editForm.joinTime || null,
        expiryDate: editForm.expiryDate || calculateExpiry(editForm.plan, editForm.joinDate) || null,
        remindersEnabled: editForm.remindersEnabled === 0 ? 0 : 1,
        photo: editForm._photoChanged ? editForm.photo : undefined,
        photoChanged: editForm._photoChanged === true,
        faceDescriptor: faceDescriptorState === "ready" ? editForm._newFaceDescriptor : null,
      });
    }
  };

  const gymPlans = useGymStore.getState().settings.gymPlans || ["Monthly", "3 Months", "6 Months", "1 Year"];
  const paymentModes = ["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"];

  return (
    <div className="p-8 space-y-6 bg-[#F8FAFC] min-h-screen font-sans text-slate-800">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5"
        >
          ← Back to Members Directory
        </button>

        {!isEditing ? (
          <div className="flex items-center gap-2">
            {Number(member.amountPending) > 0 && (
              <button
                type="button"
                onClick={() => setIsDuesOpen(true)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-1.5"
              >
                💰 Collect Dues
              </button>
            )}
            <button
              type="button"
              onClick={startEdit}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-1.5"
            >
              🖊️ Edit Profile
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelEdit}
              className="bg-slate-100 text-slate-600 hover:bg-slate-200 text-xs font-black px-4 py-2.5 rounded-xl transition-all"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-1.5"
            >
              ✓ Save Changes
            </button>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-8 flex flex-col md:flex-row gap-8">
          {/* LEFT: photo / identity column */}
          <div className="md:w-64 shrink-0 flex flex-col items-center text-center gap-4 md:border-r md:border-slate-100 md:pr-8">
            {(isEditing ? editForm.photo : member.photo) ? (
              <img
                src={isEditing ? editForm.photo : member.photo}
                alt={`${member.name} photo`}
                className="w-40 h-40 rounded-2xl object-cover border border-slate-200 bg-slate-100"
              />
            ) : (
              <div
                className={`w-40 h-40 rounded-2xl flex items-center justify-center font-black text-5xl shadow-inner ${avatar.colorClass}`}
              >
                {avatar.letter}
              </div>
            )}

            {isEditing && (
              <button
                type="button"
                onClick={() => setIsCaptureOpen(true)}
                className="bg-slate-900 text-white text-[11px] font-bold px-3 py-2 rounded-lg hover:bg-slate-800 transition-all"
              >
                📷 Retake Photo
              </button>
            )}

            {isEditing && faceDescriptorState === "computing" && (
              <span className="text-[11px] font-bold text-blue-500 flex items-center gap-1">
                <span className="animate-pulse">🧠</span> Analyzing new photo…
              </span>
            )}
            {isEditing && faceDescriptorState === "no-face" && (
              <span className="text-[11px] font-bold text-amber-600">
                ⚠ No face detected — retake with a clear, front-facing shot.
              </span>
            )}
            {isEditing && faceDescriptorState === "ready" && (
              <span className="text-[11px] font-bold text-emerald-600">
                ✓ New face data captured.
              </span>
            )}

            {!isEditing && (
              <>
                <div>
                  <h2 className="text-xl font-black text-slate-900 tracking-tight">
                    {member.name}
                  </h2>
                  <p className="text-sm text-slate-400 font-bold font-mono mt-1">
                    {member.phone}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${status === "Active" ? "bg-emerald-500" : "bg-slate-400"}`}
                  ></span>
                  <span
                    className={`text-[11px] font-black uppercase tracking-wider ${
                      status === "Expired"
                        ? "text-rose-500"
                        : status === "Active"
                        ? "text-emerald-600"
                        : "text-slate-500"
                    }`}
                  >
                    {status}
                  </span>
                </div>
                {member.photo && !member.faceDescriptor && (
                  <span
                    title="No face was detected in this member's registered photo — face-scan attendance won't recognize them until the photo is retaken with a clear, front-facing shot."
                    className="text-[10px] font-black px-2 py-1 rounded bg-amber-50 text-amber-600 border border-amber-100 tracking-tight"
                  >
                    ⚠ No face detected — retake photo
                  </span>
                )}
              </>
            )}
          </div>

          {/* RIGHT: details column */}
          <div className="flex-1">
            {isEditing ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Full Name</label>
                  <input
                    type="text"
                    value={editForm.name || ""}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Mobile Number</label>
                  <input
                    type="text"
                    value={editForm.phone || ""}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Age</label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.age || ""}
                    onChange={(e) => setEditForm({ ...editForm, age: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Sex</label>
                  <select
                    value={editForm.sex || ""}
                    onChange={(e) => setEditForm({ ...editForm, sex: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  >
                    <option value="">—</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Plan</label>
                  <select
                    value={editForm.plan || ""}
                    onChange={(e) => {
                      const newPlan = e.target.value;
                      setEditForm((prev) => ({
                        ...prev,
                        plan: newPlan,
                        expiryDate: calculateExpiry(newPlan, prev.joinDate),
                      }));
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  >
                    {gymPlans.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Assigned Trainer</label>
                  <select
                    value={editForm.assignedTrainerId || "None"}
                    onChange={(e) => setEditForm({ ...editForm, assignedTrainerId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  >
                    <option value="None">None (General Training)</option>
                    {trainers.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Joining Date</label>
                  <input
                    type="date"
                    value={editForm.joinDate || ""}
                    onChange={(e) => {
                      const newJoinDate = e.target.value;
                      setEditForm((prev) => ({
                        ...prev,
                        joinDate: newJoinDate,
                        expiryDate: calculateExpiry(prev.plan, newJoinDate),
                      }));
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Joining Time</label>
                  <input
                    type="time"
                    value={editForm.joinTime || ""}
                    onChange={(e) => setEditForm({ ...editForm, joinTime: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                    Expiry Date <span className="text-slate-400 font-medium">(auto-calculated)</span>
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={editForm.expiryDate || ""}
                    title="Automatically recalculated from Joining Date + Plan."
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono text-slate-500 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Payment Mode</label>
                  <select
                    value={editForm.paymentMode || ""}
                    onChange={(e) => setEditForm({ ...editForm, paymentMode: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  >
                    {paymentModes.map((mode) => (
                      <option key={mode} value={mode}>{mode}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Status</label>
                  <select
                    value={editForm.status || ""}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                  >
                    <option value="Active">Active</option>
                    <option value="Frozen">Frozen</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2 text-xs text-slate-600 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.remindersEnabled !== 0}
                      onChange={(e) => setEditForm({ ...editForm, remindersEnabled: e.target.checked ? 1 : 0 })}
                    />
                    Send automatic WhatsApp expiry reminders to this member
                  </label>
                </div>

                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Paid (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.amountPaid || ""}
                    onChange={(e) => setEditForm({ ...editForm, amountPaid: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Pending (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.amountPending || ""}
                    onChange={(e) => setEditForm({ ...editForm, amountPending: e.target.value })}
                    className="w-full bg-slate-50 border border-rose-200 rounded-xl px-4 py-2.5 text-sm font-bold font-mono text-rose-600 focus:outline-none focus:border-rose-400"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Plan</span>
                  <span className="text-slate-800 font-black text-sm">{member.plan || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Assigned Trainer</span>
                  <span className="text-slate-800 font-black text-sm">
                    {trainer ? trainer.name : "General Training"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Age / Sex</span>
                  <span className="text-slate-800 font-black text-sm">
                    {member.age || "—"} {member.sex ? `• ${member.sex}` : ""}
                  </span>
                </div>

                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Payment Mode</span>
                  <span className="text-slate-800 font-black text-sm">{member.paymentMode || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Joining Date</span>
                  <span className="text-slate-800 font-bold font-mono text-sm">{member.joinDate || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Joining Time</span>
                  <span className="text-slate-800 font-bold font-mono text-sm">{member.joinTime || "—"}</span>
                </div>

                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Expiry Date</span>
                  <span className="text-slate-800 font-bold font-mono text-sm">{member.expiryDate || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Days Remaining</span>
                  <span
                    className={`font-black font-mono text-sm ${
                      (daysRemaining || 0) <= 0
                        ? "text-rose-500"
                        : (daysRemaining || 0) <= 7
                        ? "text-amber-500"
                        : "text-emerald-600"
                    }`}
                  >
                    {daysRemaining !== null ? daysRemaining : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Amount Paid</span>
                  <span className="text-emerald-600 font-black font-mono text-sm">₹{member.amountPaid || "0"}</span>
                </div>

                <div>
                  <span className="text-slate-400 font-bold text-xs block mb-1">Amount Pending</span>
                  <span
                    className={`font-black font-mono text-sm ${
                      Number(member.amountPending) > 0 ? "text-rose-500" : "text-slate-500"
                    }`}
                  >
                    ₹{member.amountPending || "0"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {isDuesOpen && (
        <CollectDuesModal
          member={member}
          onClose={() => setIsDuesOpen(false)}
          onDone={() => { setIsDuesOpen(false); refreshAll(); }}
        />
      )}

      {isCaptureOpen && (
        <CameraCapture
          onCapture={(base64Photo) => {
            handlePhotoCapture(base64Photo);
          }}
          onClose={() => setIsCaptureOpen(false)}
        />
      )}
    </div>
  );
};

export default MemberProfilePage;
