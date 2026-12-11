import { IconCheck, IconLink } from "../design/icons";
import React, { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useUI } from "../context/UIContext";
const windowElectron = window.electron || null;

const MESSAGE_TYPE_LABELS = {
  bill: "Registration bill",
  dues_reminder: "Dues reminder",
  churn: "Member check-in",
  owner_summary: "Owner daily summary",
  reminder_upcoming: "Expiring in 2 days",
  reminder_due_today: "Expires today",
  reminder_overdue_1: "Overdue reminder 1",
  reminder_overdue_2: "Overdue reminder 2",
  reminder_overdue_3: "Overdue reminder 3",
};

const STATUS_STYLES = {
  sent: "bg-emerald-50 text-emerald-600 border-emerald-200",
  queued: "bg-amber-50 text-amber-600 border-amber-200",
  failed: "bg-rose-100 text-rose-600 border-rose-200",
};

const WhatsAppHistory = () => {
  const [qrCode, setQrCode] = useState(null);
  const [status, setStatus] = useState("INITIALIZING");
  const [messageLog, setMessageLog] = useState({ rows: [], sentToday: 0, queued: 0, dailyCap: 150 });
  const { showToast } = useUI();

  // Message history: loaded on mount and whenever main.js reports a change.
  useEffect(() => {
    if (!windowElectron) return;
    const handleLog = (_event, arg) => {
      if (arg.success) setMessageLog(arg.data);
    };
    const handleChanged = () => windowElectron.ipcRenderer.send("get-message-log");
    const handleRetry = (_event, arg) => {
      if (arg.success) showToast("Message re-queued.", "success");
      else showToast(arg.error || "Could not retry this message.", "error");
    };
    windowElectron.ipcRenderer.on("get-message-log-response", handleLog);
    windowElectron.ipcRenderer.on("message-log-updated", handleChanged);
    windowElectron.ipcRenderer.on("retry-whatsapp-message-response", handleRetry);
    windowElectron.ipcRenderer.send("get-message-log");
    return () => {
      windowElectron.ipcRenderer.removeListener("get-message-log-response", handleLog);
      windowElectron.ipcRenderer.removeListener("message-log-updated", handleChanged);
      windowElectron.ipcRenderer.removeListener("retry-whatsapp-message-response", handleRetry);
    };
  }, [showToast]);

  const retryMessage = (id) => {
    if (windowElectron) windowElectron.ipcRenderer.send("retry-whatsapp-message", id);
  };

  useEffect(() => {
    if (!windowElectron) return;

    // Request current status immediately on mount
    windowElectron.ipcRenderer.send("request-whatsapp-status");

    // Named handlers for proper cleanup
    const handleQr = (_event, qr) => {
      setQrCode(qr);
      setStatus("QR_READY");
    };

    const handleStatusUpdate = (_event, newStatus) => {
      setStatus(newStatus);
      if (newStatus === "CONNECTED" || newStatus === "NOT_CONFIGURED") {
        setQrCode(null);
      }
    };

    windowElectron.ipcRenderer.on("whatsapp-qr", handleQr);
    windowElectron.ipcRenderer.on("whatsapp-status-update", handleStatusUpdate);

    return () => {
      windowElectron.ipcRenderer.removeListener("whatsapp-qr", handleQr);
      windowElectron.ipcRenderer.removeListener("whatsapp-status-update", handleStatusUpdate);
    };
  }, []);

  return (
    <div className="p-8 space-y-8 bg-[#F8FAFC] min-h-screen font-sans">
      {/* Premium Light Header */}
      <div className="flex justify-between items-center border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            WhatsApp
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Link the gym's WhatsApp number and review every message sent from this app.
          </p>
        </div>

        <span
          className={`text-xs px-3 py-1 rounded-full font-bold uppercase border tracking-wider ${
            status === "CONNECTED"
              ? "bg-emerald-50 text-emerald-600 border-emerald-200"
              : status === "QR_READY"
                ? "bg-amber-50 text-amber-600 border-amber-200 animate-pulse"
                : "bg-slate-100 text-slate-600 border-slate-200"
          }`}
        >
          • System: {status}
        </span>
      </div>

      <div className="max-w-4xl bg-white border border-slate-200 p-8 rounded-3xl shadow-sm grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        {/* Left Side: Dynamic QR Slot */}
        <div className="w-full aspect-square bg-slate-50 border border-slate-200 rounded-2xl flex flex-col items-center justify-center p-6 text-center relative overflow-hidden">
          {status === "CONNECTED" ? (
            <div className="space-y-2">
              <span className="text-4xl"><IconCheck size={18} className="inline-block shrink-0" /></span>
              <h3 className="text-base font-bold text-slate-900">
                Device Fully Linked
              </h3>
              <p className="text-xs text-slate-400">
                Automated messaging triggers are armed and live.
              </p>
            </div>
          ) : status === "NOT_CONFIGURED" ? (
            <p className="text-sm font-semibold text-slate-800">WhatsApp Cloud API is not configured.</p>
          ) : status === "NO_BROWSER" ? (
            <div className="space-y-2">
              <span className="text-4xl"><IconLink size={18} className="inline-block shrink-0" /></span>
              <h3 className="text-base font-bold text-slate-900">Chrome or Edge not found</h3>
              <p className="text-xs text-slate-500">
                WhatsApp linking needs Google Chrome or Microsoft Edge on this PC. Install one of
                them, then restart SENOVA Gym.
              </p>
            </div>
          ) : qrCode ? (
            <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100">
              {/* Rendered locally (offline) — the WhatsApp pairing token must
                  never be sent to a third-party QR service. */}
              <QRCodeSVG
                value={qrCode}
                size={208}
                level="M"
                className="w-52 h-52 select-none"
                title="WhatsApp linking QR code"
              />
              <p className="text-[10px] text-slate-400 mt-3 font-medium">
                Scan to link WhatsApp
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-xs font-bold text-slate-700">
                Booting WhatsApp Kernel...
              </p>
              <p className="text-[10px] text-slate-400 max-w-[180px] mx-auto">
                Initializing chromium background driver socket layers.
              </p>
            </div>
          )}
        </div>

        {/* Right Side: Informational Context */}
        <div className="space-y-4">
          <h3 className="text-base font-black text-slate-900 tracking-tight">
            Link WhatsApp
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Open WhatsApp on your mobile phone, tap{" "}
            <span className="font-bold text-slate-800">Linked Devices</span>,
            and scan this secure dynamic token matrix generated by SENOVA
            Digital Labs core service layer.
          </p>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-[11px] text-amber-800 space-y-1.5">
            <p className="font-black uppercase tracking-wide">Tip: use a dedicated WhatsApp number</p>
            <p>
              This links an ordinary WhatsApp account, not the official WhatsApp Business API.
              WhatsApp can restrict a number that sends many automated messages. Use a separate
              SIM for the gym, not your personal number. Messages are sent one at a time with a
              pause between them, up to your daily limit.
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-4xl bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
        <div className="flex flex-wrap justify-between items-center gap-2 px-6 py-4 border-b border-slate-100">
          <h3 className="text-sm font-black text-slate-900 tracking-tight">Message History (last 100)</h3>
          <p className="text-[11px] font-bold text-slate-500">
            Sent today: <span className="font-mono">{messageLog.sentToday}/{messageLog.dailyCap}</span>
            {" • "}Waiting: <span className="font-mono">{messageLog.queued}</span>
          </p>
        </div>
        {messageLog.rows.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-10 font-bold">No messages yet.</p>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-widest text-slate-400 bg-[#F8FAFC]/60">
                <th className="py-3 px-5">Member</th>
                <th className="py-3 px-5">Message</th>
                <th className="py-3 px-5">Status</th>
                <th className="py-3 px-5">When</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="text-xs font-semibold divide-y divide-slate-100">
              {messageLog.rows.map((row) => (
                <tr key={row.id} className={row.status === "failed" ? "bg-rose-50/60" : ""}>
                  <td className="py-3 px-5">
                    <p className="font-bold text-slate-800">{row.memberName || "—"}</p>
                    <p className="text-[10px] font-mono text-slate-400">{row.phone}</p>
                  </td>
                  <td className="py-3 px-5 text-slate-600">{MESSAGE_TYPE_LABELS[row.type] || row.type}</td>
                  <td className="py-3 px-5">
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border ${STATUS_STYLES[row.status] || ""}`}>
                      {row.status}
                    </span>
                    {row.error && <p className="text-[10px] text-rose-600 font-bold mt-1">{row.error}</p>}
                  </td>
                  <td className="py-3 px-5 font-mono text-[10px] text-slate-500">
                    {new Date(row.sentAt || row.createdAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-5 text-right">
                    {row.status === "failed" && (
                      <button
                        onClick={() => retryMessage(row.id)}
                        className="bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black px-3 py-1.5 rounded-lg transition-all"
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default WhatsAppHistory;
