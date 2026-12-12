const crypto = require("crypto");
const http = require("http");
const os = require("os");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("events");
const { createPairingCode, bindCaptureAddress, checkPhonePairing } = require("../../backend/phoneCapture.js");
const { PHONE_CAPTURE_NETWORK_WARNING } = require("../../shared/photoConsent.js");

const SESSION_TTL_MS = 300 * 1000;
const BASE_PORT = 47521;
const MAX_PORT_ATTEMPTS = 20;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const styles = fs.readFileSync(path.join(__dirname, "../design/tokens.css"), "utf8").replace("../assets/fonts/InterVariable.woff2", "/capture-font.woff2");
const fontPath = path.join(__dirname, "../assets/fonts/InterVariable.woff2");
const sessions = new Map();
const events = new EventEmitter();

let httpServer = null;
let boundPort = null;
let serverHost = null;
let startPromise = null;
let closePromise = null;
let sessionGeneration = 0;

function getLanIp(interfacesOverride) {
  const interfaces = interfacesOverride || os.networkInterfaces();
  const addresses = new Set();

  Object.values(interfaces).forEach((entries = []) => {
    entries.forEach((entry) => {
      const isIpv4 = entry.family === "IPv4" || entry.family === 4;
      if (isIpv4 && !entry.internal && entry.address) addresses.add(entry.address);
    });
  });

  const candidates = [...addresses];
  return candidates.length === 1 ? { ip: candidates[0] } : { candidates };
}

function resolveLanAddress(selectedIp) {
  const result = getLanIp();
  const candidates = result.ip ? [result.ip] : result.candidates;

  if (!candidates.length) {
    throw new Error("No LAN IPv4 address was found. Connect this computer to the same network as the phone.");
  }
  if (selectedIp && !candidates.includes(selectedIp)) {
    throw new Error("The selected LAN address is no longer available.");
  }

  return {
    ip: selectedIp || result.ip || candidates[0],
    candidates: candidates.length > 1 ? candidates : [],
  };
}

function clearSessionTimer(session) {
  if (session?.timer) {
    clearTimeout(session.timer);
    session.timer = null;
  }
}

function getSession(sessionId) {
  return sessions.get(sessionId);
}

function markConsumed(sessionId) {
  const session = sessions.get(sessionId);
  if (session) session.consumed = true;
}

async function startSession(options = {}) {
  const generation = sessionGeneration;
  const { ip, ttlMs = SESSION_TTL_MS } = options;
  const usb = options.usb === true;
  const network = usb ? { ip: "localhost", candidates: [] } : resolveLanAddress(ip);
  const port = await ensureServerStarted(usb ? "127.0.0.1" : "0.0.0.0");
  if (generation !== sessionGeneration) {
    await stopServerIfIdle();
    throw new Error("Phone capture was closed. Start a new session to continue.");
  }
  const sessionId = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString("hex");
  const pairingCode = createPairingCode();
  const expiresAt = Date.now() + ttlMs;

  const session = {
    token,
    pairingCode,
    usb,
    url: `http://${network.ip}:${port}/capture/${sessionId}`,
    captureAddress: null,
    wrongAttempts: 0,
    expiresAt,
    consumed: false,
    timer: null,
  };

  session.timer = setTimeout(() => {
    const current = sessions.get(sessionId);
    if (!current) return;
    if (!current.consumed) events.emit("session-expired", { sessionId });
    void stopSession(sessionId);
  }, ttlMs);
  session.timer.unref?.();

  sessions.set(sessionId, session);

  return {
    sessionId,
    token,
    pairingCode,
    url: session.url,
    expiresAt,
    ip: network.ip,
    candidates: network.candidates,
  };
}

async function openUsb(sessionId, open) {
  const { session } = validateSession(sessionId);
  if (!session?.usb) throw new Error("Start an Android USB session first.");
  if (session.usbOperation) throw new Error("The phone is already opening the capture page.");
  if (session.usbCleanup) return;
  const stillActive = () => validateSession(sessionId).session === session;
  session.usbOperation = (async () => {
    const cleanup = await open(session.url, stillActive);
    if (!stillActive()) await cleanup();
    else session.usbCleanup = cleanup;
  })();
  try {
    await session.usbOperation;
  } finally {
    session.usbOperation = null;
  }
}

