import { formatDate } from "../utils/displayFormat";
import React, { useState, useEffect, useRef, useMemo } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CameraCapture from "./CameraCapture";
import PhotoConsent from "./PhotoConsent";
import MembershipPriceFields from "./MembershipPriceFields";
import { membershipCharge, outstandingFor, pricedTrainingOptions } from "../../shared/membershipPricing.js";
import PaymentUpiQr from "./PaymentUpiQr";
import PaymentReceiptDialog from "./PaymentReceiptDialog";
import { localDateStr, addDays, memberStatus } from "../../shared/dates.js";
import { normalizePlans, planDays, planPrice } from "../../shared/plans.js";
import { indianMobileDigits } from "../../shared/phone.js";
import { validateRegistrationChoices } from "../../shared/registrationDraft.js";
import { IconCamera, IconFilter, IconIdCard } from "../design/icons";
const windowElectron = window.electron || null;

const emptyForm = () => ({
  name: "",
  phone: "",
  age: "",
  sex: "Male",
  plan: "",
  paymentMode: "",
  amountPaid: "",
  charge: "",
  trainingPlan: "",
  assignedTrainerId: "None",
  joinDate: localDateStr(),
  photo: null,
  consentGranted: false,
  remindersEnabled: 0,
});

// Valid through join date + the plan's days.
const expiryFor = (plans, planName, joinDate) =>
  addDays(joinDate || localDateStr(), planDays(plans, planName));

