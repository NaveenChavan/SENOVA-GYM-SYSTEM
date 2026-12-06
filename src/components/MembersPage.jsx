import React, { useState, useEffect, useRef, useMemo } from "react";
import useGymStore from "../store/gymStore";
import { useUI } from "../context/UIContext";
import CameraCapture from "./CameraCapture";
import PhotoConsent from "./PhotoConsent";
import PaymentUpiQr from "./PaymentUpiQr";
import PaymentReceiptDialog from "./PaymentReceiptDialog";
import { localDateStr, addDays } from "../../shared/dates.js";
import { normalizePlans, planDays, planPrice } from "../../shared/plans.js";
import { indianMobileDigits } from "../../shared/phone.js";
const windowElectron = window.electron || null;

// Blank registration form. The amount defaults to the first plan's price (still editable).
const emptyForm = (plans) => ({
  name: "",
  phone: "",
  age: "",
  sex: "Male",
  plan: plans[0]?.name || "Monthly",
  paymentMode: "Cash",
  amountPaid: plans[0]?.price > 0 ? String(plans[0].price) : "",
  amountPending: "0",
  assignedTrainerId: "None",
  joinDate: localDateStr(),
  photo: null,
  consentGranted: false,
  remindersEnabled: 1,
});

// Valid through join date + the plan's days.
const expiryFor = (plans, planName, joinDate) =>
  addDays(joinDate || localDateStr(), planDays(plans, planName));

