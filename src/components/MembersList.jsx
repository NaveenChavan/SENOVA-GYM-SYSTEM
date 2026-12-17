import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CollectDuesModal from "./CollectDuesModal";
import MemberProfilePage from "./MemberProfilePage";
import MemberAttention from "./MemberAttention";
import { formatDate, formatMoney, formatTime } from "../utils/displayFormat";
import { membersNeedingAttention } from "../utils/memberDisplay";
import { IconPlus, IconSearch, IconUsers } from "../design/icons";
import PageControls from "./ui/PageControls";
import { pageRange } from "../../shared/pagination.js";
import MemberImportWizard from "./MemberImportWizard";
import MembershipPriceFields from "./MembershipPriceFields";
import { membershipCharge, outstandingFor, pricedTrainingOptions } from "../../shared/membershipPricing.js";
import PaymentUpiQr from "./PaymentUpiQr";
import PaymentReceiptDialog from "./PaymentReceiptDialog";
import { localDateStr, addDays, isExpired, daysRemaining, memberStatus } from "../../shared/dates.js";
import { normalizePlans, planDays, planPrice } from "../../shared/plans.js";
import { matchesMemberSearch } from "../../shared/phone.js";
const windowElectron = window.electron || null;

const MembersList = ({ onOpenDiet, selectedMemberId, onViewProfile, onCloseProfile, onRegister, requestedAction, onActionHandled }) => {
  // Consume from centralized store
  const members = useGymStore((state) => state.members);
  const membersError = useGymStore((state) => state.membersError);
  const membersLoading = useGymStore((state) => state.membersLoading);
  const refreshMembers = useGymStore((state) => state.refreshMembers);
  const settings = useGymStore((state) => state.settings);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const owner = useGymStore((state) => state.role === "owner");
  const { showToast, showConfirm } = useUI();

  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all");
  const [menuOpenId, setMenuOpenId] = useState(null);
  const menuBtnRefs = useRef({});
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, openUp: false });

  useEffect(() => {
    if (menuOpenId === null) return;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setMenuOpenId(null);
      menuBtnRefs.current[menuOpenId]?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpenId]);

  // BUG FIX: guards against a mutation (delete/update/renew) being sent more
  // than once for the same in-flight action — e.g. a rapid double-click on
  // "Delete"/"Confirm renewal" before the response arrives and the UI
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
        left: Math.max(8, rect.right - 160),
        openUp,
      });
    }
    setMenuOpenId(memberId);
  }, [menuOpenId]);

  const [duesMember, setDuesMember] = useState(null);
  const [renewalReceipt, setRenewalReceipt] = useState(null);
  const [showImport, setShowImport] = useState(false);

  // Renewal modal state
  const [renewMember, setRenewMember] = useState(null);
  const [renewForm, setRenewForm] = useState({
    plan: "",
    paymentMode: "Cash",
    amountPaid: "",
    charge: "",
    trainingPlan: "",
  });
  const gymPlans = useMemo(() => normalizePlans(settings.gymPlans), [settings.gymPlans]);
  const training = pricedTrainingOptions(settings.personalPlans);
  const extra = training.find(({ name }) => name === renewForm.trainingPlan)?.price ?? 0;
  const renewalCharge = membershipCharge(gymPlans, renewForm.plan, extra, renewForm.charge);
  const renewalOutstanding = outstandingFor(renewalCharge, renewForm.amountPaid);


  const paymentModes = ["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"];

  // Refresh store data whenever MembersList mounts
  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Listen for delete and renewal responses sent to this screen.
  useEffect(() => {
    if (!windowElectron) return;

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
        setRenewalReceipt(arg.receipt);
        refreshAll();
      } else {
        showToast(arg.error || "Failed to renew membership.", "error");
      }
    };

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
      windowElectron.ipcRenderer.removeListener("delete-member-response", handleDeleteResponse);
      windowElectron.ipcRenderer.removeListener("renew-member-response", handleRenewResponse);
    };
  }, [refreshAll, showToast]);

  const today = localDateStr();
  const searchableMembers = members.filter((member) => matchesMemberSearch(member, searchTerm));
  const expiring = [];
  const expired = [];
  const dues = [];
  for (const member of searchableMembers) {
    const status = memberStatus(member, today);
    const days = daysRemaining(member.expiryDate, today);
    if (status === "Expired") expired.push(member);
    if (status === "Active" && days !== null && days <= 7) expiring.push(member);
    if (Number(member.amountPending) > 0) dues.push(member);
  }
  const filters = [
    ["all", "All", searchableMembers],
    ["expiring", "Expiring", expiring],
    ["expired", "Expired", expired],
    ["dues", "Dues", dues],
  ];
  const filteredMembers = filters.find(([id]) => id === filter)[2];

  const pagination = pageRange(filteredMembers.length, page);

  const sendDuesReminder = (member) => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.send("send-whatsapp-bill", { memberId: member.id, type: "reminder" });
  };

  const triggerDelete = async (id) => {
    // BUG FIX: block a second delete for the same id while one is already
    // in flight (e.g. rapid double-click before the confirm dialog/menu
    // closes) — see the pendingDeleteIdsRef comment above.
    if (pendingDeleteIdsRef.current.has(id)) return;

    const confirmed = await showConfirm("Delete this record and its diet history? Earlier backups and external PDFs may retain copies.");
    if (confirmed) {
      if (windowElectron) {
        pendingDeleteIdsRef.current.add(id);
        windowElectron.ipcRenderer.send("delete-member", id);
      }
    }
  };

  const triggerFreeze = async (member) => {
    if (pendingUpdateRef.current || !windowElectron) return;
    const frozen = memberStatus(member) === "Frozen";
    pendingUpdateRef.current = true;
    try {
      const result = await windowElectron.ipcRenderer.invoke(frozen ? "unfreeze-member" : "freeze-member", member.id);
      if (!result.success) throw new Error(result.error);
      if (result.changed) showToast(frozen ? "Membership unfrozen." : "Membership frozen.", "success");
      refreshAll();
    } catch (error) {
      showToast(error.message || "Could not change membership status.", "error");
    } finally {
      pendingUpdateRef.current = false;
    }
  };

  // ─── RENEWAL FUNCTIONS ────────────────────────────────────

  // Dates are compared as YYYY-MM-DD strings; a member is valid THROUGH the expiry date.
  const getDaysRemaining = (expiryDate) => (expiryDate ? daysRemaining(expiryDate, localDateStr()) : null);

  const getPlanDays = (plan) => planDays(gymPlans, plan);

  const calculateExpiry = (plan, startDate) => {
    if (!startDate) return "";
    return addDays(startDate, getPlanDays(plan));
  };

  // Still valid today: renew from the current expiry. Lapsed: renew from the chosen start date.
  const isStillValid = (member) => !!member.expiryDate && !isExpired(member.expiryDate, localDateStr());

  const openRenewModal = useCallback((member) => {
    const today = localDateStr();
    setRenewMember(member);
    setRenewForm({
      plan: gymPlans[0].name,
      paymentMode: "Cash",
      amountPaid: gymPlans[0].price > 0 ? String(gymPlans[0].price) : "",
      charge: "",
      trainingPlan: "",
      startDate: today,
      notes: "",
    });
  }, [gymPlans]);

  useEffect(() => {
    if (!requestedAction) return;
    const member = members.find((item) => item.id === requestedAction.id);
    if (member && member.member_type !== "trainer" && requestedAction.type === "renew") openRenewModal(member);
    if (member && requestedAction.type === "collect") setDuesMember(member);
    onActionHandled();
  }, [members, onActionHandled, openRenewModal, requestedAction]);

  const handleRenew = () => {
    // BUG FIX: block a second submit while this renewal is already in flight.
    if (pendingRenewRef.current) return;

    if (renewalCharge === null) return showToast("Enter a valid price charged.", "error");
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
    const isActive = isStillValid(renewMember);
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
        cycleCharge: renewalCharge,
        expiryDate: newExpiry,
        startDate: isActive ? renewMember.expiryDate : renewForm.startDate,
        notes: renewForm.notes || "",
      });
    }
  };

  return (
    <div className={`member-workspace${selectedMemberId ? " has-selection" : ""}`}>
      <section className="member-directory" aria-labelledby="member-directory-title">
        <div className="member-directory-tools">
          <header>
            <h1 id="member-directory-title">Members</h1>
            <div className="member-actions">
              {owner && <button type="button" className="desk-button" onClick={() => setShowImport(true)}>Import members</button>}
              <button type="button" className="desk-button desk-primary" onClick={onRegister}><IconPlus size={16} /> Register member</button>
            </div>
          </header>
          <label className="member-search">
            <IconSearch size={18} />
            <input id="member-search" type="search" aria-label="Search name or mobile" placeholder="Search name or mobile" value={searchTerm}
              onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }} />
          </label>
          <div className="member-filters" role="group" aria-label="Member filters">
            {filters.map(([id, label, rows]) => (
              <button type="button" key={id} className="desk-button" aria-pressed={filter === id}
                onClick={() => { setFilter(id); setPage(1); }}>{label} <span>{rows.length}</span></button>
            ))}
          </div>
        </div>

        {membersError && <div role="alert" className="m-4 rounded-lg bg-slate-50 p-4 text-sm text-rose-800">
          {membersError} <button type="button" className="font-semibold underline" onClick={refreshMembers}>Refresh members</button>
        </div>}
        {membersLoading && !members.length && <p role="status" className="p-4 text-sm text-slate-600">Loading members…</p>}
        <ul className="member-results" aria-label="Members">
          {filteredMembers.slice(pagination.start, pagination.end).map((member) => {
            const days = daysRemaining(member.expiryDate, today);
            const status = memberStatus(member, today);
            const displayStatus = status === "Active" && days !== null && days <= 7 ? "Expiring" : status;
            const selected = String(selectedMemberId) === String(member.id);
            const hasDues = Number(member.amountPending) > 0;
            const detail = hasDues ? `${formatMoney(member.amountPending)} due`
              : status === "Frozen" || days === null ? null
              : days < 0 ? `Ended ${Math.abs(days)} ${days === -1 ? "day" : "days"} ago`
              : days === 0 ? "Last valid day" : `${days} ${days === 1 ? "day" : "days"} left`;
            return (
              <li key={member.id} className={`member-row${selected ? " is-selected" : ""}`}>
                <button type="button" className="member-row-main" aria-current={selected ? "true" : undefined}
                  id={`member-row-${member.id}`}
                  onClick={() => onViewProfile(member.id)}>
                  <span className="member-row-identity"><strong>{member.name} {member.member_type === "trainer" && <span className="member-type-label">Trainer</span>}</strong><small>{member.plan || "No plan"}</small></span>
                  <span className="member-row-status"><strong data-status={displayStatus}>{displayStatus}</strong>{detail && <small className={hasDues ? "status-danger" : undefined}>{detail}</small>}</span>
                </button>
                <button type="button" className="member-row-menu" aria-label={`Actions for ${member.name}`}
                  aria-expanded={menuOpenId === member.id}
                  ref={(el) => { menuBtnRefs.current[member.id] = el; }} onClick={() => toggleMenu(member.id)}>⋮</button>
                {menuOpenId === member.id && createPortal(
                  <>
                  <div className="fixed inset-0 z-[9998]" onClick={() => setMenuOpenId(null)}></div>
                  <div
                    className="fixed z-[9999] bg-white border border-slate-200 rounded-xl py-1.5 w-40"
                    style={{
                      top: menuPos.openUp ? undefined : `${menuPos.top}px`,
                      bottom: menuPos.openUp ? `${window.innerHeight - menuPos.top + 4}px` : undefined,
                      left: `${menuPos.left}px`,
                    }}
                  >
                    {Number(member.amountPending) > 0 && (
                      <button
                        onClick={() => { setDuesMember(member); setMenuOpenId(null); }}
                        className="w-full text-left px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-emerald-600 transition-all flex items-center gap-2"
                      >
                         Collect Dues
                      </button>
                    )}
                    {Number(member.amountPending) > 0 && (
                      <button
                        onClick={() => { sendDuesReminder(member); setMenuOpenId(null); }}
                        className="w-full text-left px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-600 transition-all flex items-center gap-2"
                      >
                         Send Reminder
                      </button>
                    )}
                    {member.member_type !== "trainer" && <button type="button" onClick={() => { openRenewModal(member); setMenuOpenId(null); }}
                      className="w-full text-left px-3.5 py-2 text-xs font-semibold hover:bg-slate-50">
                      Renew membership
                    </button>}
                    <button
                      onClick={() => { triggerFreeze(member); setMenuOpenId(null); }}
                      className="w-full text-left px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-slate-600 transition-all flex items-center gap-2"
                    >
                       {status === "Frozen" ? "Unfreeze" : "Freeze"}
                    </button>
                    {owner && <button
                      onClick={() => { triggerDelete(member.id); setMenuOpenId(null); }}
                      className="w-full text-left px-3.5 py-2 text-xs font-bold text-rose-500 hover:bg-slate-50 transition-all flex items-center gap-2"
                    >
                       Delete
                    </button>}
                  </div>
                  </>,
                  document.body
                )}

              </li>
            );
          })}
        </ul>
        {!membersLoading && !membersError && filteredMembers.length === 0 && (
          <div className="member-empty">
            <IconUsers size={26} />
            <strong>No members found</strong>
            <p>{searchTerm || filter !== "all" ? "Try a different search or filter." : "Use Register member to add your first member."}</p>
          </div>
        )}
        <PageControls pagination={pagination} onPage={setPage} label="Member list pages" />
      </section>
      <section className="member-detail-pane" aria-label="Member details">
        {selectedMemberId ? (
          <MemberProfilePage onOpenDiet={onOpenDiet} key={selectedMemberId} memberId={selectedMemberId} onBack={() => {
            onCloseProfile();
            requestAnimationFrame(() => (document.getElementById(`member-row-${selectedMemberId}`) || document.getElementById("member-search"))?.focus());
          }}
            onRenew={openRenewModal} onSendReminder={sendDuesReminder} />
        ) : (
          <section className="member-attention-summary">
            <h2>Needs attention today</h2>
            <MemberAttention items={membersNeedingAttention(members, today).slice(0, 4)} onOpen={onViewProfile} />
            <p className="text-xs text-slate-500">Select a member to see their membership, payments and visits.</p>
          </section>
        )}
      </section>

      {showImport && owner && <MemberImportWizard onClose={() => setShowImport(false)} onImported={refreshAll} />}
      {renewalReceipt && <PaymentReceiptDialog no={renewalReceipt} onClose={() => setRenewalReceipt(null)} />}

      {duesMember && (
        <CollectDuesModal
          member={duesMember}
          onClose={() => setDuesMember(null)}
          onDone={() => { setDuesMember(null); refreshAll(); }}
        />
      )}

      {/* ─── RENEWAL MODAL ──────────────────────────────────── */}
      {renewMember && (
        <div className="fixed inset-0 ui-scrim flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg mx-4 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Renew membership</h3>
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
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Current Membership</h4>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Plan:</span>
                  <span className="font-bold text-slate-700">{renewMember.plan || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Status:</span>
                  <span className={`font-bold ${memberStatus(renewMember) === "Active" ? "text-emerald-600" : memberStatus(renewMember) === "Expired" ? "text-rose-500" : "text-slate-500"}`}>
                    {memberStatus(renewMember)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Joined:</span>
                  <span className="font-bold text-slate-700 ">{formatDate(renewMember.joinDate)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Expiry:</span>
                  <span className="font-bold text-slate-700 ">{formatDate(renewMember.expiryDate)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold">Days Left:</span>
                  <span className={`font-bold ${(getDaysRemaining(renewMember.expiryDate) || 0) <= 0 ? "text-rose-500" : (getDaysRemaining(renewMember.expiryDate) || 0) <= 7 ? "text-amber-500" : "text-emerald-600"}`}>
                    {getDaysRemaining(renewMember.expiryDate) !== null ? getDaysRemaining(renewMember.expiryDate) : "—"}
                  </span>
                </div>
                {renewMember.joinTime && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold">Join Time:</span>
                    <span className="font-bold text-slate-700 ">{formatTime(renewMember.joinTime)}</span>
                  </div>
                )}
              </div>
              <p className="text-xs font-bold text-slate-700">Existing pending dues of {formatMoney(renewMember.amountPending ?? 0)} will carry forward.</p>
            </div>

            {/* Renewal Form */}
            <div className="space-y-4">
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">New Plan</label>
                <select
                  value={renewForm.plan}
                  onChange={(e) => {
                    // Choosing a plan fills the amount from its price (still editable).
                    const price = planPrice(gymPlans, e.target.value) + extra;
                    setRenewForm({ ...renewForm, plan: e.target.value, charge: "", amountPaid: price > 0 ? String(price) : "" });
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                >
                  {gymPlans.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">Membership Start Date</label>
                <input
                  type="date"
                  value={renewForm.startDate}
                  onChange={(e) => setRenewForm({ ...renewForm, startDate: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="bg-blue-50 border border-slate-200 rounded-xl p-3">
                <p className="text-xs font-bold text-blue-600">
                   New Expiry: <span className="font-bold">{(() => {
                    const baseDate = isStillValid(renewMember) ? renewMember.expiryDate : renewForm.startDate;
                    return formatDate(calculateExpiry(renewForm.plan, baseDate));
                  })()}</span>
                  <span className="text-blue-400 ml-2">
                    ({getPlanDays(renewForm.plan)} days from {isStillValid(renewMember) ? "current expiry" : "start date"})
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

              <MembershipPriceFields prefix="renew" draft={renewForm} plans={gymPlans} training={training}
                charge={renewalCharge} update={(patch) => setRenewForm((prev) => ({ ...prev, ...patch }))} />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="renew-received" className="text-xs text-slate-500 block mb-1.5 font-bold">Amount received (₹)</label>
                  <input
                    type="number"
                    id="renew-received" min="0" step="0.01"
                    value={renewForm.amountPaid}
                    onChange={(e) => setRenewForm({ ...renewForm, amountPaid: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 block mb-1.5 font-bold">New Unpaid Amount (₹)</label>
                  <input
                    type="number"
                    value={renewalOutstanding}
                    readOnly
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-600"
                    placeholder="0"
                  />
                </div>
              </div>

              <PaymentUpiQr mode={renewForm.paymentMode} amount={renewForm.amountPaid} note="Membership renewal" />
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">Notes <span className="text-slate-600">(optional)</span></label>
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
                className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-600 transition-all "
              >
                Confirm renewal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MembersList;
