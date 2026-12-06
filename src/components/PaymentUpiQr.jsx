import { QRCodeSVG } from "qrcode.react";
import useGymStore from "../store/gymStore";
import { buildUpiPaymentUrl } from "../../shared/upi.js";

export default function PaymentUpiQr({ mode, amount, note }) {
  const settings = useGymStore((state) => state.settings);
  if (!["UPI", "Google Pay", "PhonePe"].includes(mode)) return null;
  const url = buildUpiPaymentUrl({ vpa: settings.upiVpa, gymName: settings.gymName || "SENOVA Gym", amount, note });
  const help = !settings.upiVpa ? "Ask the Owner to set a UPI address in Settings." : "Enter a positive amount with up to two decimal places.";
  if (!url) return <p className="text-sm text-slate-600">{help}</p>;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <QRCodeSVG value={url} size={132} includeMargin title="Scan to pay by UPI" />
      <p className="max-w-56 text-sm text-slate-700">Scan to pay by UPI. Check that the money reached the gym’s account before recording the payment.</p>
    </div>
  );
}