async function stopSession(sessionId) {
  const session = sessions.get(sessionId);
  clearSessionTimer(session);
  sessions.delete(sessionId);
  await Promise.all([stopServerIfIdle(), session?.usbCleanup?.(), session?.usbOperation?.catch(() => {})]);
}

async function stopAllSessions() {
  sessionGeneration += 1;
  const previous = [...sessions.values()];
  previous.forEach(clearSessionTimer);
  sessions.clear();
  if (startPromise) await startPromise.catch(() => {});
  await Promise.all([stopServerIfIdle(true), ...previous.flatMap((session) => [session.usbCleanup?.(), session.usbOperation?.catch(() => {})])]);
}

function renderCapturePage(sessionId, token) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>SENOVA Member Photo</title>
  <style>
    ${styles}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;padding:24px 16px;background:var(--ui-surface);color:var(--ui-ink);font:16px var(--ui-font);display:flex;justify-content:center}.card{width:min(100%,420px)}h1{font-size:22px;margin:0 0 8px}.hint{color:var(--ui-muted);margin:0 0 16px}.picker,select,button{font:inherit;width:100%;padding:12px;margin-top:8px;border:1px solid var(--ui-control);border-radius:8px;background:var(--ui-surface);color:inherit}img,video{width:100%;max-height:54vh;object-fit:contain;margin-top:12px;border-radius:12px;background:var(--ui-canvas)}#upload{background:var(--ui-accent);color:var(--ui-surface);font-weight:650}#upload:disabled{background:var(--ui-muted)}.status{min-height:24px;color:var(--ui-muted)}.error{color:var(--ui-danger)}.success{color:var(--ui-accent)}[hidden]{display:none}
  </style>
</head>
<body><main class="card">
  <h1>SENOVA Gym</h1><p class="hint">Take or select the member photo, then upload it to the registration desk.</p>
  <p class="hint">${PHONE_CAPTURE_NETWORK_WARNING}</p>
  <label for="pairing-code">Four-digit code shown at the desk</label>
  <input class="picker" id="pairing-code" type="text" inputmode="numeric" maxlength="4" autocomplete="off">
  <label for="direction">Camera</label>
  <select id="direction"><option value="environment">Back camera</option><option value="user">Front camera</option></select>
  <button id="open-camera" type="button" hidden>Open camera preview</button>
  <video id="live-camera" muted autoplay playsinline hidden></video>
  <button id="snap" type="button" hidden>Take photo</button>
  <label for="photo">Take a photo with your phone or choose a file</label>
  <input class="picker" id="photo" type="file" accept="image/*" capture="environment">
  <img id="preview" alt="Selected member photo" hidden>
  <button id="retake" type="button" hidden>Retake</button>
  <button id="upload" type="button" disabled>Upload Photo</button>
  <p id="status" class="status"></p>
