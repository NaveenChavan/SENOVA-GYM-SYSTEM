import { IconChevronLeft, IconFaceId } from "../design/icons";
import React, { useState, useEffect, useRef } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CameraCapture from "./CameraCapture";
import PhotoConsent from "./PhotoConsent";
import CollectDuesModal from "./CollectDuesModal";
import BalanceCorrectionModal from "./BalanceCorrectionModal";
import MemberProgress from "./MemberProgress";
import useMemberPhoto from "../hooks/useMemberPhoto";
import { localDateStr, addDays, memberStatus, daysRemaining } from "../../shared/dates.js";
import { formatDate, formatDateTime, formatMoney, formatTime } from "../utils/displayFormat";
import { membershipRemaining } from "../utils/memberDisplay";
import { normalizePlans, planDays } from "../../shared/plans.js";
import { indianMobileDigits } from "../../shared/phone.js";

const windowElectron = window.electron || null;

// Dates are YYYY-MM-DD strings compared as strings; a member is valid THROUGH the expiry date.
const getDaysRemaining = (expiryDate) => (expiryDate ? daysRemaining(expiryDate, localDateStr()) : null);

// Recomputes expiryDate from joinDate + the plan's days (from Settings) — used
// so editing the Joining Date or Plan in the profile-edit form keeps Expiry
// Date in sync, exactly like registration/renewal already do.
const calculateExpiry = (plans, plan, joinDate) =>
  addDays(joinDate || localDateStr(), planDays(plans, plan));

const getAvatarStyles = (name) => {
  const letter = name ? name.trim().charAt(0).toUpperCase() : "M";
  return { letter, colorClass: "member-avatar" };
};

const paymentLabels = { registration: "Registration", renewal: "Renewal", dues: "Dues payment", adjustment: "Adjustment", migrated: "Opening balance" };