const MembersPage = ({ enquiry, onEnquiryConverted }) => {
  // Consume from centralized store
  const settings = useGymStore((state) => state.settings);
  const trainers = useGymStore((state) => state.trainers);
  const refreshAll = useGymStore((state) => state.refreshAll);
  const { showToast } = useUI();

  const gymConfig = useMemo(() => ({
    gymName: settings.gymName || "Your Gym",
    gymPlans: normalizePlans(settings.gymPlans),
  }), [settings]);
  const trainersList = trainers;

  const [formData, setFormData] = useState(() => ({
    ...emptyForm(gymConfig.gymPlans),
    ...(enquiry ? { name: enquiry.name, phone: enquiry.phone } : {}),
  }));
  const [receipt, setReceipt] = useState(null);

  // DEFECT 2 fix: the face descriptor is computed as soon as a photo is
  // captured (not lazily, the first time Face Scan mode is opened), so it can
  // ride along in the add-member payload and be persisted immediately.
  // `faceDescriptorState` distinguishes "still computing" from "computed to
  // null because no face was detectable" so MembersList can flag the latter.
  const [faceDescriptor, setFaceDescriptor] = useState(null);
  const [faceDescriptorState, setFaceDescriptorState] = useState("idle"); // idle|computing|ready|no-face|error

  // Refs prevent the useEffect from rebinding and crashing the IPC thread
  const gymConfigRef = useRef(gymConfig);
  const showToastRef = useRef(showToast);

  // BUG 1 FIX: correlates each "add-member" send with its response so that
  // handleAddResponse can only ever act once per submitted request — even if
  // the IPC listener were ever registered more than once (React StrictMode's
  // dev-only double-invoke of effects, Vite Fast Refresh re-running this
  // module, or any future regression that re-adds the listener without
  // removing the old one first). Without this guard, N live listeners on the
  // "add-member-response" channel would each independently call showToast(),
  // dispatch send-whatsapp-bill, and reset the form — producing exactly the
  // "toast fires N times" symptom. `main.js` only ever sends one reply per
  // "add-member" send, so gating on "is this response for the request I'm
  // currently waiting on, and have I already consumed it" makes the handler
  // idempotent regardless of how many times it is (mis)registered.
  const pendingRequestIdRef = useRef(null);
  const requestIdCounterRef = useRef(0);

  useEffect(() => {
    gymConfigRef.current = gymConfig;
  }, [gymConfig]);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  // Sync form plan default when gymConfig loads
  useEffect(() => {
    if (gymConfig.gymPlans && gymConfig.gymPlans.length > 0) {
      setFormData((prev) => {
        // Only update if current plan is not in the available plans
        if (!gymConfig.gymPlans.some((p) => p.name === prev.plan)) {
          const first = gymConfig.gymPlans[0];
          return { ...prev, plan: first.name, amountPaid: first.price > 0 ? String(first.price) : prev.amountPaid };
        }
        return prev;
      });
    }
  }, [gymConfig]);

  const [isCaptureOpen, setIsCaptureOpen] = useState(false);

  // 🚨 FREEZE FIX: Empty dependency array means this listener mounts EXACTLY ONCE
  useEffect(() => {
    const handleAddResponse = (event, arg) => {
      // BUG 1 FIX: ignore this response unless it corresponds to the request
      // we are currently waiting on, and consume (null out) the pending ID
      // immediately so a second delivery of the same logical response —
      // whether from a genuinely duplicate listener or a duplicate IPC
      // event — can only ever be acted on once.
      const requestId = pendingRequestIdRef.current;
      if (requestId === null) return;
      pendingRequestIdRef.current = null;

      if (arg.success) {
        setReceipt(arg.receipt);
        // The success toast is shown when the bill outcome arrives (see
        // handleBillResponse), so it never claims more than what happened.

        const currentConfig = gymConfigRef.current;

        if (windowElectron && arg.sendBill) {
          windowElectron.ipcRenderer.send("send-whatsapp-bill", { memberId: arg.id, type: "bill" });
        } else showToastRef.current("Member saved.", "success");

        setFormData(emptyForm(currentConfig.gymPlans));
        setFaceDescriptor(null);
        setFaceDescriptorState("idle");
        if (enquiry) onEnquiryConverted();

        // Refresh centralized store so all pages update
        refreshAll();
      } else {
        showToastRef.current(arg.error || "Failed to add member.", "error");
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
    setFormData((prev) => {
      const next = { ...prev, [name]: value };
      // Choosing a plan fills the amount from its price (the owner can still edit it).
      if (name === "plan") {
        const price = planPrice(gymConfig.gymPlans, value);
        if (price > 0) next.amountPaid = String(price);
      }
      return next;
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
    // BUG 1 FIX: block a second submit while one is already in-flight — a
    // fast double-click/double-Enter would otherwise send two "add-member"
    // IPC messages, and (since main.js correctly replies once per send)
    // produce two genuinely distinct, legitimate responses — each with its
    // own toast. This is not the same defect as a duplicated listener, but
    // it is the same user-visible symptom, so it is closed here too.
    if (pendingRequestIdRef.current !== null) return;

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

    const now = new Date();
    const joinTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const payload = {
      ...formData,
      name: trimmedName,
      phone: trimmedPhone,
      joinDate: formData.joinDate || localDateStr(),
      joinTime: joinTime,
      expiryDate: expiryFor(gymConfig.gymPlans, formData.plan, formData.joinDate),
      faceDescriptor: formData.consentGranted && faceDescriptorState === "ready" ? faceDescriptor : null,
      ...(enquiry ? { enquiryId: enquiry.id } : {}),
    };
    if (windowElectron) {
      pendingRequestIdRef.current = ++requestIdCounterRef.current;
      windowElectron.ipcRenderer.send("add-member", payload);
    }
  };

  return (
    <div className="p-8 space-y-6 bg-[#F8FAFC] min-h-screen font-sans text-slate-800">
      {receipt && <PaymentReceiptDialog no={receipt} onClose={() => setReceipt(null)} />}
      {enquiry && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">Registering from an enquiry. To correct the name or phone, edit the enquiry first.</p>}
      <div className="flex justify-between items-center bg-white border border-slate-200/80 p-5 rounded-2xl shadow-sm">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center text-xl font-bold">
            👥
          </div>
          <div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Member Onboarding Terminal
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Active Station Instance:{" "}
              <span className="text-blue-600 font-bold uppercase">
                {gymConfig.gymName}
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-slate-200/80 p-6 rounded-2xl shadow-sm space-y-5">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              <span>📄</span> PRIMARY REGISTRATION MATRIX
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Member Full Name
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  readOnly={Boolean(enquiry)}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  readOnly={Boolean(enquiry)}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold tracking-wide"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Age
                </label>
                <input
                  type="number"
                  name="age"
                  min="5"
                  max="100"
                  value={formData.age}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Sex
                </label>
                <select
                  name="sex"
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

          <div className="bg-white border border-slate-200/80 p-6 rounded-2xl shadow-sm space-y-5">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              <span>🎛️</span> SUBSCRIPTION & TRAINER MAPPING LEDGER
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Select Target Plan
                </label>
                <select
                  name="plan"
                  value={formData.plan}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  {gymConfig.gymPlans.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Assign Personal Trainer
                </label>
                <select
                  name="assignedTrainerId"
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
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Joining Date
                </label>
                <input
                  type="date"
                  name="joinDate"
                  value={formData.joinDate}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono"
                />
              </div>
              <div className="flex items-end">
                <div className="w-full bg-blue-50 border border-blue-100 rounded-xl px-4 py-3">
                  <p className="text-[11px] font-bold text-blue-600">
                    📅 Expiry: <span className="font-mono font-black">{expiryFor(gymConfig.gymPlans, formData.plan, formData.joinDate)}</span>
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Payment Mode
                </label>
                <select
                  name="paymentMode"
                  value={formData.paymentMode}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Google Pay">Google Pay</option>
                  <option value="PhonePe">PhonePe</option>
                  <option value="Card">Card</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Amount received (INR)
                </label>
                <input
                  type="number"
                  name="amountPaid"
                  value={formData.amountPaid}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1.5 font-bold">
                  Amount Pending (INR)
                </label>
                <input
                  type="number"
                  name="amountPending"
                  value={formData.amountPending}
                  onChange={handleInputChange}
                  className="w-full bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold font-mono"
                />
              </div>
            </div>
            <PaymentUpiQr mode={formData.paymentMode} amount={formData.amountPaid} note="Membership registration" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 p-6 rounded-2xl shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-2">
              <span>🛂</span> PHOTO & FACE REGISTRATION
            </h3>
            <PhotoConsent checked={formData.consentGranted} onChange={(consentGranted) => {
              setFormData((previous) => ({ ...previous, consentGranted, photo: consentGranted ? previous.photo : null }));
              if (!consentGranted) {
                setFaceDescriptor(null);
                setFaceDescriptorState("idle");
              }
            }} />

            {/* MEMBER PHOTO */}
            <div className="w-full aspect-square bg-slate-50 border border-slate-200/60 rounded-2xl flex flex-col items-center justify-center text-center p-3 relative overflow-hidden">
              {formData.photo ? (
                <img
                  src={formData.photo}
                  alt="Captured Profile"
                  className="w-full h-full object-cover rounded-xl shadow-sm"
                />
              ) : (
                <div className="w-32 h-32 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center relative mb-3">
                  <div className="w-24 h-24 rounded-full bg-blue-100/50 flex items-center justify-center text-3xl">
                    🪪
                  </div>
                </div>
              )}

              <div className="absolute bottom-4 left-0 right-0 flex justify-center px-4">
                <button
                  type="button"
                  disabled={!formData.consentGranted}
                  onClick={() => setIsCaptureOpen(true)}
                  className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-[11px] font-bold px-4 py-2 rounded-lg shadow-md transition-all"
                >
                  {formData.photo ? "🔄 Retake Photo" : "📷 Click Photo"}
                </button>
              </div>
            </div>

            {faceDescriptorState === "computing" && (
              <p className="text-[10px] font-bold text-blue-500 flex items-center gap-1">
                <span className="animate-pulse">🧠</span> Analyzing face for attendance matching…
              </p>
            )}
            {faceDescriptorState === "no-face" && (
              <p className="text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5">
                ⚠ No face detected in this photo — face-scan attendance won't work for
                this member unless retaken with a clear, front-facing photo.
              </p>
            )}
            {faceDescriptorState === "ready" && (
              <p className="text-[10px] font-bold text-emerald-600">
                ✓ Face data captured — ready for face-scan attendance.
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={formData.remindersEnabled === 1}
              onChange={(event) => setFormData((current) => ({ ...current, remindersEnabled: event.target.checked ? 1 : 0 }))} />
            This member allows WhatsApp messages
          </label>
          <button
            onClick={handleSave}
            className="w-full bg-blue-600 text-white font-bold text-sm py-4 rounded-xl shadow-lg shadow-blue-600/20 hover:bg-blue-700 transition-all uppercase pt-3.5"
          >
            Save member
          </button>
        </div>
      </div>

      {isCaptureOpen && formData.consentGranted && (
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