const MembersPage = ({ enquiry, onEnquiryConverted, onViewMember, active }) => {
  // Consume from centralized store
  const settings = useGymStore((state) => state.settings);
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast } = useUI();

  const gymConfig = useMemo(() => ({
    gymPlans: normalizePlans(settings.gymPlans),
  }), [settings]);
  const trainersList = trainers;

  const [formData, setFormData] = useState(() => ({
    ...emptyForm(),
    ...(enquiry ? { name: enquiry.name, phone: enquiry.phone } : {}),
  }));
  const [showProfileChoices, setShowProfileChoices] = useState(false);
  const training = pricedTrainingOptions(settings.personalPlans);
  const extra = training.find(({ name }) => name === formData.trainingPlan)?.price ?? 0;
  const charge = membershipCharge(gymConfig.gymPlans, formData.plan, extra, formData.charge);
  const outstanding = outstandingFor(charge, formData.amountPaid);
  const mobile = indianMobileDigits(formData.phone);
  const sharedMembers = mobile ? members.filter((member) => indianMobileDigits(member.phone) === mobile) : [];
  const [receipt, setReceipt] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (enquiry) setFormData((draft) => ({ ...draft, name: enquiry.name, phone: enquiry.phone }));
  }, [enquiry]);

  // DEFECT 2 fix: the face descriptor is computed as soon as a photo is
  // captured (not lazily, the first time Face Scan mode is opened), so it can
  // ride along in the add-member payload and be persisted immediately.
  // `faceDescriptorState` distinguishes "still computing" from "computed to
  // null because no face was detectable" so MembersList can flag the latter.
  const [faceDescriptor, setFaceDescriptor] = useState(null);
  const [faceDescriptorState, setFaceDescriptorState] = useState("idle"); // idle|computing|ready|no-face|error

  const showToastRef = useRef(showToast);
  const pendingRequest = useRef(false);
  useEffect(() => { showToastRef.current = showToast; }, [showToast]);

  const [isCaptureOpen, setIsCaptureOpen] = useState(false);

  useEffect(() => {
    const handleAddResponse = (event, arg) => {
      if (!pendingRequest.current) return;
      pendingRequest.current = false;
      setSaving(false);

      if (arg.success) {
        setReceipt(arg.receipt);
        setFeedback({ memberId: arg.id, saved: true, message: "Member registered." });
        if (arg.sendBill) windowElectron.ipcRenderer.send("send-whatsapp-bill", { memberId: arg.id, type: "bill" });
        else showToastRef.current("Member saved.", "success");

        setFormData(emptyForm());
        setFaceDescriptor(null);
        setFaceDescriptorState("idle");
        if (enquiry) onEnquiryConverted();

        // Refresh centralized store so all pages update
        refreshAll();
      } else {
        setFeedback({ message: arg.error || "Could not save member." });
      }
    };

    if (windowElectron)
      windowElectron.ipcRenderer.on("add-member-response", handleAddResponse);
    return () => {
      if (windowElectron)
        windowElectron.ipcRenderer.removeListener(
          "add-member-response",
          handleAddResponse,
        );
    };
  }, [enquiry, onEnquiryConverted, refreshAll]);

  // Real outcome of the WhatsApp bill (queued vs not sent), reported by main.js.
  useEffect(() => {
    if (!windowElectron) return;
    const handleBillResponse = (_event, arg) => {
      if (arg.success) showToastRef.current("Saved. WhatsApp bill queued.", "success");
      else showToastRef.current(`Saved. WhatsApp bill not sent: ${arg.error || "unknown error"}`, "warning");
    };
    windowElectron.ipcRenderer.on("send-whatsapp-bill-response", handleBillResponse);
    return () => windowElectron.ipcRenderer.removeListener("send-whatsapp-bill-response", handleBillResponse);
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFeedback(null);
    if (name === "phone") setShowProfileChoices(false);
    setFormData((prev) => {
      if (name !== "plan") return { ...prev, [name]: value };
      const price = planPrice(gymConfig.gymPlans, value) + extra;
      return { ...prev, plan: value, charge: "", amountPaid: price > 0 ? String(price) : "" };
    });
  };

  // DEFECT 2 fix: compute the descriptor right after a photo is captured,
  // instead of waiting for Face Scan mode to lazily backfill it later. No
  // Node-globals hiding needed here — the renderer now runs with
  // nodeIntegration: false (see main.js + preload.js), so face-api/TF.js's
  // own environment auto-detection correctly resolves to "browser" already.
  const computePhotoDescriptor = async (dataUrl) => {
    setFaceDescriptorState("computing");
    try {
      const lib = await import("../services/faceRecognition");
      await lib.loadModels();
      await lib.warmup();
      const descriptor = await lib.computeDescriptorFromDataUrl(dataUrl);
      if (descriptor) {
        setFaceDescriptor(lib.descriptorToArray(descriptor));
        setFaceDescriptorState("ready");
      } else {
        setFaceDescriptor(null);
        setFaceDescriptorState("no-face");
      }
    } catch (error) {
      console.error("[MembersPage] Failed to compute face descriptor at save time:", error);
      setFaceDescriptor(null);
      setFaceDescriptorState("error");
    }
  };

  const handleSave = () => {
    if (pendingRequest.current || !windowElectron) return;
    setFeedback(null);

    const trimmedName = formData.name.trim();
    const trimmedPhone = indianMobileDigits(formData.phone);

    if (!trimmedName || !trimmedPhone)
      return showToast(
        "Enter the member’s name and a valid Indian mobile number.",
        "error",
      );

    if (!/^[A-Za-z][A-Za-z\s.-]*$/.test(trimmedName))
      return showToast(
        "Name must contain only letters, spaces, dots or hyphens. Numbers are not allowed.",
        "error",
      );

    if (charge === null) { setFeedback({ message: "Enter a valid price charged." }); return; }
    const issue = validateRegistrationChoices(formData, gymConfig.gymPlans);
    if (issue) { setFeedback({ message: issue }); return; }

    const now = new Date();
    const joinTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const payload = {
      ...formData,
      cycleCharge: charge,
      name: trimmedName,
      phone: trimmedPhone,
      joinDate: formData.joinDate || localDateStr(),
      joinTime: joinTime,
      expiryDate: expiryFor(gymConfig.gymPlans, formData.plan, formData.joinDate),
      faceDescriptor: formData.consentGranted && faceDescriptorState === "ready" ? faceDescriptor : null,
      ...(enquiry ? { enquiryId: enquiry.id } : {}),
    };
    pendingRequest.current = true;
    setSaving(true);
    try {
      windowElectron.ipcRenderer.send("add-member", payload);
    } catch {
      pendingRequest.current = false;
      setSaving(false);
      setFeedback({ message: "Could not connect to the app. Your form is still here." });
    }
  };

  return (
    <div className="workspace-section workspace-section-with-footer space-y-6">
      {receipt && <PaymentReceiptDialog no={receipt} onClose={() => setReceipt(null)} />}
      {enquiry && <p className="rounded-lg border border-slate-200 bg-blue-50 p-3 text-sm">Registering from an enquiry. To correct the name or phone, edit the enquiry first.</p>}
      <header className="workspace-page-title">
        <h2>Register a member</h2>
        <p>Set up a membership and record any payment received today.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-slate-200/80 p-4 rounded-2xl space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              Member details
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="registration-name" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Member Full Name
                </label>
                <input
                  type="text"
                  id="registration-name" name="name" placeholder="e.g. Mira Rao"
                  value={formData.name}
                  readOnly={Boolean(enquiry)}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold"
                />
              </div>
              <div>
                <label htmlFor="registration-phone" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  id="registration-phone" name="phone" placeholder="10-digit mobile number"
                  value={formData.phone}
                  readOnly={Boolean(enquiry)}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold tracking-wide"
                />
              </div>
              {sharedMembers.length > 0 && <div className="md:col-start-2 rounded-lg border border-slate-200 p-3 text-sm">
                <p className="font-semibold">This number is already used by</p>
                <ul className="my-2 space-y-2">
                  {sharedMembers.map((member) => <li key={member.id} className="flex flex-wrap justify-between gap-2">
                    <span>{member.name} ({member.plan || "No plan"}, {memberStatus(member)})</span>
                    <button type="button" className="text-blue-700 underline" onClick={() => onViewMember(member.id)}>Open profile</button>
                  </li>)}
                </ul>
                <button type="button" className="block text-left font-semibold text-blue-700" onClick={() => {
                  setShowProfileChoices(false);
                  document.getElementById("registration-age")?.focus();
                }}>Add another member on this number</button>
                <button type="button" className="mt-2 text-left text-blue-700 underline" onClick={() => {
                  if (sharedMembers.length === 1) onViewMember(sharedMembers[0].id);
                  else setShowProfileChoices(true);
                }}>This is the same person: open profile</button>
                {showProfileChoices && <p role="status" className="mt-2">Choose their profile above.</p>}
              </div>}
              <div>
                <label htmlFor="registration-age" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Age
                </label>
                <input
                  type="number"
                  id="registration-age" name="age" placeholder="Age in years"
                  min="5"
                  max="100"
                  value={formData.age}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold"
                />
              </div>
              <div>
                <label htmlFor="registration-sex" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Sex
                </label>
                <select
                  id="registration-sex" name="sex"
                  value={formData.sex}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200/80 p-4 rounded-2xl space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              <span><IconFilter size={18} className="inline-block shrink-0" /></span> Membership and payment
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="registration-plan" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Membership plan
                </label>
                <select
                  id="registration-plan" name="plan"
                  value={formData.plan}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  <option value="">Choose a plan</option>
                  {gymConfig.gymPlans.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="registration-assignedTrainerId" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Personal trainer
                </label>
                <select
                  id="registration-assignedTrainerId" name="assignedTrainerId"
                  value={formData.assignedTrainerId}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  <option value="None">None (General Training)</option>
                  {trainersList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.specialization})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
              <div>
                <label htmlFor="registration-joinDate" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Joining Date
                </label>
                <input
                  type="date"
                  id="registration-joinDate" name="joinDate"
                  value={formData.joinDate}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold "
                />
              </div>
              <div>
                <label className="block text-sm" htmlFor="registration-expiry">Membership expiry</label>
                <input id="registration-expiry" className="w-full" readOnly
                  value={formData.plan && formData.joinDate ? `Expires ${formatDate(expiryFor(gymConfig.gymPlans, formData.plan, formData.joinDate))}` : "Choose a plan"} />
              </div>
            </div>
            <MembershipPriceFields prefix="registration" draft={formData} plans={gymConfig.gymPlans}
              training={training} charge={charge} update={(patch) => setFormData((prev) => ({ ...prev, ...patch }))} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
              <div>
                <label htmlFor="registration-paymentMode" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Payment Mode
                </label>
                <select
                  id="registration-paymentMode" name="paymentMode"
                  value={formData.paymentMode}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  <option value="">Choose a method</option>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Google Pay">Google Pay</option>
                  <option value="PhonePe">PhonePe</option>
                  <option value="Card">Card</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="registration-amountPaid" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Amount received (₹)
                </label>
                <input
                  type="number"
                  id="registration-amountPaid" name="amountPaid" placeholder="0"
                  min="0" step="0.01"
                  value={formData.amountPaid}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold "
                />
              </div>
              <div>
                <label htmlFor="registration-amountPending" className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Outstanding (₹)
                </label>
                <input
                  type="number"
                  id="registration-amountPending" name="amountPending" placeholder="0"
                  min="0" step="0.01"
                  value={outstanding}
                  readOnly
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold "
                />
              </div>
            </div>
            <PaymentUpiQr mode={formData.paymentMode} amount={formData.amountPaid} note="Membership registration" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 p-6 rounded-2xl space-y-4 self-start">
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              <span><IconIdCard size={18} className="inline-block shrink-0" /></span> Member photo
            </h3>
            <PhotoConsent checked={formData.consentGranted} onChange={(consentGranted) => {
              setFormData((previous) => ({ ...previous, consentGranted, photo: consentGranted ? previous.photo : null }));
              if (!consentGranted) {
                setFaceDescriptor(null);
                setFaceDescriptorState("idle");
              }
            }} />

            <div className="registration-photo">
              {formData.photo ? <img src={formData.photo} alt="Captured member photo" /> : <IconCamera size={22} />}
              <button type="button" disabled={!formData.consentGranted} onClick={() => setIsCaptureOpen(true)} className="desk-button">
                {formData.photo ? "Retake photo" : "Take photo"}
              </button>
            </div>

            {faceDescriptorState === "computing" && (
              <p className="text-xs font-bold text-blue-500 flex items-center gap-1">
                Analyzing face for attendance matching…
              </p>
            )}
            {faceDescriptorState === "no-face" && (
              <p className="text-xs font-bold text-amber-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                No face detected in this photo — face-scan attendance won't work for
                this member unless retaken with a clear, front-facing photo.
              </p>
            )}
            {faceDescriptorState === "ready" && (
              <p className="text-xs font-bold text-emerald-600">
                ✓ Face data captured — ready for face-scan attendance.
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={formData.remindersEnabled === 1}
              onChange={(event) => setFormData((current) => ({ ...current, remindersEnabled: event.target.checked ? 1 : 0 }))} />
            This member allows WhatsApp messages
          </label>
          <p className="text-xs text-slate-600">A photo is optional. Members can check in by name or mobile.</p>

        </div>
      </div>

      <div className="workspace-sticky-footer">
        {feedback && (
          <div role={feedback.saved ? "status" : "alert"} className={`rounded-xl border p-3 text-sm ${feedback.saved ? "border-slate-200 text-emerald-800" : "border-slate-200 text-rose-800"}`}>
            {feedback.message}
            {feedback.memberId && <button type="button" className="block mt-1 font-semibold underline" onClick={() => onViewMember(feedback.memberId)}>Open member profile</button>}
          </div>
        )}
        <button
          type="button"
          disabled={saving || faceDescriptorState === "computing"}
          onClick={handleSave}
          className="desk-button desk-primary"
        >
          {saving ? "Saving…" : "Register member"}
        </button>
      </div>

      {active && isCaptureOpen && formData.consentGranted && (
        <CameraCapture
          onCapture={(base64Photo) => {
            setFormData((prev) => ({ ...prev, photo: base64Photo }));
            computePhotoDescriptor(base64Photo);
          }}
          onClose={() => setIsCaptureOpen(false)}
        />
      )}
    </div>
  );
};

export default MembersPage;