const MemberProfilePage = ({ onOpenDiet, memberId, onBack, onRenew, onSendReminder }) => {
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const owner = useGymStore((state) => state.role === "owner");
  const { showToast, showConfirm } = useUI();

  const settings = useGymStore((state) => state.settings);
  const gymPlans = normalizePlans(settings.gymPlans);

  const member = members.find((m) => String(m.id) === String(memberId));
  const clearPhotoCache = useGymStore((state) => state.clearPhotoCache);
  const storedPhoto = useMemberPhoto(member?.id, member?.hasPhoto);

  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [isDuesOpen, setIsDuesOpen] = useState(false);
  const [correction, setCorrection] = useState(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [eraseBusy, setEraseBusy] = useState(false);
  const [faceDescriptorState, setFaceDescriptorState] = useState("idle"); // idle|computing|ready|no-face|error
  const [section, setSection] = useState("Overview");
  const [activity, setActivity] = useState(null);
  const [activityError, setActivityError] = useState("");
  const photoDialog = useRef(null);
  const profileActions = useRef(null);
  const headingRef = useRef(null);

  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    if (!member || !windowElectron) return;
    let current = true;
    windowElectron.ipcRenderer.invoke("get-member-activity", Number(member.id)).then((result) => {
      if (!current) return;
      if (!result.success) throw new Error(result.error);
      setActivity(result.data);
      setActivityError("");
    }).catch(() => {
      if (current) setActivityError("Could not load payment and visit history.");
    });
    return () => { current = false; };
  }, [member]);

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
        clearPhotoCache();
        refreshAll();
      } else {
        showToast(arg.error || "Failed to update member.", "error");
      }
    };

    windowElectron.ipcRenderer.on("update-member-response", handleUpdateResponse);
    return () => {
      windowElectron.ipcRenderer.removeListener("update-member-response", handleUpdateResponse);
    };
  }, [refreshAll, showToast, clearPhotoCache]);

  if (!member) {
    return (
      <div className="p-8 space-y-6 bg-slate-50 min-h-screen font-sans text-slate-800">
        <button
          onClick={onBack}
          className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5"
        >
          ← Back to Members Directory
        </button>
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm font-bold text-slate-400">
          Member not found. It may have been deleted.
        </div>
      </div>
    );
  }

  const isTrainer = member.member_type === "trainer";
  const editPlans = isTrainer && !gymPlans.some(({ name }) => name === "Staff") ? [{ name: "Staff" }, ...gymPlans] : gymPlans;
  const avatar = getAvatarStyles(member.name);
  const trainer = trainers.find((t) => String(t.id) === String(member.assignedTrainerId));
  const status = memberStatus(member);
  const daysRemaining = getDaysRemaining(member.expiryDate);

  const startEdit = () => {
    setEditForm({
      ...member,
      assignedTrainerId: member.assignedTrainerId || "None",
      consentGranted: false,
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
    const trimmedPhone = indianMobileDigits(editForm.phone);

    if (!trimmedName || !trimmedPhone)
      return showToast("Enter the member’s name and a valid Indian mobile number.", "error");

    if (!/^[A-Za-z][A-Za-z\s.-]*$/.test(trimmedName))
      return showToast("Name must contain only letters, spaces, dots or hyphens. Numbers are not allowed.", "error");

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
        assignedTrainerId: editForm.assignedTrainerId || "None",
        joinDate: editForm.joinDate || null,
        joinTime: editForm.joinTime || null,
        expiryDate: isTrainer ? (editForm.expiryDate || null) : editForm.expiryDate || calculateExpiry(gymPlans, editForm.plan, editForm.joinDate),
        remindersEnabled: editForm.remindersEnabled === 0 ? 0 : 1,
        photo: editForm._photoChanged ? editForm.photo : undefined,
        photoChanged: editForm._photoChanged === true,
        consentGranted: editForm.consentGranted === true,
        faceDescriptor: editForm.consentGranted && faceDescriptorState === "ready" ? editForm._newFaceDescriptor : null,
      });
    }
  };

  const paymentModes = ["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"];

  async function exportMemberData(format) {
    if (exportBusy || !windowElectron) return;
    setExportBusy(true);
    try {
      const result = await windowElectron.ipcRenderer.invoke("export-member-data", { memberId: Number(member.id), format });
      if (result.success) showToast("Member data saved.", "success");
      else if (!result.canceled) showToast(result.error || "Could not export member data.", "error");
    } catch (error) {
      showToast(error.message || "Could not export member data.", "error");
    } finally {
      setExportBusy(false);
    }
  }

  async function confirmMemberErasure() {
    if (eraseBusy || !windowElectron) return;
    setEraseBusy(true);
    try {
      const confirmed = await showConfirm(`Erase ${member.name} from the current database? This removes their profile, photo, and face-matching data. Payment amounts remain with the name removed. Diet plans and consent receipts are removed. Older backups and external PDFs may still contain copies.`);
      if (!confirmed) return;
      const result = await windowElectron.ipcRenderer.invoke("erase-member", Number(member.id));
      if (!result.success) throw new Error(result.error || "Could not erase the member.");
      clearPhotoCache();
      refreshAll();
      showToast("Member erased from the current database.", "success");
      onBack();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setEraseBusy(false);
    }
  }

  const expiryTone = status === "Expired" ? "Expired" : status === "Active" && daysRemaining !== null && daysRemaining <= 7 ? "Expiring" : status;
  let expiryLabel = "No end date";
  if (status === "Scheduled") expiryLabel = "Membership scheduled";
  else if (status === "Frozen") expiryLabel = "Membership frozen";
  else if (daysRemaining === 0) expiryLabel = "Ends today";
  else if (daysRemaining > 0) expiryLabel = `${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} left`;
  else if (daysRemaining < 0) expiryLabel = `Ended ${Math.abs(daysRemaining)} ${daysRemaining === -1 ? "day" : "days"} ago`;
  const memberSince = activity?.dates?.memberSince || member.joinDate;
  const initials = member.name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join("");

  const pending = Number(member.amountPending) || 0;
  const remaining = membershipRemaining({ ...member, cycleStart: activity?.dates?.cycleStart }, localDateStr());
  const lastVisit = activity?.visits[0];
  const lastVisitLabel = lastVisit
    ? formatDateTime(lastVisit.date, lastVisit.checkInTime)
    : activityError ? "Unavailable" : activity ? "No visits yet" : "Loading…";

  return (
    <article className="member-profile">
      <button type="button" className="member-back" onClick={onBack}><IconChevronLeft size={16} /> Members</button>
      <header className="member-profile-heading">
        <div className="member-profile-header-row">
          <div className="member-profile-identity">
            <button type="button" className="profile-avatar" aria-label={storedPhoto ? "Enlarge member photo" : "Add member photo"}
              onClick={() => storedPhoto ? photoDialog.current.showModal() : startEdit()}>
              {storedPhoto ? <img src={storedPhoto} alt="" /> : initials}
            </button>
            <div>
              <h2 ref={headingRef} tabIndex={-1}>{member.name} {isTrainer && <span className="member-type-label">Trainer</span>}</h2>
              <p>{[member.phone, member.plan, memberSince && `Member since ${formatDate(memberSince)}`].filter(Boolean).join(" · ")}</p>
              <span className="profile-identity-status" data-status={expiryTone}>{expiryTone}</span>
            </div>
          </div>
          {!isEditing && <div className="member-actions profile-header-actions">
            {!isTrainer && <button type="button" className="desk-button desk-primary" onClick={() => onRenew(member)}>Renew membership</button>}
            <details ref={profileActions} className="profile-action-menu" onKeyDown={(event) => {
              if (event.key === "Escape" && profileActions.current.open) {
                profileActions.current.open = false;
                profileActions.current.querySelector("summary").focus();
              }
            }}>
              <summary className="desk-button" aria-label="More member actions">•••</summary>
              <div>
                <button type="button" onClick={() => { profileActions.current.open = false; startEdit(); }}>Edit profile</button>
                {pending > 0 && <button type="button" onClick={() => { profileActions.current.open = false; setIsDuesOpen(true); }}>Collect payment</button>}
                {pending > 0 && member.remindersEnabled === 1 && <button type="button" onClick={async () => {
                  profileActions.current.open = false;
                  if (await showConfirm(`Queue a WhatsApp reminder for ${member.name}?`)) onSendReminder(member);
                }}>Send WhatsApp reminder</button>}
              </div>
            </details>
          </div>}
        </div>
        {member.hasPhoto && !member.hasFaceDescriptor && <p className="profile-photo-warning">No face detected in the saved photo. Retake it in Edit profile to use face-scan attendance.</p>}
      </header>

      <dialog ref={photoDialog} className="profile-photo-dialog" aria-label="Member photo">
        {storedPhoto && <img src={storedPhoto} alt={`${member.name} profile`} />}
        <div className="member-actions">
          <button type="button" className="desk-button" onClick={() => photoDialog.current.close()}>Close</button>
          <button type="button" className="desk-button desk-primary" onClick={() => { photoDialog.current.close(); startEdit(); }}>Change photo</button>
        </div>
      </dialog>

      {isEditing ? (
        <>
          <div className="member-actions">
            <button type="button" className="desk-button desk-primary" onClick={handleSave}>Save changes</button>
            <button type="button" className="desk-button" onClick={cancelEdit}>Cancel</button>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 flex flex-col gap-4">
              {/* LEFT: photo / identity column */}
              <div className="flex flex-col items-start gap-3">
                {(editForm._photoChanged ? editForm.photo : storedPhoto) ? (
                  <img
                    src={editForm._photoChanged ? editForm.photo : storedPhoto}
                    alt={`${member.name} photo`}
                    className="w-20 h-20 rounded-2xl object-cover border border-slate-200 bg-slate-100"
                  />
                ) : (
                  <div
                    className={`w-20 h-20 rounded-2xl flex items-center justify-center font-bold text-5xl ${avatar.colorClass}`}
                  >
                    {avatar.letter}
                  </div>
                )}

                {isEditing && (
                  <>
                    <PhotoConsent checked={Boolean(editForm.consentGranted)} onChange={(consentGranted) => {
                      setEditForm((previous) => ({ ...previous, consentGranted, _photoChanged: consentGranted && previous._photoChanged }));
                      if (!consentGranted) setFaceDescriptorState("idle");
                    }} />
                    <button type="button" disabled={!editForm.consentGranted} onClick={() => setIsCaptureOpen(true)}
                      className="bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-lg hover:bg-blue-600 disabled:opacity-60 transition-all">
                       Retake Photo
                    </button>
                  </>
                )}

                {isEditing && faceDescriptorState === "computing" && (
                  <span className="text-xs font-bold text-blue-500 flex items-center gap-1">
                    <span className="animate-pulse"><IconFaceId size={18} className="inline-block shrink-0" /></span> Analyzing new photo…
                  </span>
                )}
                {isEditing && faceDescriptorState === "no-face" && (
                  <span className="text-xs font-bold text-amber-600">
                     No face detected — retake with a clear, front-facing shot.
                  </span>
                )}
                {isEditing && faceDescriptorState === "ready" && (
                  <span className="text-xs font-bold text-emerald-600">
                    ✓ New face data captured.
                  </span>
                )}

              </div>

              {/* RIGHT: details column */}
              <div className="flex-1">
                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5 font-bold">Age</label>
                      <input
                        type="number"
                        min="5"
                        max="100"
                        value={editForm.age || ""}
                        onChange={(e) => setEditForm({ ...editForm, age: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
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
                            expiryDate: isTrainer ? prev.expiryDate : calculateExpiry(gymPlans, newPlan, prev.joinDate),
                          }));
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                      >
                        {editPlans.map((p) => (
                          <option key={p.name} value={p.name}>{p.name}</option>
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
                            expiryDate: isTrainer ? prev.expiryDate : calculateExpiry(gymPlans, prev.plan, newJoinDate),
                          }));
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5 font-bold">Joining Time</label>
                      <input
                        type="time"
                        value={editForm.joinTime || ""}
                        onChange={(e) => setEditForm({ ...editForm, joinTime: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                        {isTrainer ? "End date (optional)" : "Expiry date"}
                      </label>
                      <input
                        type={isTrainer ? "date" : "text"}
                        readOnly={!isTrainer}
                        min={isTrainer ? editForm.joinDate : undefined}
                        onChange={isTrainer ? (event) => setEditForm({ ...editForm, expiryDate: event.target.value }) : undefined}
                        value={isTrainer ? editForm.expiryDate || "" : formatDate(editForm.expiryDate)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm"
                      />
                    </div>

                    {!isTrainer && <div>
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
                    </div>}
                    <div>
                      <span className="text-xs text-slate-500 block mb-1.5 font-bold">Status</span>
                      <span className="text-sm font-bold">{status}</span>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="flex items-center gap-2 text-xs text-slate-600 font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.remindersEnabled !== 0}
                          onChange={(e) => setEditForm({ ...editForm, remindersEnabled: e.target.checked ? 1 : 0 })}
                        />
                        This member allows WhatsApp messages
                      </label>
                    </div>

                    <div>
                      <span className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Paid (₹)</span>
                      <span className="text-sm font-bold ">{formatMoney(member.amountPaid ?? 0)}</span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Pending (₹)</span>
                      <span className="text-sm font-bold text-rose-600">{formatMoney(member.amountPending ?? 0)}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="member-profile-nav" role="group" aria-label="Member sections">
            {["Overview", "Payments", "Attendance", "Details"].map((label) => (
              <button type="button" key={label} aria-pressed={section === label} onClick={() => setSection(label)}>{label}</button>
            ))}
          </div>
          {section === "Overview" && (
            <>
              <section className="profile-card profile-expiry" aria-label="Membership dates">
                <p>Membership</p>
                <div>
                  <span>{[member.plan, activity?.dates?.cycleStart || member.joinDate ? formatDate(activity?.dates?.cycleStart || member.joinDate) : null].filter(Boolean).join(" · ")}{member.expiryDate && ` to ${formatDate(member.expiryDate)}`}</span>
                  <strong data-status={expiryTone}>{expiryLabel}</strong>
                </div>
                {remaining !== null && <progress className="membership-progress" data-status={expiryTone} aria-label="Membership time remaining" value={remaining} max={100} />}
              </section>
              <dl className="profile-card profile-summary profile-summary-grid">
                <div><dt>Dues</dt><dd className={pending > 0 ? "status-danger" : undefined}>{formatMoney(pending)}</dd></div>
                <div><dt>Last visit</dt><dd>{lastVisitLabel}</dd></div>
                <div><dt>Trainer</dt><dd>{trainer?.name || "General training"}</dd></div>
                <div><dt>Payment method</dt><dd>{member.paymentMode || "—"}</dd></div>
              </dl>
            </>
          )}
          {section === "Payments" && (
            <>
              <dl className="profile-card profile-summary">
                {member.cycleCharge != null && <div><dt>Current membership charge</dt><dd>{formatMoney(member.cycleCharge)}</dd></div>}
                <div><dt>Amount paid</dt><dd>{formatMoney(Number(member.amountPaid) || 0)}</dd></div>
                <div><dt>Outstanding dues</dt><dd className={pending > 0 ? "status-danger" : undefined}>{formatMoney(pending)}</dd></div>
              </dl>
              <section className="profile-card profile-history">
                <h3>Recent payments</h3>
                {activityError ? <p role="alert">{activityError}</p> : !activity ? <p role="status">Loading payments…</p>
                  : !activity.payments.length ? <p>No recorded payments.</p>
                  : <ul>{activity.payments.map((entry) => (
                    <li key={entry.id}><div><strong>{paymentLabels[entry.type] || entry.type}</strong><small>{[formatDate(entry.paidOn), entry.mode].filter(Boolean).join(" · ")}</small></div><strong>{formatMoney(entry.amount)}</strong></li>
                  ))}</ul>}
              </section>
              <div className="member-actions">
                {pending > 0 && <button type="button" className="desk-button desk-primary" onClick={() => setIsDuesOpen(true)}>Collect {formatMoney(pending)}</button>}
                {owner && !isTrainer && <>
                  <button type="button" className="desk-button" onClick={() => setCorrection("collected")}>Correct collected amount</button>
                  <button type="button" className="desk-button" onClick={() => setCorrection("pending")}>Waive or correct pending</button>
                </>}
              </div>
            </>
          )}
          {section === "Attendance" && (
            <section className="profile-card profile-history">
              <h3>Recent visits</h3>
              {activityError ? <p role="alert">{activityError}</p> : !activity ? <p role="status">Loading visits…</p>
                : !activity.visits.length ? <p>No recorded visits.</p>
                : <ul>{activity.visits.map((entry) => (
                  <li key={entry.id}><strong>{formatDate(entry.date)}</strong><span>{formatTime(entry.checkInTime)}</span></li>
                ))}</ul>}
            </section>
          )}
          {section === "Details" && (
            <>
              <dl className="profile-card profile-summary">
                <div><dt>Trainer</dt><dd>{trainer?.name || "General training"}</dd></div>
                <div><dt>Age and sex</dt><dd>{[member.age, member.sex].filter(Boolean).join(" · ") || "—"}</dd></div>
                <div><dt>Member since</dt><dd>{formatDate(activity?.dates?.memberSince || member.joinDate)}</dd></div>
                {member.joinTime && <div><dt>Joining time</dt><dd>{formatTime(member.joinTime)}</dd></div>}
                {member.paymentMode && <div><dt>Payment method</dt><dd>{member.paymentMode}</dd></div>}
              </dl>
              {onOpenDiet && <button onClick={onOpenDiet}>Create diet plan</button>}
              <MemberProgress key={member.id} memberId={member.id} owner={owner} />
              {owner && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-bold text-slate-600">Export member data</span>
                  {["json", "pdf"].map((format) => (
                    <button key={format} type="button" disabled={exportBusy} onClick={() => exportMemberData(format)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
                      {format.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
              {owner && (
                <div className="profile-privacy-action">
                  <button type="button" onClick={confirmMemberErasure} disabled={eraseBusy}>Erase member data</button>
                </div>
              )}


            </>
          )}
        </>
      )}

      {isDuesOpen && (
        <CollectDuesModal
          member={member}
          onClose={() => setIsDuesOpen(false)}
          onDone={() => { setIsDuesOpen(false); refreshAll(); }}
        />
      )}

      {isCaptureOpen && editForm.consentGranted && (
        <CameraCapture
          onCapture={(base64Photo) => {
            handlePhotoCapture(base64Photo);
          }}
          onClose={() => setIsCaptureOpen(false)}
        />
      )}
      {correction && (
        <BalanceCorrectionModal kind={correction} member={member} onClose={() => setCorrection(null)} onDone={() => { setCorrection(null); refreshAll(); }} />
      )}
    </article>
  );
};

export default MemberProfilePage;