</main>
<script>
  const sessionId=${JSON.stringify(sessionId)};
  const token=${JSON.stringify(token)};
  const input=document.getElementById("photo");
  const code=document.getElementById("pairing-code");
  const preview=document.getElementById("preview");
  const upload=document.getElementById("upload");
  const status=document.getElementById("status");
  const direction=document.getElementById("direction");
  const video=document.getElementById("live-camera");
  const openCamera=document.getElementById("open-camera");
  const snap=document.getElementById("snap");
  const retake=document.getElementById("retake");
  let dataUrl="", uploading=false, finished=false, stream=null, cameraRequest=0;
  const stopCamera=()=>{cameraRequest++;stream?.getTracks().forEach(track=>track.stop());stream=null;video.srcObject=null;video.hidden=true;snap.hidden=true};
  const showPhoto=(url)=>{stopCamera();dataUrl=url;preview.src=url;preview.hidden=false;retake.hidden=false;updateButton();status.textContent="";status.className="status"};
  async function startCamera(){
    stopCamera();
    const request=cameraRequest;
    try{
      const next=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:direction.value}}});
      if(request!==cameraRequest||finished){next.getTracks().forEach(track=>track.stop());return}
      stream=next;video.srcObject=next;video.hidden=false;snap.hidden=false;status.textContent="";
    }catch{if(request===cameraRequest){status.textContent="Camera preview unavailable. Use the photo picker below.";status.className="status error"}}
  }
  openCamera.hidden=!(window.isSecureContext&&navigator.mediaDevices?.getUserMedia);
  openCamera.addEventListener("click",startCamera);
  direction.addEventListener("change",()=>{input.setAttribute("capture",direction.value);if(stream)void startCamera()});
  const encode=(source,width,height)=>{
    const scale=Math.min(1,1280/Math.max(width,height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
    canvas.getContext("2d").drawImage(source,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/jpeg",0.88);
  };
  snap.addEventListener("click",()=>{if(video.videoWidth)showPhoto(encode(video,video.videoWidth,video.videoHeight))});
  retake.addEventListener("click",()=>{dataUrl="";input.value="";preview.removeAttribute("src");preview.hidden=true;retake.hidden=true;updateButton();if(!openCamera.hidden)void startCamera();else input.click()});
  window.addEventListener("pagehide",stopCamera);
  const ready=()=>dataUrl&&/^[0-9]{4}$/.test(code.value);
  const updateButton=()=>{upload.disabled=uploading||finished||!ready()};
  code.addEventListener("input",updateButton);

  input.addEventListener("change",async()=>{
    const file=input.files&&input.files[0];
    if(!file)return;
    if(!file.type.startsWith("image/")){status.textContent="Please choose an image file.";status.className="status error";return}
    if(file.size>25*1024*1024){status.textContent="Choose an image under 25 MB.";status.className="status error";return}
    try{
      const image=await createImageBitmap(file);
      try{showPhoto(encode(image,image.width,image.height))}finally{image.close()}
    }catch{status.textContent="Could not read this photo.";status.className="status error"}
  });

  upload.addEventListener("click",async()=>{
    if(!ready()||uploading||finished)return;
    uploading=true;updateButton();status.textContent="Uploading…";status.className="status";
    try{
      const response=await fetch("/upload/"+sessionId,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,code:code.value,photo:dataUrl})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok){if(response.status===410)finished=true;throw new Error(result.error||("Upload failed ("+response.status+")"))}
      finished=true;status.textContent="Photo received. You may close this page.";status.className="status success";input.disabled=true;code.disabled=true;openCamera.disabled=true;retake.hidden=true;stopCamera();
    }catch(error){status.textContent=error.message||"Upload failed.";status.className="status error"}
    finally{uploading=false;updateButton()}
  });
</script></body></html>`;
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Cache-Control": "no-store",
  });
  res.end(json);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(html);
}

function validateSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return { status: 404, error: "Unknown capture session." };
  if (Date.now() >= session.expiresAt) return { status: 410, error: "This capture session has expired." };
  if (session.consumed) return { status: 410, error: "This capture session has already been used." };
  return { session };
}

function handleGetCapture(req, res, sessionId) {
  const result = validateSession(sessionId);
  if (!result.session) {
    return sendHtml(res, result.status, `<h1>Capture unavailable</h1><p>${result.error} Ask staff to generate a new QR code.</p>`);
  }
  const bound = bindCaptureAddress(result.session, req.socket.remoteAddress);
  if (!bound) return sendHtml(res, 403, "<h1>Capture opened on another phone</h1><p>Ask staff for a new QR code.</p>");
  result.session.captureAddress = bound.captureAddress;
  return sendHtml(res, 200, renderCapturePage(sessionId, result.session.token));
}

function validateImageDataUrl(photo) {
  const match = photo.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([a-z0-9+/]+={0,2})$/i);
  if (!match) return false;

  const [, type, encoded] = match;
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length) return false;
  const canonical = bytes.toString("base64").replace(/=+$/, "");
  if (canonical !== encoded.replace(/=+$/, "")) return false;

  const normalizedType = type.toLowerCase();
  if (normalizedType === "jpeg" || normalizedType === "jpg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (normalizedType === "png") {
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (normalizedType === "webp") {
    return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  }
  return bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
}

function handleUpload(req, res, sessionId) {
  const initial = validateSession(sessionId);
  if (!initial.session) return sendJson(res, initial.status, { error: initial.error });
  const address = req.socket.remoteAddress;
  if (!address || initial.session.captureAddress !== address) return sendJson(res, 403, { error: "Open the capture page on this phone first." });

  const chunks = [];
  let bytes = 0;
  let rejected = false;

  req.on("data", (chunk) => {
    if (rejected) return;
    bytes += chunk.length;
    if (bytes > MAX_UPLOAD_BYTES) {
      rejected = true;
      chunks.length = 0;
      sendJson(res, 413, { error: "Photo is too large. The maximum upload size is 10MB." });
      return;
    }
    chunks.push(chunk);
  });

  req.on("end", () => {
    if (rejected) return;

    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return sendJson(res, 400, { error: "Malformed JSON request." });
    }

    if (typeof body?.token !== "string" || typeof body?.photo !== "string") {
      return sendJson(res, 400, { error: "Both token and photo are required." });
    }

    const current = validateSession(sessionId);
    if (!current.session) return sendJson(res, current.status, { error: current.error });
    const paired = checkPhonePairing(current.session, address, body.token, body.code);
    if (!paired.ok) {
      if (paired.wrongAttempts) current.session.wrongAttempts = paired.wrongAttempts;
      if (paired.expired) {
        clearSessionTimer(current.session);
        current.session.consumed = true;
        events.emit("session-expired", { sessionId });
        res.once("finish", () => { void stopSession(sessionId); });
      }
      return sendJson(res, paired.status, { error: paired.error });
    }

    if (!validateImageDataUrl(body.photo)) {
      return sendJson(res, 400, { error: "Photo must be a valid JPEG, PNG, WebP, or GIF base64 data URL." });
    }

    markConsumed(sessionId);
    events.emit("photo-received", { sessionId, photo: body.photo });
    return sendJson(res, 200, { success: true });
  });

  req.on("error", () => {
    rejected = true;
  });
}

function requestListener(req, res) {
  let pathname;
  try {
    pathname = new URL(req.url || "/", "http://localhost").pathname;
  } catch {
    return sendJson(res, 400, { error: "Invalid URL." });
  }

  if (pathname === "/capture-font.woff2" && req.method === "GET") {
    const font = fs.readFileSync(fontPath);
    res.writeHead(200, { "Content-Type": "font/woff2", "Content-Length": font.length, "Cache-Control": "private, max-age=300" });
    return res.end(font);
  }

  const match = pathname.match(/^\/(capture|upload)\/([a-f0-9-]+)$/i);
  if (!match) return sendJson(res, 404, { error: "Not found." });

  const [, route, sessionId] = match;
  if (route === "capture" && req.method === "GET") return handleGetCapture(req, res, sessionId);
  if (route === "upload" && req.method === "POST") return handleUpload(req, res, sessionId);
  res.setHeader("Allow", route === "capture" ? "GET" : "POST");
  return sendJson(res, 405, { error: "Method not allowed." });
}

async function ensureServerStarted(host) {
  if (startPromise) {
    await startPromise;
    return ensureServerStarted(host);
  }
  if (httpServer?.listening && boundPort) {
    if (serverHost !== host) throw new Error("Close the other phone capture session first.");
    return boundPort;
  }
  if (closePromise) {
    await closePromise;
    return ensureServerStarted(host);
  }

  startPromise = new Promise((resolve, reject) => {
    let port = host === "127.0.0.1" ? 0 : BASE_PORT;
    let attempts = 0;

    const listen = () => {
      const server = http.createServer(requestListener);
      server.once("error", (error) => {
        if (error.code === "EADDRINUSE" && attempts < MAX_PORT_ATTEMPTS) {
          attempts += 1;
          port += 1;
          listen();
          return;
        }
        startPromise = null;
        reject(error);
      });
      server.listen(port, host, () => {
        server.removeAllListeners("error");
        server.on("error", (error) => events.emit("server-error", error));
        httpServer = server;
        serverHost = host;
        boundPort = server.address().port;
        startPromise = null;
        resolve(boundPort);
      });
    };

    listen();
  });

  return startPromise;
}

async function stopServerIfIdle(force = false) {
  if ((!force && sessions.size > 0) || !httpServer) return;
  if (closePromise) return closePromise;

  const server = httpServer;
  httpServer = null;
  boundPort = null;
  server.closeAllConnections?.();
  closePromise = new Promise((resolve) => {
    server.close(() => {
      closePromise = null;
      resolve();
    });
  });
  return closePromise;
}

module.exports = {
  events,
  startSession,
  stopSession,
  stopAllSessions,
  getLanIp,
  getSession,
  openUsb,
  markConsumed,
  getBoundPort: () => boundPort,
  SESSION_TTL_MS,
  MAX_UPLOAD_BYTES,
};
