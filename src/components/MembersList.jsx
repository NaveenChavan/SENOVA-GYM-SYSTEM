import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CollectDuesModal from "./CollectDuesModal";
const windowElectron = window.electron || null;

const getLocalDate = (date) => {
  const d = date || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const MembersList = ({ onViewProfile }) => {
  // Consume from centralized store
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const settings = useGymStore((state) => state.settings);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast, showConfirm } = useUI();

  const gymName = settings.gymName || "Your Gym";

  const [searchTerm, setSearchTerm] = useState("");
  const [showOnlyPending, setShowOnlyPending] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState(null);
  const menuBtnRefs = useRef({});
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, openUp: false });

  // BUG FIX: guards against a mutation (delete/update/renew) being sent more
  // than once for the same in-flight action — e.g. a rapid double-click on
  // "Delete"/"Confirm Renewal" before the response arrives and the UI
  // updates. Each send that main.js receives gets its own legitimate reply
  // and its own toast, so multiple sends show up as stacked duplicate
  // notifications even though no single response was ever duplicated.
  // Tracks the specific member id(s) currently being deleted, and whether a
  // freeze/unfreeze update or renew is currently in flight (only one renewal
  // modal can be open at a time, so a single flag is sufficient for that).
  const pendingDeleteIdsRef = useRef(new Set());
  const pendingUpdateRef = useRef(false);
  const pendingRenewRef = useRef(false);

  const MENU_HEIGHT = 220; // approximate max dropdown height in px

  const toggleMenu = useCallback((memberId) => {
    if (menuOpenId === memberId) {
      setMenuOpenId(null);
      return;
    }
    const btn = menuBtnRefs.current[memberId];
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < MENU_HEIGHT;
      setMenuPos({
        top: openUp ? rect.top : rect.bottom + 4,
        left: rect.right - 160, // 160 = w-40 (10rem)
        openUp,
      });
    }
    setMenuOpenId(memberId);
  }, [menuOpenId]);

  const [duesMember, setDuesMember] = useState(null);

  // Renewal modal state
  const [renewMember, setRenewMember] = useState(null);
  const [renewForm, setRenewForm] = useState({
    plan: "",
    paymentMode: "Cash",
    amountPaid: "",
    amountPending: "0",
  });

  const gymPlans = settings.gymPlans || ["Monthly", "3 Months", "6 Months", "1 Year"];
  const paymentModes = ["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"];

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

  // BUG 2 FIX: renders the member's registered photo (member.photo, a base64
  // JPEG data URL persisted by main.js's add-member/update-member handlers)
  // when present, falling back to the existing initial-letter avatar
  // otherwise. Previously this component only ever rendered the
  // initial-letter avatar — member.photo was read (to show the "no face
  // detected" badge) but never bound to an <img>, so the profile photo
  // appeared empty even though it was stored and broadcast correctly end to
  // end (verified in main.js's SELECT * / gymStore.js's response handler).
  const MemberAvatar = ({ member, className }) => {
    const avatar = getAvatarStyles(member.name);
    if (member.photo) {
      return (
        <img
          src={member.photo}
          alt={`${member.name || "Member"} photo`}
          className={`${className} object-cover rounded-full border border-slate-200 bg-slate-100`}
        />
      );
    }
    return (
      <div
        className={`${className} rounded-full flex items-center justify-center font-black shadow-inner ${avatar.colorClass}`}
        aria-hidden="true"
      >
        {avatar.letter}
      </div>
    );
  };

  // Refresh store data whenever MembersList mounts
  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Listen for mutation responses (update/delete) — these are component-specific actions
  useEffect(() => {
    if (!windowElectron) return;

    const handleUpdateResponse = (_e, arg) => {
      pendingUpdateRef.current = false;
      if (arg.success) {
        showToast("Member updated successfully!", "success");
        refreshAll();
      } else {
        showToast(arg.error || "Failed to update member.", "error");
      }
    };

    const handleDeleteResponse = (_e, arg) => {
      // main.js's delete-member-response carries no member id to correlate
      // against, but IPC on a single channel is delivered in send order, so
      // popping the oldest still-pending id off the set here is enough to
      // keep the "how many deletes are actually in flight" count accurate —
      // the guard at the send site (triggerDelete) is what actually prevents
      // the same id from being sent twice; this just keeps bookkeeping
      // consistent so a later real delete for that id isn't blocked forever.
      const [firstPending] = pendingDeleteIdsRef.current;
      if (firstPending !== undefined) pendingDeleteIdsRef.current.delete(firstPending);
      if (arg.success) {
        showToast("Member deleted successfully.", "success");
        refreshAll();
      } else {
        showToast(arg.error || "Failed to delete member.", "error");
      }
    };

    const handleRenewResponse = (_e, arg) => {
      pendingRenewRef.current = false;
      if (arg.success) {
        showToast("Membership renewed successfully!", "success");
        setRenewMember(null);
        refreshAll();
      } else {
        showToast(arg.error || "Failed to renew membership.", "error");
      }
    };

    windowElectron.ipcRenderer.on("update-member-response", handleUpdateResponse);
    windowElectron.ipcRenderer.on("delete-member-response", handleDeleteResponse);
    windowElectron.ipcRenderer.on("renew-member-response", handleRenewResponse);

    // Real outcome of a dues reminder (queued vs not sent), reported by main.js.
    const handleBillResponse = (_e, arg) => {
      if (arg.success) showToast("WhatsApp reminder queued.", "success");
      else showToast(`WhatsApp reminder not sent: ${arg.error || "unknown error"}`, "warning");
    };
    windowElectron.ipcRenderer.on("send-whatsapp-bill-response", handleBillResponse);

    return () => {
      windowElectron.ipcRenderer.removeListener("send-whatsapp-bill-response", handleBillResponse);
      windowElectron.ipcRenderer.removeListener("update-member-response", handleUpdateResponse);
      windowElectron.ipcRenderer.removeListener("delete-member-response", handleDeleteResponse);
      windowElectron.ipcRenderer.removeListener("renew-member-response", handleRenewResponse);
    };
  }, [refreshAll, showToast]);

  const getTrainerBadge = (id) => {
    if (!id || id === "None")
      return {
        name: "GENERAL",
        sub: "TRAINING",
        style: "bg-slate-100 text-slate-500 border-slate-200",
      };
    const match = trainers.find((t) => String(t.id) === String(id));
    if (!match)
      return {
        name: "GENERAL",
        sub: "TRAINING",
        style: "bg-slate-100 text-slate-500 border-slate-200",
      };

    const parts = match.name.toUpperCase().split(" ");
    return {
      name: parts[0] || "EXPERT",
      sub: parts[1] || "",
      style: "bg-purple-50 text-purple-600 border-purple-100",
    };
  };

  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      m.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.phone.includes(searchTerm);
    const matchesPending = showOnlyPending ? Number(m.amountPending) > 0 : true;
    return matchesSearch && matchesPending;
  });

  const sendDuesReminder = (member) => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.send("send-whatsapp-bill", {
      type: "reminder",
      memberId: member.id,
      phone: member.phone,
      name: member.name,
      plan: member.plan,
      amountPaid: member.amountPaid,
      amountPending: member.amountPending || "0",
      expiryDate: member.expiryDate,
      gymName: gymName,
      gymPhone: settings.gymPhone || "",
    });
  };

  const triggerDelete = async (id) => {
    // BUG FIX: block a second delete for the same id while one is already
    // in flight (e.g. rapid double-click before the confirm dialog/menu
    // closes) — see the pendingDeleteIdsRef comment above.
    if (pendingDeleteIdsRef.current.has(id)) return;

    const confirmed = await showConfirm("Delete this record permanently?");
    if (confirmed) {
      if (windowElectron) {
        pendingDeleteIdsRef.current.add(id);
        windowElectron.ipcRenderer.send("delete-member", id);
      }
    }
  };

  const triggerFreeze = (member) => {
    // BUG FIX: this send was never guarded against rapid repeat clicks (the
    // dropdown menu item calls this directly with no confirm step in
    // between), so multiple fast clicks each sent their own "update-member"
    // IPC message — each legitimately replied to once by main.js, stacking
    // up as duplicate "Member updated successfully!" toasts. Guarded the
    // same way the previous edit-details flow was (now moved to
    // MemberProfilePage) since both ultimately hit "update-member-response".
    if (pendingUpdateRef.current) return;
    const newStatus = member.status === "Frozen" ? "Active" : "Frozen";
    if (windowElectron) {
      pendingUpdateRef.current = true;
      windowElectron.ipcRenderer.send("update-member", {
        ...member,
        status: newStatus,
      });
    }
  };

  // ─── RENEWAL FUNCTIONS ────────────────────────────────────

  const getDaysRemaining = (expiryDate) => {
    if (!expiryDate) return null;
    const diff = Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const getMemberStatus = (member) => {
    if (member.status === "Frozen") return "Frozen";
    const days = getDaysRemaining(member.expiryDate);
    if (days === null) return member.status;
    if (days < 0) return "Expired";
    return "Active";
  };

  const getPlanDays = (plan) => {
    if (!plan) return 30;
    if (plan.includes("3")) return 90;
    if (plan.includes("6")) return 180;
    if (plan.includes("1") || plan.toLowerCase().includes("year")) return 365;
    return 30;
  };

  const calculateExpiry = (plan, startDate) => {
    const days = getPlanDays(plan);
    const base = startDate ? new Date(startDate) : new Date();
    if (isNaN(base.getTime())) return "";
    const expiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
    return getLocalDate(expiry);
  };

  const openRenewModal = (member) => {
    const today = getLocalDate();
    setRenewMember(member);
    setRenewForm({
      plan: gymPlans[0] || "Monthly",
      paymentMode: "Cash",
      amountPaid: "",
      amountPending: "0",
      startDate: today,
      notes: "",
    });
  };

  const handleRenew = () => {
    // BUG FIX: block a second submit while this renewal is already in flight.
    if (pendingRenewRef.current) return;

    if (!renewForm.amountPaid && renewForm.amountPaid !== 0) {
      return showToast("Amount Paid is required for renewal.", "error");
    }
    if (!renewForm.startDate) {
      return showToast("Membership Start Date is required.", "error");
    }
    if (!renewForm.plan) {
      return showToast("Please select a membership plan.", "error");
    }

    // Active members: extend from current expiry. Expired members: calculate from start date.
    const daysLeft = getDaysRemaining(renewMember.expiryDate);
    const isActive = daysLeft !== null && daysLeft > 0;
    const baseDate = isActive ? renewMember.expiryDate : renewForm.startDate;
    const newExpiry = calculateExpiry(renewForm.plan, baseDate);

    if (!newExpiry) {
      return showToast("Invalid date. Please check.", "error");
    }

    if (windowElectron) {
      pendingRenewRef.current = true;
      windowElectron.ipcRenderer.send("renew-member", {
        id: renewMember.id,
        plan: renewForm.plan,
        paymentMode: renewForm.paymentMode,
        amountPaid: renewForm.amountPaid,
        amountPending: renewForm.amountPending || "0",
        expiryDate: newExpiry,
        startDate: isActive ? renewMember.expiryDate : renewForm.startDate,
        notes: renewForm.notes || "",
      });
    }
  };

  return (
    <div className="p-8 space-y-6 bg-[#F8FAFC] min-h-screen font-sans text-slate-800">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-[#F8FAFC] pb-2">
        <div className="space-y-1">
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            Registered Client Directories
          </h2>
          <p className="text-xs text-slate-400 font-medium">
            Execute modifications, track udhaari logs, or trigger instant
            notification alerts.
          </p>
        </div>

        <div className="flex items-center gap-3 w-full lg:w-auto">
          <button
            onClick={() => setShowOnlyPending(!showOnlyPending)}
            className={`font-bold text-xs py-2.5 px-4 rounded-xl shadow-sm transition-all flex items-center gap-2 border ${
              showOnlyPending
                ? "bg-rose-50 text-rose-600 border-rose-200"
                : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
            }`}
          >
            <span>🎛️</span> Filter By Pending Dues
          </button>

          <div className="relative w-full lg:w-72">
            <span className="absolute left-3.5 top-3.5 text-slate-400 text-xs">
              🔍
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Name or Mobile..."
              className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-4 py-2.5 text-xs font-semibold focus:outline-none focus:border-blue-600 transition-all shadow-sm text-slate-800"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="w-full">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-400 text-[10px] sm:text-[11px] font-bold uppercase tracking-widest bg-[#F8FAFC]/60 select-none">
                <th className="py-4 px-4 sm:px-6 font-bold text-slate-400">
                  Client Identity
                </th>
                <th className="py-4 px-4 sm:px-6 font-bold text-slate-400">
                  Assigned Trainer
                </th>
                <th className="py-4 px-4 sm:px-6 font-bold text-slate-400">
                  Ledger Statement
                </th>
                <th className="py-4 px-4 sm:px-6 font-bold text-slate-400">
                  Account Status
                </th>
                <th className="py-4 px-4 sm:px-6 text-right font-bold text-slate-400">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="text-xs font-semibold divide-y divide-slate-100 text-slate-700">
              {filteredMembers.map((member) => {
                const coach = getTrainerBadge(member.assignedTrainerId);

                return (
                  <React.Fragment key={member.id}>
                  <tr
                    className="hover:bg-slate-50/30 transition-all"
                  >
                    <td className="py-4 px-4 sm:px-6">
                      <button
                        type="button"
                        onClick={() => onViewProfile && onViewProfile(member.id)}
                        className="flex items-center space-x-3.5 text-left rounded-lg -m-1 p-1 hover:bg-slate-100/70 transition-all cursor-pointer"
                        title="Click to view full profile"
                      >
                        <MemberAvatar
                          member={member}
                          className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 text-xs"
                        />
                        <div>
                          <p className="font-extrabold text-slate-900 text-sm truncate max-w-[120px]">
                            {member.name}
                          </p>
                          <p className="text-[11px] text-slate-400 font-bold font-mono tracking-wide mt-0.5">
                            {member.phone}
                          </p>
                          {member.photo && !member.faceDescriptor && (
                            <span
                              title="No face was detected in this member's registered photo — face-scan attendance won't recognize them until the photo is retaken with a clear, front-facing shot."
                              className="inline-block mt-1 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-100 tracking-tight"
                            >
                              ⚠ No face detected — retake photo
                            </span>
                          )}
                        </div>
                      </button>
                    </td>

                    <td className="py-4 px-4 sm:px-6">
                      <div className="flex flex-col space-y-0.5 items-start">
                        <span
                          className={`text-[9px] font-black px-2 py-0.5 rounded border tracking-wider text-center min-w-[70px] ${coach.style}`}
                        >
                          {coach.name}
                        </span>
                        {coach.sub && (
                          <span
                            className={`text-[9px] font-black px-2 py-0.5 rounded border tracking-wider text-center min-w-[70px] ${coach.style}`}
                          >
                            {coach.sub}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-4 px-4 sm:px-6 font-sans">
                      <p className="text-slate-500 font-bold">
                        Paid:{" "}
                        <span className="text-emerald-500 font-extrabold font-mono">
                          ₹{member.amountPaid || "0"}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400 font-bold font-mono mt-0.5">
                        Pending:{" "}
                        <span
                          className={
                            Number(member.amountPending) > 0
                              ? "text-rose-500 font-black"
                              : "text-slate-400 font-bold"
                          }
                        >
                          ₹{member.amountPending || "0"}
                        </span>
                      </p>
                    </td>

                    <td className="py-4 px-4 sm:px-6">
                      <div className="flex items-center space-x-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${member.status === "Active" ? "bg-emerald-500" : "bg-slate-400"}`}
                        ></span>
                        <span
                          className={`text-[10px] font-black uppercase tracking-wider ${member.status === "Active" ? "text-emerald-600" : "text-slate-500"}`}
                        >
                          {member.status}
                        </span>
                      </div>
                    </td>

                    <td className="py-4 px-4 sm:px-6 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                        <button
                          onClick={() => onViewProfile && onViewProfile(member.id)}
                          className="bg-slate-50 text-slate-600 hover:bg-slate-100 px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 text-[10px] sm:text-[11px] font-black transition-all flex items-center gap-1"
                        >
                          📋 Info
                        </button>
                        <button
                          onClick={() => openRenewModal(member)}
                          className="bg-emerald-50/60 text-emerald-600 hover:bg-emerald-100/80 px-2 sm:px-2.5 py-1.5 rounded-lg border border-emerald-100 text-[10px] sm:text-[11px] font-black transition-all flex items-center gap-1"
                        >
                          🔄 Renew
                        </button>
                        <div className="relative">
                          <button
                            ref={(el) => { menuBtnRefs.current[member.id] = el; }}
                            onClick={() => toggleMenu(member.id)}
                            className="bg-slate-50 text-slate-500 hover:bg-slate-100 w-7 h-7 rounded-lg border border-slate-200 text-sm font-black transition-all flex items-center justify-center"
                          >
                            ⋮
                          </button>
                          {menuOpenId === member.id && createPortal(
                            <>
                            <div className="fixed inset-0 z-[9998]" onClick={() => setMenuOpenId(null)}></div>
                            <div
                              className="fixed z-[9999] bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 w-40"
                              style={{
                                top: menuPos.openUp ? undefined : `${menuPos.top}px`,
                                bottom: menuPos.openUp ? `${window.innerHeight - menuPos.top + 4}px` : undefined,
                                left: `${menuPos.left}px`,
                              }}
                            >
                              {Number(member.amountPending) > 0 && (
                                <button
                                  onClick={() => { setDuesMember(member); setMenuOpenId(null); }}
                                  className="w-full text-left px-3.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-emerald-50 hover:text-emerald-600 transition-all flex items-center gap-2"
                                >
                                  💰 Collect Dues
                                </button>
                              )}
                              {Number(member.amountPending) > 0 && (
                                <button
                                  onClick={() => { sendDuesReminder(member); setMenuOpenId(null); }}
                                  className="w-full text-left px-3.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-600 transition-all flex items-center gap-2"
                                >
                                  💬 Send Reminder
                                </button>
                              )}
                              <button
                                onClick={() => { triggerFreeze(member); setMenuOpenId(null); }}
                                className="w-full text-left px-3.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-orange-50 hover:text-orange-600 transition-all flex items-center gap-2"
                              >
                                ❄️ {member.status === "Frozen" ? "Unfreeze" : "Freeze"}
                              </button>
                              <button
                                onClick={() => { triggerDelete(member.id); setMenuOpenId(null); }}
                                className="w-full text-left px-3.5 py-2 text-[11px] font-bold text-rose-500 hover:bg-rose-50 transition-all flex items-center gap-2"
                              >
                                🗑️ Delete
                              </button>
                            </div>
                            </>,
                            document.body
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                  </React.Fragment>
                );
              })}
              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <span className="text-3xl">📭</span>
                      <p className="font-bold text-sm text-slate-500">No members found</p>
                      <p className="text-xs text-slate-400">
                        {searchTerm || showOnlyPending
                          ? "Try clearing the search or filter"
                          : "New members can be added from 'Register Member' in the sidebar"}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {duesMember && (
        <CollectDuesModal
          member={duesMember}
          onClose={() => setDuesMember(null)}
          onDone={() => { setDuesMember(null); refreshAll(); }}
        />
      )}

      {/* ─── RENEWAL MODAL ──────────────────────────────────── */}
      {renewMember && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg mx-4 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black text-slate-900">Renew Membership</h3>
                <p className="text-xs text-slate-400 font-semibold mt-0.5">
                  {renewMember.name} • {renewMember.phone}
                </p>
              </div>
              <button
                onClick={() => setRenewMember(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {/* Current Membership Info */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Current Membership</h4>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Plan:</span>
                  <span className="font-bold text-slate-700">{renewMember.plan || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Status:</span>
                  <span className={`font-black ${getMemberStatus(renewMember) === "Active" ? "text-emerald-600" : getMemberStatus(renewMember) === "Expired" ? "text-rose-500" : "text-slate-500"}`}>
                    {getMemberStatus(renewMember)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Joined:</span>
                  <span className="font-bold text-slate-700 font-mono">{renewMember.joinDate || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Expiry:</span>
                  <span className="font-bold text-slate-700 font-mono">{renewMember.expiryDate || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Days Left:</span>
                  <span className={`font-black font-mono ${(getDaysRemaining(renewMember.expiryDate) || 0) <= 0 ? "text-rose-500" : (getDaysRemaining(renewMember.expiryDate) || 0) <= 7 ? "text-amber-500" : "text-emerald-600"}`}>
                    {getDaysRemaining(renewMember.expiryDate) !== null ? getDaysRemaining(renewMember.expiryDate) : "—"}
                  </span>
                </div>
                {renewMember.joinTime && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold">Join Time:</span>
                    <span className="font-bold text-slate-700 font-mono">{renewMember.joinTime}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Renewal Form */}
            <div className="space-y-4">
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">New Plan</label>
                <select
                  value={renewForm.plan}
                  onChange={(e) => setRenewForm({ ...renewForm, plan: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                >
                  {gymPlans.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">Membership Start Date</label>
                <input
                  type="date"
                  value={renewForm.startDate}
                  onChange={(e) => setRenewForm({ ...renewForm, startDate: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3">
                <p className="text-[11px] font-bold text-blue-600">
                  📅 New Expiry: <span className="font-mono font-black">{(() => {
                    const daysLeft = getDaysRemaining(renewMember.expiryDate);
                    const isActive = daysLeft !== null && daysLeft > 0;
                    const baseDate = isActive ? renewMember.expiryDate : renewForm.startDate;
                    return calculateExpiry(renewForm.plan, baseDate) || "—";
                  })()}</span>
                  <span className="text-blue-400 ml-2">
                    ({getPlanDays(renewForm.plan)} days from {getDaysRemaining(renewMember.expiryDate) > 0 ? "current expiry" : "start date"})
                  </span>
                </p>
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">Payment Mode</label>
                <select
                  value={renewForm.paymentMode}
                  onChange={(e) => setRenewForm({ ...renewForm, paymentMode: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                >
                  {paymentModes.map((mode) => (
                    <option key={mode} value={mode}>{mode}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Paid (₹)</label>
                  <input
                    type="number"
                    value={renewForm.amountPaid}
                    onChange={(e) => setRenewForm({ ...renewForm, amountPaid: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">Amount Pending (₹)</label>
                  <input
                    type="number"
                    value={renewForm.amountPending}
                    onChange={(e) => setRenewForm({ ...renewForm, amountPending: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono focus:outline-none focus:border-blue-600"
                    placeholder="0"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">Notes <span className="text-slate-300">(optional)</span></label>
                <input
                  type="text"
                  value={renewForm.notes}
                  onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold focus:outline-none focus:border-blue-600"
                  placeholder="e.g. Discount applied, late renewal"
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setRenewMember(null)}
                className="flex-1 px-4 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-200 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleRenew}
                className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-600/20"
              >
                Confirm Renewal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MembersList;
