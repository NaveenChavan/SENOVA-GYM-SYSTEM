import React, { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { PHONE_CAPTURE_NETWORK_WARNING } from "../../shared/photoConsent.js";

const electron = typeof window !== "undefined" ? window.electron || null : null;

const OUTPUT_SIZE = 480;
const JPEG_QUALITY = 0.8;

function drawSquare(source, sourceWidth, sourceHeight) {
  const size = Math.min(sourceWidth, sourceHeight);
  const sourceX = Math.max(0, (sourceWidth - size) / 2);
  const sourceY = Math.max(0, (sourceHeight - size) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const context = canvas.getContext("2d");
  context.drawImage(
    source,
    sourceX,
    sourceY,
    size,
    size,
    0,
    0,
    OUTPUT_SIZE,
    OUTPUT_SIZE,
  );
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

function normalizePhoto(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        resolve(drawSquare(image, image.naturalWidth, image.naturalHeight));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error("The received image could not be decoded."));
    image.src = dataUrl;
  });
}

const statusText = {
  starting: "Starting phone capture…",
  waiting: "Waiting for phone",
  received: "Photo received",
  saved: "Saved",
  expired: "Session expired. Start a new capture.",
  error: "Camera unavailable",
};

const CameraCapture = ({ onCapture, onClose }) => {
  const [activeTab, setActiveTab] = useState("");
  const [session, setSession] = useState(null);
  const [selectedIp, setSelectedIp] = useState("");
  const [ipCandidates, setIpCandidates] = useState([]);
  const [status, setStatus] = useState("");
  const [connection, setConnection] = useState("");
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");

  const captureCallbacks = useRef({ onCapture, onClose });
  useEffect(() => { captureCallbacks.current = { onCapture, onClose }; }, [onCapture, onClose]);

  const sessionRef = useRef(null);
  const streamRef = useRef(null);
  const videoRef = useRef(null);
  const closeTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const mobileRequestRef = useRef(0);
  const cameraRequestRef = useRef(0);

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stopMobileSession = useCallback(async () => {
    const current = sessionRef.current;
    sessionRef.current = null;
    if (!current || !electron) return;
    try {
      await electron.ipcRenderer.invoke("stop-camera-session", current.sessionId);
    } catch {
      // Closing the modal/window can tear down IPC before this promise settles.
    }
  }, []);

  const startMobileSession = useCallback(async (ip) => {
    const requestId = ++mobileRequestRef.current;
    setError("");
    setPhoto(null);
    setSession(null);
    setStatus("starting");
    setConnection("");
    await stopMobileSession();
    if (!mountedRef.current || requestId !== mobileRequestRef.current) return;

    if (!electron) {
      setStatus("error");
      setError("Mobile capture is available only in the Electron desktop app.");
      return;
    }

    try {
      const result = await electron.ipcRenderer.invoke("start-camera-session", { ip, consentGranted: true });
      if (!mountedRef.current || requestId !== mobileRequestRef.current) {
        if (result?.sessionId) {
          void electron.ipcRenderer.invoke("stop-camera-session", result.sessionId);
        }
        return;
      }
      if (!result?.success) throw new Error(result?.error || "Could not start camera session.");

      const nextSession = {
        sessionId: result.sessionId,
        pairingCode: result.pairingCode,
        url: result.url,
        ip: result.ip,
        expiresAt: result.expiresAt,
      };
      sessionRef.current = nextSession;
      setSession(nextSession);
      setSelectedIp(result.ip || ip || "");
      setIpCandidates(Array.isArray(result.candidates) ? result.candidates : []);
      setStatus("waiting");
    } catch (startError) {
      if (!mountedRef.current || requestId !== mobileRequestRef.current) return;
      setSession(null);
      setStatus("error");
      setError(startError.message || "Could not start the mobile camera server.");
    }
  }, [stopMobileSession]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevices([]);
      return [];
    }
    const allDevices = await navigator.mediaDevices.enumerateDevices();
    const cameras = allDevices.filter((device) => device.kind === "videoinput");
    if (mountedRef.current) setDevices(cameras);
    return cameras;
  }, []);

  const startCamera = useCallback(async (deviceId = "") => {
    stopCameraStream();
    const requestId = ++cameraRequestRef.current;
    setPhoto(null);
    setError("");
    setStatus("starting");

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError("This device does not support camera access.");
      return;
    }

    try {
      const video = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
      if (deviceId) video.deviceId = { exact: deviceId };

      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (!mountedRef.current || activeTab !== "camera" || requestId !== cameraRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const actualDeviceId = track?.getSettings?.().deviceId || deviceId;
      if (actualDeviceId) setSelectedDeviceId(actualDeviceId);

      track?.addEventListener("ended", () => {
        if (!mountedRef.current || requestId !== cameraRequestRef.current) return;
        streamRef.current = null;
        void refreshDevices().then((cameras) => {
          if (mountedRef.current && requestId === cameraRequestRef.current) {
            setSelectedDeviceId(cameras[0]?.deviceId || "");
          }
        }).catch(() => {});
        setStatus("error");
        setError("The selected camera was disconnected. Reconnect it and try again.");
      }, { once: true });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      await refreshDevices().catch(() => {});
      if (mountedRef.current && requestId === cameraRequestRef.current) setStatus("waiting");
    } catch (cameraError) {
      if (!mountedRef.current || requestId !== cameraRequestRef.current) return;
      setStatus("error");
      if (cameraError.name === "NotAllowedError") {
        setError("Camera permission was denied. Allow camera access and try again.");
      } else if (cameraError.name === "OverconstrainedError" || cameraError.name === "NotFoundError") {
        setError("The selected camera is unavailable. Connect a camera and try again.");
      } else {
        setError(cameraError.message || "Could not start this computer’s camera.");
      }
      await refreshDevices().catch(() => {});
    }
  }, [activeTab, refreshDevices, stopCameraStream]);

  useEffect(() => {
    mountedRef.current = true;

    const handlePhoto = async (_event, payload) => {
      if (!payload || payload.sessionId !== sessionRef.current?.sessionId) return;
      setStatus("received");
      try {
        const normalized = await normalizePhoto(payload.photo);
        if (mountedRef.current && payload.sessionId === sessionRef.current?.sessionId) {
          captureCallbacks.current.onCapture(normalized);
          captureCallbacks.current.onClose();
        }
      } catch (imageError) {
        if (!mountedRef.current || payload.sessionId !== sessionRef.current?.sessionId) return;
        setStatus("error");
        setError(imageError.message || "The phone photo could not be processed.");
      }
    };

    const handleExpired = (_event, payload) => {
      if (!payload || payload.sessionId !== sessionRef.current?.sessionId) return;
      sessionRef.current = null;
      setSession(null);
      setStatus("expired");
    };

    electron?.ipcRenderer.on("photo-received", handlePhoto);
    electron?.ipcRenderer.on("camera-session-expired", handleExpired);

    return () => {
      mountedRef.current = false;
      mobileRequestRef.current += 1;
      cameraRequestRef.current += 1;
      electron?.ipcRenderer.removeListener("photo-received", handlePhoto);
      electron?.ipcRenderer.removeListener("camera-session-expired", handleExpired);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      stopCameraStream();
      void stopMobileSession();
    };
  }, [stopMobileSession, stopCameraStream]);

  useEffect(() => {
    if (activeTab === "mobile") {
      stopCameraStream();
      void startMobileSession();
      return;
    }

    void stopMobileSession();
    if (activeTab === "camera") void startCamera();
    else stopCameraStream();
  }, [activeTab, startMobileSession, startCamera, stopMobileSession, stopCameraStream]);

  useEffect(() => {
    if (activeTab !== "camera" || !navigator.mediaDevices?.addEventListener) return undefined;
    let subscribed = true;
    const handleDeviceChange = async () => {
      const cameras = await refreshDevices().catch(() => null);
      if (!subscribed || !cameras) return;
      if (selectedDeviceId && !cameras.some((device) => device.deviceId === selectedDeviceId)) {
        cameraRequestRef.current += 1;
        stopCameraStream();
        setSelectedDeviceId(cameras[0]?.deviceId || "");
        setStatus("error");
        setError("The selected camera was disconnected. Select another camera.");
      }
    };
    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);
    return () => {
      subscribed = false;
      navigator.mediaDevices.removeEventListener("devicechange", handleDeviceChange);
    };
  }, [activeTab, refreshDevices, selectedDeviceId, stopCameraStream]);

  // Rebind the live stream whenever the <video> element is (re)mounted, e.g.
  // after Retake — the element unmounts while a photo preview is shown, so the
  // remounted element needs srcObject reattached to display the live feed.
  useEffect(() => {
    if (activeTab === "camera" && !photo && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [activeTab, photo]);

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    void stopMobileSession();
    mobileRequestRef.current += 1;
    cameraRequestRef.current += 1;
    setConnection("");
    setStatus("");
    setError("");
    setPhoto(null);
    setActiveTab(tab);
  };

  const captureCameraPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("The camera preview is not ready yet.");
      return;
    }
    try {
      setPhoto(drawSquare(video, video.videoWidth, video.videoHeight));
      setStatus("received");
    } catch (captureError) {
      setStatus("error");
      setError(captureError.message || "Could not capture the photo.");
    }
  };

  const retake = () => {
    setPhoto(null);
    setError("");
    if (activeTab === "mobile") {
      void startMobileSession(selectedIp);
    } else if (streamRef.current) {
      setStatus("waiting");
    } else if (activeTab === "camera") {
      void startCamera(selectedDeviceId);
    }
  };

  const readFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) { setError("Choose an image under 25 MB."); return; }
    const request = mobileRequestRef.current;
    setError("");
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (mountedRef.current && request === mobileRequestRef.current) {
          setPhoto(drawSquare(bitmap, bitmap.width, bitmap.height));
          setStatus("received");
        }
      } finally { bitmap.close(); }
    } catch {
      if (mountedRef.current && request === mobileRequestRef.current) setError("Could not read that image.");
    }
  };

  const testConnection = async () => {
    const current = sessionRef.current;
    if (!current) return;
    try {
      const result = await electron.ipcRenderer.invoke("camera-session-status", current.sessionId);
      if (sessionRef.current !== current) return;
      setConnection(result.connected ? "Phone reached the capture page."
        : "Phone has not reached the capture page. Check your local connection or try a different network address.");
    } catch {
      if (sessionRef.current === current) setConnection("Could not check the connection.");
    }
  };

  const save = () => {
    if (!photo) return;
    onCapture(photo);
    setStatus("saved");
    closeTimerRef.current = setTimeout(onClose, 300);
  };

  const close = () => {
    mobileRequestRef.current += 1;
    cameraRequestRef.current += 1;
    stopCameraStream();
    void stopMobileSession();
    onClose();
  };

  const currentStatusText = activeTab === "camera"
    ? {
        starting: "Starting this computer’s camera…",
        waiting: "Camera ready",
        received: "Photo captured",
        saved: "Saved",
        error: "Computer camera unavailable",
      }[status] || statusText[status] || status
    : statusText[status] || status;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center ui-scrim p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-capture-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="w-full max-w-2xl max-h-[94vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white camera-sheet">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="camera-capture-title" className="text-lg font-bold text-slate-900">Capture Member Photo</h2>
            <p className="mt-0.5 text-xs text-slate-500">Photos are saved as 480 × 480 JPEG images.</p>
          </div>
          <button type="button" onClick={close} className="rounded-lg px-3 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100" aria-label="Close camera capture">✕</button>
        </header>

        <div className="p-5">
          <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[["camera", "Use a webcam"], ["mobile", "Pair with phone"], ["file", "Upload from file"]].map(([tab, label]) => (
              <button type="button" key={tab} aria-pressed={activeTab === tab} onClick={() => switchTab(tab)}
                className={`desk-button${activeTab === tab ? " desk-primary" : ""}`}>{label}</button>
            ))}
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-rose-700" role="alert">{error}</div>
          )}

          {activeTab === "mobile" ? (
            <section className="text-center">
              <p className="mb-3 text-xs font-semibold text-amber-800">{PHONE_CAPTURE_NETWORK_WARNING}</p>
              <details className="mb-4 rounded-lg border border-slate-200 p-3 text-left text-sm">
                <summary className="cursor-pointer font-semibold">Connect by Wi-Fi, hotspot or USB tethering</summary>
                <ul className="mt-2 list-disc space-y-2 pl-5">
                  <li>Connect the computer and phone to the same private Wi-Fi, or connect the computer to the hotspot on the phone you are using to scan.</li>
                  <li>For a wired connection on Android, connect a USB data cable and turn on USB tethering in the phone’s network settings. Refresh the pairing link after connecting.</li>
                  <li>If the page is unreachable, try another network address, a private router or a webcam. Capture uses a local connection and needs no internet. Some phones limit hotspot or tethering when mobile data is off.</li>
                </ul>
              </details>
              {!photo && session && (
                <>
                  {ipCandidates.length > 1 && (
                    <label className="mx-auto mb-4 block max-w-sm text-left text-xs font-bold text-slate-600">
                      Network address
                      <select
                        value={selectedIp}
                        onChange={(event) => {
                          const ip = event.target.value;
                          setSelectedIp(ip);
                          void startMobileSession(ip);
                        }}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800"
                      >
                        {ipCandidates.map((ip) => <option key={ip} value={ip}>{ip}</option>)}
                      </select>
                    </label>
                  )}
                  <div className="mx-auto w-fit rounded-2xl border border-slate-200 bg-white p-4 ">
                    <QRCodeSVG value={session.url} size={230} level="M" includeMargin title="SENOVA phone capture QR code" />
                  </div>
                  <p className="mt-4 text-sm font-bold text-slate-800">Scan this QR code with the phone camera.</p>
                  <p className="mt-2 text-sm text-slate-700">Enter pairing code <strong className="text-lg">{session.pairingCode}</strong> on the phone.</p>
                  <p className="mt-1 text-xs text-slate-500">The code expires in 5 minutes.</p>
                  <p className="mx-auto mt-3 max-w-md break-all text-xs text-slate-400">LAN address {session.ip} · {session.url}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button type="button" className="desk-button" onClick={testConnection}>Test connection</button>
                    <button type="button" className="desk-button" onClick={() => startMobileSession()}>Refresh pairing link</button>
                  </div>
                </>
              )}

              {!photo && status === "expired" && (
                <button type="button" onClick={() => startMobileSession(selectedIp)} className="mt-3 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700">Generate New QR Code</button>
              )}
              {!photo && status === "error" && (
                <button type="button" onClick={() => startMobileSession()} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700">Try Again</button>
              )}
            </section>
          ) : activeTab === "file" ? (
            !photo && <label className="block text-sm">Choose a photo
              <input className="mt-2 block" type="file" accept="image/*" onChange={readFile} />
            </label>
          ) : activeTab === "camera" ? (
            <section>
              <p className="mb-3 text-sm text-slate-600">Use the built-in camera, a USB webcam, or an Android phone with USB Webcam mode. For a supported phone, connect a data cable and choose <strong>Webcam</strong> in its USB options.</p>
              {devices.length > 0 && (
                <label className="mb-4 block text-xs font-bold text-slate-600">
                  Camera device
                  <select
                    value={selectedDeviceId}
                    onChange={(event) => {
                      setSelectedDeviceId(event.target.value);
                      void startCamera(event.target.value);
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800"
                  >
                    {!devices.some(({ deviceId }) => deviceId === selectedDeviceId) && <option value="">Select a camera</option>}
                    {devices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>
                    ))}
                  </select>
                </label>
              )}
              {!photo && (
                <div className="camera-preview overflow-hidden rounded-2xl bg-slate-50">
                  <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
                </div>
              )}
            </section>
          ) : null}
          {connection && <p className="mt-3 text-sm" role="status">{connection}</p>}

          {photo && (
            <div className="mx-auto max-w-md">
              <img src={photo} alt="Member photo preview" className="camera-preview w-full rounded-2xl border border-slate-200 object-contain " />
            </div>
          )}

          {currentStatusText && <div className={`mt-4 rounded-xl px-4 py-3 text-center text-sm font-bold ${status === "expired" || status === "error" ? "bg-slate-50 text-rose-700" : status === "received" || status === "saved" ? "bg-slate-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`} aria-live="polite">
            {currentStatusText}
          </div>}

          <footer className="mt-5 flex flex-wrap justify-end gap-3">
            <button type="button" onClick={close} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50">Cancel</button>
            {!photo && activeTab === "camera" && status === "error" && (
              <button type="button" onClick={() => startCamera(selectedDeviceId)} className="rounded-xl border border-blue-300 px-5 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50">Retry Camera</button>
            )}
            {!photo && activeTab === "camera" && (
              <button type="button" onClick={captureCameraPhoto} disabled={status !== "waiting"} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">Capture</button>
            )}
            {photo && (
              <>
                <button type="button" onClick={retake} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Retake</button>
                <button type="button" onClick={save} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-600">Save Photo</button>
              </>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
};

export default CameraCapture;
