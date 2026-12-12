import { useEffect, useRef, useState } from "react";
import { faceLandmarkMetrics, runLivenessCheck } from "../../shared/liveness.js";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const styles = {
  neutral: "border-slate-200 bg-white text-slate-700",
  accepted: "border-emerald-400 bg-emerald-950 text-emerald-100",
  warning: "border-amber-400 bg-amber-950 text-amber-100",
  blocked: "border-rose-400 bg-rose-950 text-rose-100",
};

export default function AttendanceKiosk() {
  const videoRef = useRef(null);
  const [display, setDisplay] = useState({ kind: "neutral", text: "Starting camera…" });

  useEffect(() => {
    const api = window.attendanceKiosk;
    let active = true;
    let stream;
    const status = (kind, text, detail) => { if (active) setDisplay({ kind, text, detail }); };

    async function start() {
      try {
        const video = videoRef.current;
        const lib = await import("../services/faceRecognition");
        const { success, descriptors, threshold, error } = await api.getFaceData();
        if (!active) return;
        if (!success) throw new Error(error);
        const labeled = descriptors.flatMap(({ id, descriptor }) => {
          const parsed = lib.arrayToDescriptor(descriptor);
          return parsed ? [{ label: String(id), descriptors: [parsed] }] : [];
        });
        if (labeled.length === 0) throw new Error("No face profiles are ready.");
        const matcher = await lib.buildMatcher(labeled, threshold ?? lib.MATCH_THRESHOLD);
        if (!active) return;
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return; }
        video.srcObject = stream;
        await video.play();
        status("neutral", "Look at the camera", "One person at a time.");

        while (active) {
          const result = await runLivenessCheck({
            capture: async (withDescriptor) => {
              const { count, face } = await lib.detectLivenessFrame(video, { withDescriptor });
              return { count, metrics: face ? faceLandmarkMetrics(face.landmarks) : null, descriptor: face?.descriptor };
            },
            match: (descriptor) => lib.matchDescriptor(matcher, descriptor),
            active: () => active,
            onChallenge: (text) => status("warning", text),
          });
          if (!active) break;
          if (result.match) {
            const receipt = await api.checkIn(Number(result.match.label));
            if (receipt.success) {
              const days = receipt.daysLeft;
              status(days != null && days <= 7 ? "warning" : "accepted", `Welcome, ${receipt.firstName || "member"}`,
                days == null ? "Check-in recorded." : `Check-in recorded · ${days} day${days === 1 ? "" : "s"} left`);
            } else if (receipt.duplicate) {
              status("warning", "Already checked in today.");
            } else {
              status("blocked", "Ask the front desk.", "Check-in could not be recorded.");
            }
            await delay(5000);
          } else if (result.reason !== "no-face") {
            status("blocked", "Ask the front desk.", result.reason === "multiple" ? "One person at a time." : undefined);
            await delay(2500);
          } else {
            await delay(500);
          }
          status("neutral", "Look at the camera", "One person at a time.");
        }
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        status("blocked", "Ask the front desk.", "The camera or face profiles are unavailable.");
      }
    }

    void start();
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 p-6 text-slate-600">
      <header className="flex w-full max-w-4xl items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Attendance check-in</h1>
        <button type="button" onClick={() => void window.attendanceKiosk.close()} className="rounded-lg border border-slate-500 px-3 py-2 text-sm">
          Exit to lock screen
        </button>
      </header>
      <video ref={videoRef} autoPlay playsInline muted className="aspect-[4/3] max-h-[50vh] w-full max-w-xl rounded-2xl bg-slate-50 object-contain -scale-x-100" />
      <section aria-live="polite" className={`w-full max-w-4xl rounded-2xl border p-6 text-center ${styles[display.kind]}`}>
        <p className="text-3xl font-bold sm:text-5xl">{display.text}</p>
        {display.detail && <p className="mt-3 text-lg">{display.detail}</p>}
      </section>
    </main>
  );
}
