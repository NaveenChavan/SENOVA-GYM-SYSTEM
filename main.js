const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const { Client, LocalAuth } = require("whatsapp-web.js");
const cameraServer = require("./src/services/cameraServer");
const { openEncryptedDatabase } = require("./db.js");

let whatsappClient,
  mainWindow,
  latestQrToken = null,
  whatsappStatus = "INITIALIZING";

// DATABASE INITIALIZATION — gym.db is now a whole-file SQLCipher-encrypted
// database (see db.js): every byte on disk, not just individual columns, is
// unreadable without the key. openEncryptedDatabase() transparently migrates
// an existing plaintext gym.db from before this change, in place, on first
// open. better-sqlite3-multiple-ciphers is fully synchronous — every query
// below returns/throws directly, there is no (err, rows) => {} callback.
//
// IMPORTANT: this is deliberately NOT opened here at module-load time.
// Electron's safeStorage (which protects the cipher key — see crypto.js)
// is unreliable before app.whenReady() resolves: isEncryptionAvailable()
// can incorrectly report false this early, which would silently derive the
// WRONG fallback key and fail to open the real encrypted database. `db` is
// actually initialized inside app.whenReady() below, then this binding is
// populated — every function in this file that references `db` is only
// ever invoked from an IPC handler or broadcast call that happens after
// the renderer has loaded, i.e. always after app.whenReady() has resolved,
// so the closures below are safe despite `db` being assigned later.
let db;

function initializeDatabase() {
  db = openEncryptedDatabase(path.join(app.getPath("userData"), "gym.db"));
  console.log("Connected to the encrypted local SQLite database.");

  // STRICT SYNCHRONOUS SCHEMA COMPLIANCE
  // Members Table Creation
  db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
      age INTEGER, sex TEXT, plan TEXT, paymentMode TEXT, amountPaid REAL,
      amountPending REAL, joinDate TEXT, expiryDate TEXT, status TEXT DEFAULT 'Active',
      assignedTrainerId TEXT DEFAULT 'None', photo TEXT DEFAULT NULL
    )
  `);

  // Safe Column Injections for backward compatibility without breaking
  // execution — ALTER TABLE ADD COLUMN throws if the column already exists,
  // so each is wrapped individually and the error is swallowed.
  const addColumnIfMissing = (sql) => {
    try {
      db.exec(sql);
    } catch {
      /* column already exists — expected on every run after the first */
    }
  };
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN assignedTrainerId TEXT DEFAULT 'None'`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN photo TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN joinTime TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN notes TEXT DEFAULT NULL`);
  addColumnIfMissing(`ALTER TABLE members ADD COLUMN faceDescriptor TEXT DEFAULT NULL`);

  // Meta & Settings Tables
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  db.exec(
    `CREATE TABLE IF NOT EXISTS trainers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, specialization TEXT, phone TEXT, assignedClients INTEGER DEFAULT 0)`,
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS auth_session (id TEXT PRIMARY KEY, user_email TEXT, gym_registered INTEGER DEFAULT 0, subscription_status TEXT DEFAULT 'NONE')`,
  );

  // Attendance Table
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      memberName TEXT NOT NULL,
      phone TEXT NOT NULL,
      checkInTime TEXT NOT NULL,
      date TEXT NOT NULL
    )
  `);

  // Auto Expiry-Reminder Log — tracks which reminder "stage" has already
  // been sent for a member's CURRENT expiryDate, so the periodic scheduler
  // (see checkExpiryReminders) never sends the same stage twice. Keying on
  // (memberId, reminderType, expiryDate) means a renewal — which changes
  // expiryDate — naturally makes the member eligible for the whole
  // before/on/after sequence again for their new cycle.
  db.exec(`
    CREATE TABLE IF NOT EXISTS reminder_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memberId INTEGER NOT NULL,
      reminderType TEXT NOT NULL,
      expiryDate TEXT NOT NULL,
      sentAt TEXT NOT NULL,
      UNIQUE(memberId, reminderType, expiryDate)
    )
  `);
}

// 🚀 LIVE BROADCAST AGGREGATORS (Ensures frontend auto-syncs without manual reload)
function broadcastTrainersAndMembers(targetEvent = null) {
  let trainers, members;
  try {
    trainers = db.prepare(`SELECT * FROM trainers ORDER BY id DESC`).all();
    members = db
      .prepare(`SELECT id, name, phone, assignedTrainerId FROM members WHERE status = 'Active'`)
      .all();
  } catch (err) {
    console.error("[broadcastTrainersAndMembers]", err.message);
    return;
  }

  const integrated = trainers.map((t) => {
    const clients = (members || [])
      .filter((m) => String(m.assignedTrainerId) === String(t.id))
      .map((m) => ({ name: m.name, phone: m.phone }));
    return { ...t, clients, assignedClients: clients.length };
  });

  if (targetEvent)
    targetEvent.reply("get-trainers-response", { success: true, data: integrated });
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("get-trainers-response", { success: true, data: integrated });
}

function broadcastMembersList(targetEvent = null) {
  let rows;
  try {
    rows = db.prepare(`SELECT * FROM members ORDER BY id DESC`).all();
  } catch (err) {
    console.error("[broadcastMembersList]", err.message);
    return;
  }
  if (targetEvent) targetEvent.reply("get-members-response", { success: true, data: rows });
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("get-members-response", { success: true, data: rows });
}

// 📱 WHATSAPP BACKGROUND ENGINE ─ Robust Startup Manager
const fs = require("fs");
const dns = require("dns");

const WA_MAX_RETRIES = 5;
const WA_WATCHDOG_MS = 60000;
const WA_BACKOFF_BASE = 5000; // exponential: 5s, 10s, 20s, 40s, 80s

let waWatchdog = null;

function broadcastWhatsAppStatus() {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("whatsapp-status-update", whatsappStatus);
}

/**
 * Remove all stale Chromium/LevelDB lock files that prevent clean startup.
 */
function cleanStaleLocks() {
  const sessionPath = path.join(__dirname, ".wwebjs_auth", "session");
  // Top-level Chromium locks
  const topLocks = ["SingletonLock", "SingletonCookie", "SingletonSocket", "lockfile", "DevToolsActivePort"];
  topLocks.forEach((name) => {
    try { fs.unlinkSync(path.join(sessionPath, name)); } catch { /* lock file absent — nothing to clean */ }
  });
  // LevelDB LOCK files inside Default/ (recursive)
  const defaultPath = path.join(sessionPath, "Default");
  try {
    removeLockFilesRecursive(defaultPath);
  } catch { /* Default/ may not exist yet on first run */ }
}

function removeLockFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removeLockFilesRecursive(fullPath);
    } else if (entry.name === "LOCK") {
      try { fs.unlinkSync(fullPath); } catch { /* file may be held or already gone */ }
    }
  }
}

/**
 * Check internet connectivity by resolving web.whatsapp.com DNS.
 * Retries up to 10 times with 3s gaps before giving up.
 */
function waitForConnectivity() {
  return new Promise((resolve) => {
    let attempts = 0;
    const maxAttempts = 10;
    const check = () => {
      dns.resolve("web.whatsapp.com", (err) => {
        if (!err) {
          console.log("[WhatsApp] Network connectivity confirmed.");
          return resolve(true);
        }
        attempts++;
        if (attempts >= maxAttempts) {
          console.warn("[WhatsApp] Network check failed after 10 attempts. Proceeding anyway...");
          return resolve(false);
        }
        console.log(`[WhatsApp] Waiting for network... (attempt ${attempts}/${maxAttempts})`);
        setTimeout(check, 3000);
      });
    };
    check();
  });
}

/**
 * Core WhatsApp initializer with watchdog timer and full event registration.
 */
function initWhatsApp(retryCount = 0) {
  // Clear any previous watchdog
  if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }

  // Destroy previous client if it exists
  if (whatsappClient) {
    whatsappClient.destroy().catch(() => {});
    whatsappClient = null;
  }

  cleanStaleLocks();

  const attemptLabel = `${retryCount + 1}/${WA_MAX_RETRIES + 1}`;
  console.log(`[WhatsApp] ── Initialization attempt ${attemptLabel} ──`);
  whatsappStatus = retryCount === 0 ? "INITIALIZING" : "RETRYING";
  broadcastWhatsAppStatus();

  whatsappClient = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    },
  });

  // ─── Full Event Registration ───────────────────────────────

  whatsappClient.on("loading_screen", (percent, message) => {
    console.log(`[WhatsApp] Loading: ${percent}% — ${message}`);
    whatsappStatus = "LOADING";
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", `LOADING:${percent}`);
  });

  whatsappClient.on("authenticated", () => {
    console.log("[WhatsApp] Session authenticated successfully.");
    whatsappStatus = "AUTHENTICATED";
    broadcastWhatsAppStatus();
  });

  whatsappClient.on("qr", (qr) => {
    console.log("[WhatsApp] QR code received.");
    // QR means waiting for scan — cancel watchdog (user action needed)
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    latestQrToken = qr;
    whatsappStatus = "QR_READY";
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("whatsapp-qr", qr);
      mainWindow.webContents.send("whatsapp-status-update", "QR_READY");
    }
  });

  whatsappClient.on("ready", () => {
    console.log("[WhatsApp] ✓ Connected and ready.");
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    latestQrToken = null;
    whatsappStatus = "CONNECTED";
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", "CONNECTED");

    // Kick off the automatic expiry-reminder scheduler now that we can
    // actually send messages — see checkExpiryReminders/startExpiryReminderScheduler.
    startExpiryReminderScheduler();

    // Record the ACTUAL connected number (source of truth) separately from
    // the user-typed "WhatsApp Gateway Phone Number" label in Settings, so
    // staff can see if the two have drifted apart. client.info.wid.user is
    // the E.164-ish digits of whichever phone scanned the QR for this session.
    try {
      const linkedNumber = whatsappClient?.info?.wid?.user;
      if (linkedNumber) {
        db.prepare(
          `INSERT OR REPLACE INTO settings (key, value) VALUES ('whatsappLinkedNumber', ?)`,
        ).run(JSON.stringify(linkedNumber));
        broadcastSettings();
      }
    } catch (e) {
      console.error("[WhatsApp] Could not persist whatsappLinkedNumber:", e?.message || e);
    }
  });

  whatsappClient.on("change_state", (state) => {
    console.log(`[WhatsApp] State changed: ${state}`);
  });

  whatsappClient.on("disconnected", (reason) => {
    console.log(`[WhatsApp] Disconnected: ${reason}`);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappStatus = "DISCONNECTED";
    latestQrToken = null;
    whatsappClient = null;
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", "DISCONNECTED");
  });

  whatsappClient.on("auth_failure", (msg) => {
    console.error("[WhatsApp] Authentication failure:", msg);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappStatus = "AUTH_FAILURE";
    broadcastWhatsAppStatus();
  });

  // ─── Start watchdog BEFORE calling initialize ─────────────
  waWatchdog = setTimeout(() => {
    console.error(`[WhatsApp] ✗ Watchdog timeout (${WA_WATCHDOG_MS / 1000}s) — no READY event received.`);
    waWatchdog = null;

    // Force-kill the hung client
    if (whatsappClient) {
      whatsappClient.destroy().catch(() => {});
      whatsappClient = null;
    }

    // Retry with backoff
    if (retryCount < WA_MAX_RETRIES) {
      const delay = WA_BACKOFF_BASE * Math.pow(2, retryCount); // 5s, 10s, 20s, 40s, 80s
      console.log(`[WhatsApp] Retrying in ${delay / 1000}s... (attempt ${retryCount + 2}/${WA_MAX_RETRIES + 1})`);
      whatsappStatus = "RETRYING";
      broadcastWhatsAppStatus();
      setTimeout(() => initWhatsApp(retryCount + 1), delay);
    } else {
      console.error("[WhatsApp] ✗ All retry attempts exhausted. Status: FAILED.");
      whatsappStatus = "FAILED";
      broadcastWhatsAppStatus();
    }
  }, WA_WATCHDOG_MS);

  // ─── Launch initialize (catch handles immediate throw errors) ──
  whatsappClient.initialize().catch((err) => {
    console.error(`[WhatsApp] Initialize threw (attempt ${attemptLabel}):`, err?.message || err);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappClient = null;

    if (retryCount < WA_MAX_RETRIES) {
      const delay = WA_BACKOFF_BASE * Math.pow(2, retryCount);
      console.log(`[WhatsApp] Retrying in ${delay / 1000}s...`);
      whatsappStatus = "RETRYING";
      broadcastWhatsAppStatus();
      setTimeout(() => initWhatsApp(retryCount + 1), delay);
    } else {
      console.error("[WhatsApp] ✗ All retry attempts exhausted. Status: FAILED.");
      whatsappStatus = "FAILED";
      broadcastWhatsAppStatus();
    }
  });
}

/**
 * Explicitly relinks WhatsApp to a different account: logs out and destroys
 * the current client (so WhatsApp's servers see the session end, not just an
 * abandoned local session), deletes the persisted .wwebjs_auth session
 * folder, cleans stale Chromium/LevelDB locks, then restarts initWhatsApp
 * from scratch — which naturally emits a fresh "qr" event for a new phone
 * to scan. This is a deliberate, disruptive action (see the confirmation
 * dialog gating it in SettingsPage.jsx) — it is never triggered just by
 * editing the WhatsApp label text field.
 */
async function relinkWhatsApp() {
  if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }

  if (whatsappClient) {
    try { await whatsappClient.logout(); } catch { /* session may already be dead server-side */ }
    try { await whatsappClient.destroy(); } catch { /* already torn down */ }
    whatsappClient = null;
  }

  // logout() usually clears the session folder itself, but remove it
  // explicitly too — this is the "clear the old cache" step.
  const sessionAuthPath = path.join(__dirname, ".wwebjs_auth");
  try {
    fs.rmSync(sessionAuthPath, { recursive: true, force: true });
  } catch (e) {
    console.error("[WhatsApp] Could not remove .wwebjs_auth during relink:", e?.message || e);
  }

  cleanStaleLocks();

  whatsappStatus = "INITIALIZING";
  latestQrToken = null;
  broadcastWhatsAppStatus();

  initWhatsApp(0);
}

ipcMain.handle("relink-whatsapp", async () => {
  try {
    await relinkWhatsApp();
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || "Could not relink WhatsApp." };
  }
});

// ─── Application Window & Startup Sequence ─────────────────────

app.whenReady().then(() => {
  // Must happen after app.whenReady() — see initializeDatabase's call site
  // comment above `let db;` for why (safeStorage reliability).
  initializeDatabase();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1020,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  // In development the renderer is served by the Vite dev server; a packaged
  // build has no dev server, so load the bundled files from dist/ instead.
  if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, "dist", "index.html"));
  } else {
    mainWindow.loadURL("http://localhost:5173");
  }

  mainWindow.webContents.on("did-finish-load", async () => {
    console.log("[Startup] BrowserWindow fully loaded.");
    console.log("[Startup] Checking network connectivity...");
    await waitForConnectivity();
    console.log("[Startup] Starting WhatsApp engine...");
    initWhatsApp();
  });
});

// ========================================================
// CORE DISPATCH PIPELINES (IPC CHANNELS)
// ========================================================

ipcMain.on("request-whatsapp-status", (event) => {
  event.reply("whatsapp-status-update", whatsappStatus);
  if (latestQrToken) event.reply("whatsapp-qr", latestQrToken);
});

ipcMain.on("get-members", (event) => broadcastMembersList(event));
ipcMain.on("get-trainers", (event) => broadcastTrainersAndMembers(event));

// MOBILE CAMERA CAPTURE
ipcMain.handle("start-camera-session", async (_event, options = {}) => {
  try {
    const session = await cameraServer.startSession({
      ip: typeof options.ip === "string" ? options.ip : undefined,
    });
    return { success: true, ...session };
  } catch (error) {
    return { success: false, error: error.message || "Could not start the camera capture server." };
  }
});

ipcMain.handle("stop-camera-session", async (_event, sessionId) => {
  try {
    if (typeof sessionId === "string") await cameraServer.stopSession(sessionId);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message || "Could not stop the camera session." };
  }
});

cameraServer.events.on("photo-received", (payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("photo-received", payload);
  }
});

cameraServer.events.on("session-expired", (payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("camera-session-expired", payload);
  }
});

cameraServer.events.on("server-error", (error) => {
  console.error("[CameraServer] HTTP server error:", error);
});

// FACE RECOGNITION — persist a member's computed face descriptor (128-d JSON).
// Used to backfill/cache descriptors so attendance face-matching does not have
// to recompute from the stored photo on every scan. Does not touch photo/save.
ipcMain.on("save-face-descriptor", (event, payload) => {
  const { id, descriptor } = payload || {};
  if (!id || !Array.isArray(descriptor) || descriptor.length !== 128) {
    return event.reply("save-face-descriptor-response", { success: false, error: "Invalid descriptor payload." });
  }
  try {
    db.prepare(`UPDATE members SET faceDescriptor = ? WHERE id = ?`).run(
      JSON.stringify(descriptor),
      id,
    );
    event.reply("save-face-descriptor-response", { success: true, id });
  } catch (err) {
    event.reply("save-face-descriptor-response", { success: false, error: err.message });
  }
});

// CREATE MEMBER (Includes Photo injection)
ipcMain.on("add-member", (event, memberData) => {
  const {
    name,
    phone,
    age,
    sex,
    plan,
    paymentMode,
    amountPaid,
    amountPending,
    joinDate,
    joinTime,
    expiryDate,
    assignedTrainerId,
    photo,
    faceDescriptor,
  } = memberData;

  try {
    // Prevent duplicate mobile numbers before database insert. The whole
    // gym.db file is encrypted now, so plain equality lookups work fine.
    const existing = db.prepare(`SELECT id FROM members WHERE phone = ?`).get(phone);
    if (existing) {
      return event.reply("add-member-response", { success: false, error: "A member with this mobile number already exists." });
    }

    // faceDescriptor arrives pre-computed by the renderer at photo-save time
    // (computeDescriptorFromDataUrl in MembersPage) — a 128-length number[] or
    // null when no face was detectable in the registered photo. Stored as
    // JSON text, same shape as the "save-face-descriptor" backfill path.
    const descriptorJson =
      Array.isArray(faceDescriptor) && faceDescriptor.length === 128
        ? JSON.stringify(faceDescriptor)
        : null;

    const query = `INSERT INTO members (name, phone, age, sex, plan, paymentMode, amountPaid, amountPending, joinDate, joinTime, expiryDate, assignedTrainerId, photo, faceDescriptor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const info = db.prepare(query).run(
      name,
      phone,
      age,
      sex,
      plan,
      paymentMode,
      amountPaid,
      amountPending,
      joinDate,
      joinTime || null,
      expiryDate,
      assignedTrainerId || "None",
      photo || null,
      descriptorJson,
    );

    event.reply("add-member-response", { success: true, id: info.lastInsertRowid });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("add-member-response", { success: false, error: err.message });
  }
});

// UPDATE MEMBER
ipcMain.on("update-member", (event, payload) => {
  const {
    id,
    name,
    phone,
    age,
    sex,
    plan,
    paymentMode,
    amountPaid,
    amountPending,
    status,
    assignedTrainerId,
    joinDate,
    joinTime,
    expiryDate,
    photo,
    photoChanged,
    faceDescriptor,
  } = payload;

  try {
    // Prevent duplicate phone on edit (exclude current member).
    const existing = db
      .prepare(`SELECT id FROM members WHERE phone = ? AND id != ?`)
      .get(phone, id);
    if (existing) {
      return event.reply("update-member-response", { success: false, error: "Another member with this mobile number already exists." });
    }

    // Only touch photo/faceDescriptor columns when the caller explicitly
    // changed the photo (photoChanged: true) — most update-member calls (edit
    // details, freeze/unfreeze) don't include a photo at all and must leave
    // the existing photo/descriptor untouched.
    //
    // When the photo DID change: store the new photo, and either the
    // pre-computed descriptor (faceDescriptor, computed by the renderer at
    // save time — a 128-length number[] or null when no face was detected)
    // or NULL if none was supplied, so a stale descriptor from the OLD photo
    // never lingers against the new one (Hardening 6: descriptor invalidation
    // on photo change).
    const touchesPhoto = photoChanged === true;
    const descriptorJson =
      touchesPhoto && Array.isArray(faceDescriptor) && faceDescriptor.length === 128
        ? JSON.stringify(faceDescriptor)
        : null;

    const query = touchesPhoto
      ? `UPDATE members SET name=?, phone=?, age=?, sex=?, plan=?, paymentMode=?, amountPaid=?, amountPending=?, status=?, assignedTrainerId=?, joinDate=COALESCE(?, joinDate), joinTime=COALESCE(?, joinTime), expiryDate=COALESCE(?, expiryDate), photo=?, faceDescriptor=? WHERE id=?`
      : `UPDATE members SET name=?, phone=?, age=?, sex=?, plan=?, paymentMode=?, amountPaid=?, amountPending=?, status=?, assignedTrainerId=?, joinDate=COALESCE(?, joinDate), joinTime=COALESCE(?, joinTime), expiryDate=COALESCE(?, expiryDate) WHERE id=?`;

    const params = [
      name,
      phone,
      age,
      sex,
      plan,
      paymentMode,
      Number(amountPaid),
      Number(amountPending),
      status,
      assignedTrainerId || "None",
      joinDate || null,
      joinTime || null,
      expiryDate || null,
    ];
    if (touchesPhoto) params.push(photo || null, descriptorJson);
    params.push(id);

    db.prepare(query).run(...params);
    event.reply("update-member-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("update-member-response", { success: false, error: err.message });
  }
});

// RENEW MEMBER (Update plan, expiryDate, status, payment fields, joinDate on renewal)
ipcMain.on("renew-member", (event, payload) => {
  const { id, plan, paymentMode, amountPaid, amountPending, expiryDate, startDate, notes } = payload;

  if (!id || !plan || !expiryDate) {
    return event.reply("renew-member-response", { success: false, error: "Missing required renewal fields." });
  }

  try {
    const query = `UPDATE members SET plan=?, paymentMode=?, amountPaid=?, amountPending=?, expiryDate=?, joinDate=?, notes=?, status='Active' WHERE id=?`;
    db.prepare(query).run(
      plan,
      paymentMode,
      Number(amountPaid),
      Number(amountPending),
      expiryDate,
      startDate || expiryDate,
      notes || null,
      id,
    );
    event.reply("renew-member-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("renew-member-response", { success: false, error: err.message });
  }
});

// DELETE MEMBER
ipcMain.on("delete-member", (event, memberId) => {
  try {
    db.prepare(`DELETE FROM members WHERE id = ?`).run(memberId);
    event.reply("delete-member-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("delete-member-response", { success: false, error: err.message });
  }
});

// ADD TRAINER
ipcMain.on("add-trainer", (event, trainerData) => {
  const { name, specialization, phone } = trainerData;

  const allowedSpecializations = ["Bodybuilding", "Powerlifting", "Weightlifting", "General Fitness & Fat Loss"];
  if (!allowedSpecializations.includes(specialization)) {
    return event.reply("add-trainer-response", { success: false, error: "Invalid specialization selected." });
  }

  try {
    // Prevent duplicate trainer phone numbers
    const existing = db.prepare(`SELECT id FROM trainers WHERE phone = ?`).get(phone);
    if (existing) {
      return event.reply("add-trainer-response", { success: false, error: "A trainer with this mobile number already exists." });
    }

    db.prepare(
      `INSERT INTO trainers (name, specialization, phone, assignedClients) VALUES (?, ?, ?, 0)`,
    ).run(name, specialization, phone);
    event.reply("add-trainer-response", { success: true });
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("add-trainer-response", { success: false, error: err.message });
  }
});

// DELETE TRAINER (Auto-shifts clients to General Training)
ipcMain.on("delete-trainer", (event, trainerId) => {
  try {
    db.prepare(`DELETE FROM trainers WHERE id = ?`).run(trainerId);
    db.prepare(`UPDATE members SET assignedTrainerId = 'None' WHERE assignedTrainerId = ?`).run(
      String(trainerId),
    );
    event.reply("delete-trainer-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("delete-trainer-response", { success: false, error: err.message });
  }
});

// ATTENDANCE
ipcMain.on("mark-attendance", (event, payload) => {
  const { memberId, memberName, phone } = payload;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  try {
    const existing = db
      .prepare(`SELECT id FROM attendance WHERE memberId = ? AND date = ?`)
      .get(memberId, today);
    if (existing) {
      return event.reply("mark-attendance-response", { success: false, duplicate: true });
    }

    const checkInTime = new Date().toISOString();
    db.prepare(
      `INSERT INTO attendance (memberId, memberName, phone, checkInTime, date) VALUES (?, ?, ?, ?, ?)`,
    ).run(memberId, memberName, phone, checkInTime, today);
    event.reply("mark-attendance-response", { success: true });
  } catch (err) {
    event.reply("mark-attendance-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-today-attendance", (event) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  try {
    const rows = db.prepare(`SELECT * FROM attendance WHERE date = ? ORDER BY id DESC`).all(today);
    event.reply("get-today-attendance-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-today-attendance-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-attendance-history", (event, date) => {
  try {
    const rows = db.prepare(`SELECT * FROM attendance WHERE date = ? ORDER BY id DESC`).all(date);
    event.reply("get-attendance-history-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-attendance-history-response", { success: false, error: err.message });
  }
});

// GYM SETTINGS
ipcMain.on("save-settings", (event, settingsData) => {
  try {
    const stmt = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`);
    for (const key of Object.keys(settingsData)) {
      stmt.run(key, JSON.stringify(settingsData[key]));
    }
    event.reply("save-settings-response", { success: true });
  } catch (err) {
    event.reply("save-settings-response", { success: false, error: err.message });
  }
});

// Reusable settings fetch, used by both the get-settings IPC handler and
// internal code (e.g. the WhatsApp "ready" handler after persisting
// whatsappLinkedNumber) that needs to push a fresh settings snapshot to the
// renderer without the renderer having to ask again.
function broadcastSettings(targetEvent = null) {
  let rows;
  try {
    rows = db.prepare(`SELECT * FROM settings`).all();
  } catch (err) {
    const payload = { success: false, error: err.message };
    if (targetEvent) return targetEvent.reply("get-settings-response", payload);
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("get-settings-response", payload);
    return;
  }
  const config = {};
  rows.forEach((row) => {
    // A malformed/corrupt value must not crash the whole settings load.
    try {
      config[row.key] = JSON.parse(row.value);
    } catch {
      config[row.key] = row.value;
    }
  });
  const payload = { success: true, data: config };
  if (targetEvent) targetEvent.reply("get-settings-response", payload);
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("get-settings-response", payload);
}

ipcMain.on("get-settings", (event) => broadcastSettings(event));

// AUTHENTICATION & SESSIONS
ipcMain.on("auth-login-success", (event, userData) => {
  try {
    db.prepare(
      `INSERT OR REPLACE INTO auth_session (id, user_email, gym_registered, subscription_status) VALUES ('session_token', ?, 1, 'ANNUAL_PLAN')`,
    ).run(userData.email);
    event.reply("auth-check-response", { success: true });
  } catch (err) {
    event.reply("auth-check-response", { success: false, error: err.message });
  }
});

ipcMain.on("activate-subscription", (event, planTier) => {
  try {
    db.prepare(`UPDATE auth_session SET subscription_status = ? WHERE id = 'session_token'`).run(
      planTier,
    );
    event.reply("activate-subscription-response", { success: true });
  } catch (err) {
    event.reply("activate-subscription-response", { success: false, error: err.message });
  }
});

// WHATSAPP MESSAGING DISPATCH
ipcMain.on("send-whatsapp-bill", (event, payload) => {
  const {
    phone,
    name,
    plan,
    amountPaid,
    amountPending,
    expiryDate,
    gymName,
    gymPhone,
    type,
  } = payload;
  const chatId = `${phone.startsWith("91") ? phone : `91${phone}`}@c.us`;

  const displayGymName = (gymName || "Your Gym").toUpperCase();
  const today = new Date();
  const issuedOn = `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
  const contactLine = gymPhone ? `📞 Contact: ${gymPhone}\n` : "";

  let messageText =
    type === "reminder"
      ? `🏋️ *${displayGymName}*\n*PAYMENT REMINDER*\n———————————————\n\nDear *${name}*,\n\nThis is a reminder that your membership has a pending balance.\n\n🧾 *Bill Summary*\n• Plan: ${plan}\n• Amount Due: ₹${amountPending}\n• Membership Expiry: ${expiryDate}\n\nKindly clear the outstanding amount at the front desk at your earliest convenience.\n\n${contactLine}———————————————\n_This is an automated message from ${displayGymName}. Thank you for being a valued member._`
      : `🏋️ *${displayGymName}*\n*MEMBERSHIP INVOICE*\n———————————————\n\nDear *${name}*,\n\nWelcome aboard! Your registration is confirmed. Here are your billing details:\n\n🧾 *Bill Summary*\n• Plan: ${plan}\n• Amount Paid: ₹${amountPaid}${Number(amountPending) > 0 ? `\n• Amount Pending: ₹${amountPending}` : ""}\n• Valid Till: ${expiryDate}\n• Issued On: ${issuedOn}\n\n${contactLine}———————————————\n_Thank you for choosing ${displayGymName}. We look forward to helping you reach your fitness goals!_`;

  if (whatsappClient && whatsappStatus === "CONNECTED") {
    whatsappClient
      .sendMessage(chatId, messageText)
      .catch((e) => console.error(e));
  }
});

// ========================================================
// AUTOMATIC MEMBERSHIP EXPIRY REMINDERS
// ========================================================
// Lifecycle:
//   "upcoming"  — sent once, when the membership expires in exactly 2 days
//   "due_today" — sent once, on the expiry date itself
//   "overdue"   — sent once the membership has lapsed, then RE-SENT every
//                 OVERDUE_REPEAT_DAYS days for as long as the member stays
//                 expired (unlike upcoming/due_today, which are one-off
//                 date milestones, "overdue" is an ongoing unpaid state —
//                 a single nudge right at expiry is too easy to miss).
// All three are tracked in reminder_log, keyed by (memberId, reminderType,
// expiryDate) — "upcoming"/"due_today" get exactly one row per cycle;
// "overdue" gets one row per repeat interval (sentAt distinguishes them,
// see hasOverdueReminderDueToday). A renewal changes expiryDate, which
// naturally re-arms the whole sequence for the member's new cycle.

const OVERDUE_REPEAT_DAYS = 3;

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Whole-day difference between two YYYY-MM-DD strings (b - a), independent
// of time-of-day/timezone drift, since both sides are parsed as UTC midnight.
function daysBetweenDateStrings(fromStr, toStr) {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const from = new Date(`${fromStr}T00:00:00Z`);
  const to = new Date(`${toStr}T00:00:00Z`);
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

function buildExpiryReminderMessage(stage, member, gymName, gymPhone) {
  const displayGymName = gymName || "Your Gym";
  const contactLine = gymPhone ? `\n*Contact us:* ${gymPhone}` : "";
  const firstName = (member.name || "").split(" ")[0] || member.name;

  if (stage === "upcoming") {
    return `*Membership Expiring Soon*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* is due to expire in 2 days, on *${member.expiryDate}*.\n\nRenew now to avoid any break in your fitness routine.${contactLine}\n\nRegards,\n${displayGymName}`;
  }
  if (stage === "due_today") {
    return `*Membership Expiring Today*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* expires today (*${member.expiryDate}*).\n\nRenew now to avoid any break in your fitness routine.${contactLine}\n\nRegards,\n${displayGymName}`;
  }
  // overdue
  return `*Membership Expired*\n\nHi ${firstName},\n\nYour membership plan *${member.plan}* expired on *${member.expiryDate}*. Your access is currently on hold.\n\nPlease renew and clear any pending dues at the earliest to resume your fitness routine without interruption.${contactLine}\n\nRegards,\n${displayGymName}`;
}

function hasReminderBeenSent(memberId, stage, expiryDate) {
  const row = db
    .prepare(
      `SELECT 1 FROM reminder_log WHERE memberId = ? AND reminderType = ? AND expiryDate = ?`,
    )
    .get(memberId, stage, expiryDate);
  return !!row;
}

// "overdue" is the one stage that must fire again periodically rather than
// just once — this checks the most recent overdue send for this expiry
// cycle and reports whether OVERDUE_REPEAT_DAYS have passed since then (or
// whether none has ever been sent yet for this cycle).
function isOverdueReminderDueToday(memberId, expiryDate) {
  const row = db
    .prepare(
      `SELECT sentAt FROM reminder_log WHERE memberId = ? AND reminderType = 'overdue' AND expiryDate = ? ORDER BY sentAt DESC LIMIT 1`,
    )
    .get(memberId, expiryDate);
  if (!row) return true;
  const lastSent = getLocalDateStr(new Date(row.sentAt));
  const today = getTodayDateStr();
  return daysBetweenDateStrings(lastSent, today) >= OVERDUE_REPEAT_DAYS;
}

function getLocalDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function markReminderSent(memberId, stage, expiryDate) {
  if (stage === "overdue") {
    // Deliberately NOT "INSERT OR IGNORE" here — unlike upcoming/due_today
    // (one row ever per cycle), overdue needs a fresh row each repeat cycle
    // so isOverdueReminderDueToday can see the latest sentAt. The UNIQUE
    // constraint is (memberId, reminderType, expiryDate), so update the
    // existing row's timestamp instead of trying to insert a duplicate.
    db.prepare(
      `INSERT INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, 'overdue', ?, ?)
       ON CONFLICT(memberId, reminderType, expiryDate) DO UPDATE SET sentAt = excluded.sentAt`,
    ).run(memberId, expiryDate, new Date().toISOString());
  } else {
    db.prepare(
      `INSERT OR IGNORE INTO reminder_log (memberId, reminderType, expiryDate, sentAt) VALUES (?, ?, ?, ?)`,
    ).run(memberId, stage, expiryDate, new Date().toISOString());
  }
}

function checkExpiryReminders() {
  if (!db || !whatsappClient || whatsappStatus !== "CONNECTED") return;

  let settingsRows, members;
  try {
    settingsRows = db.prepare(`SELECT * FROM settings`).all();
    members = db
      .prepare(
        `SELECT id, name, phone, plan, expiryDate FROM members WHERE status = 'Active' AND expiryDate IS NOT NULL AND expiryDate != ''`,
      )
      .all();
  } catch (err) {
    console.error("[ExpiryReminders] Could not read members/settings:", err?.message || err);
    return;
  }

  const settings = {};
  settingsRows.forEach((row) => {
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      settings[row.key] = row.value;
    }
  });
  const gymName = settings.gymName || "Your Gym";
  const gymPhone = settings.gymPhone || "";

  const today = getTodayDateStr();

  members.forEach((member) => {
    let stage = null;
    const diff = daysBetweenDateStrings(today, member.expiryDate); // expiry - today
    if (diff === 2) stage = "upcoming";
    else if (diff === 0) stage = "due_today";
    else if (diff < 0) stage = "overdue";

    if (!stage) return;

    if (stage === "overdue") {
      if (!isOverdueReminderDueToday(member.id, member.expiryDate)) return;
    } else if (hasReminderBeenSent(member.id, stage, member.expiryDate)) {
      return;
    }

    const chatId = `${member.phone.startsWith("91") ? member.phone : `91${member.phone}`}@c.us`;
    const messageText = buildExpiryReminderMessage(stage, member, gymName, gymPhone);

    whatsappClient
      .sendMessage(chatId, messageText)
      .then(() => markReminderSent(member.id, stage, member.expiryDate))
      .catch((e) =>
        console.error(`[ExpiryReminders] Failed to send "${stage}" to ${member.name}:`, e),
      );
  });
}

// Checked once shortly after WhatsApp connects (see the "ready" handler)
// and then periodically for as long as the app stays open — there is no
// background/OS-level scheduler, so a member whose stage falls due while
// the app is fully closed will simply receive that reminder the next time
// the app is opened and WhatsApp reconnects (still at most once per stage
// per day, thanks to reminder_log / isOverdueReminderDueToday).
const EXPIRY_REMINDER_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
let expiryReminderTimer = null;
function startExpiryReminderScheduler() {
  if (expiryReminderTimer) return;
  checkExpiryReminders();
  expiryReminderTimer = setInterval(checkExpiryReminders, EXPIRY_REMINDER_INTERVAL_MS);
}

// ========================================================
// REPORTS MODULE IPC HANDLERS (Sprint 5A)
// ========================================================

// REPORT SUMMARY CARDS (Sprint 5B)
ipcMain.on("get-report-summary", (event) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const future7 = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const future7Date = `${future7.getFullYear()}-${String(future7.getMonth() + 1).padStart(2, "0")}-${String(future7.getDate()).padStart(2, "0")}`;

  try {
    const revenueRow = db
      .prepare(
        `SELECT COALESCE(SUM(CAST(amountPaid AS REAL)), 0) as totalRevenue, COALESCE(SUM(CAST(amountPending AS REAL)), 0) as totalPending FROM members`,
      )
      .get();
    const activeRow = db
      .prepare(`SELECT COUNT(*) as count FROM members WHERE status = 'Active'`)
      .get();
    const expiringRow = db
      .prepare(
        `SELECT COUNT(*) as count FROM members WHERE status = 'Active' AND expiryDate >= ? AND expiryDate <= ?`,
      )
      .get(today, future7Date);
    const attendanceRow = db
      .prepare(`SELECT COUNT(*) as count FROM attendance WHERE date = ?`)
      .get(today);

    event.reply("get-report-summary-response", {
      success: true,
      data: {
        totalRevenue: Math.round(revenueRow.totalRevenue),
        totalPending: Math.round(revenueRow.totalPending),
        activeMembers: activeRow.count,
        expiringMembers: expiringRow.count,
        todayAttendance: attendanceRow.count,
      },
    });
  } catch (err) {
    event.reply("get-report-summary-response", { success: false, error: err.message });
  }
});

// PDF EXPORT (Sprint 5B) — Uses Electron's built-in printToPDF via hidden BrowserWindow
ipcMain.on("export-report-pdf", async (event, payload) => {
  const { title, headers, rows, subtitle, summaryCards, defaultFilename } = payload;
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Export Report as PDF",
      defaultPath: defaultFilename || "report.pdf",
      filters: [{ name: "PDF Files", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) {
      return event.reply("export-report-pdf-response", { success: false, canceled: true });
    }

    // Build HTML content for PDF
    const summaryHtml = summaryCards && summaryCards.length > 0
      ? `<div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap;">${summaryCards.map(c => `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:8px 14px;flex:1;min-width:120px;"><span style="display:block;font-size:9px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">${c.label}</span><span style="display:block;font-size:14px;font-weight:900;color:#0f172a;margin-top:2px;">${c.value}</span></div>`).join("")}</div>`
      : "";

    const tableHtml = rows.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin-top:8px;">
          <thead><tr>${headers.map(h => `<th style="background:#f1f5f9;border:1px solid #e2e8f0;padding:6px 10px;text-align:left;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#475569;">${h}</th>`).join("")}</tr></thead>
          <tbody>${rows.map((row, i) => `<tr style="background:${i % 2 === 0 ? "#fff" : "#f8fafc"}">${row.map(cell => `<td style="border:1px solid #e2e8f0;padding:5px 10px;font-size:10px;color:#334155;">${cell ?? "—"}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>`
      : `<p style="text-align:center;color:#94a3b8;padding:32px;font-size:12px;">No data available.</p>`;

    const htmlContent = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:'Segoe UI',Arial,sans-serif;padding:24px;color:#1e293b;font-size:11px;}</style></head><body>
      <div style="text-align:center;margin-bottom:16px;border-bottom:2px solid #e2e8f0;padding-bottom:12px;">
        <h1 style="font-size:18px;font-weight:900;color:#0f172a;">${title}</h1>
        ${subtitle ? `<p style="font-size:10px;color:#64748b;margin-top:4px;">${subtitle}</p>` : ""}
        <p style="font-size:10px;color:#64748b;margin-top:4px;">Generated: ${new Date().toLocaleString()}</p>
      </div>
      ${summaryHtml}${tableHtml}
      <div style="margin-top:16px;text-align:center;font-size:9px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px;">SENOVA Gym Management System</div>
    </body></html>`;

    // Create hidden window for PDF generation
    const pdfWindow = new BrowserWindow({
      width: 800,
      height: 600,
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true },
    });

    pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);

    pdfWindow.webContents.on("did-finish-load", async () => {
      try {
        const pdfBuffer = await pdfWindow.webContents.printToPDF({
          marginsType: 0,
          printBackground: true,
          landscape: false,
          pageSize: "A4",
        });
        fs.writeFileSync(result.filePath, pdfBuffer);
        event.reply("export-report-pdf-response", { success: true, filePath: result.filePath });
      } catch (pdfErr) {
        event.reply("export-report-pdf-response", { success: false, error: pdfErr.message });
      } finally {
        pdfWindow.close();
      }
    });
  } catch (err) {
    event.reply("export-report-pdf-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-pending-payments", (event, filters) => {
  const params = [];
  let whereClause = `WHERE CAST(amountPending AS REAL) > 0`;

  if (filters && filters.plan) { whereClause += ` AND plan = ?`; params.push(filters.plan); }
  if (filters && filters.trainer) { whereClause += ` AND assignedTrainerId = ?`; params.push(filters.trainer); }
  if (filters && filters.status) { whereClause += ` AND status = ?`; params.push(filters.status); }

  try {
    const rows = db
      .prepare(
        `SELECT id, name, phone, plan, amountPaid, amountPending, expiryDate, status, assignedTrainerId FROM members ${whereClause} ORDER BY CAST(amountPending AS REAL) DESC`,
      )
      .all(...params);
    event.reply("get-report-pending-payments-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-pending-payments-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-expiring-members", (event, payload) => {
  // Backward compatible: payload can be a number (days) or an object {days, plan, trainer}
  let days = 7, plan = null, trainer = null;
  if (typeof payload === "number") {
    days = payload;
  } else if (payload && typeof payload === "object") {
    days = payload.days || 7;
    plan = payload.plan || null;
    trainer = payload.trainer || null;
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const future = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  const futureDate = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, "0")}-${String(future.getDate()).padStart(2, "0")}`;

  const params = [today, futureDate];
  let whereClause = `WHERE status = 'Active' AND expiryDate >= ? AND expiryDate <= ?`;

  if (plan) { whereClause += ` AND plan = ?`; params.push(plan); }
  if (trainer) { whereClause += ` AND assignedTrainerId = ?`; params.push(trainer); }

  try {
    const rows = db
      .prepare(
        `SELECT id, name, phone, plan, expiryDate, status, assignedTrainerId FROM members ${whereClause} ORDER BY expiryDate ASC`,
      )
      .all(...params);
    event.reply("get-report-expiring-members-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-expiring-members-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-attendance-range", (event, payload) => {
  const { startDate, endDate } = payload;
  try {
    const rows = db
      .prepare(`SELECT * FROM attendance WHERE date >= ? AND date <= ? ORDER BY date DESC, id DESC`)
      .all(startDate, endDate);
    event.reply("get-report-attendance-range-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-attendance-range-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-revenue-summary", (event, filters) => {
  const params = [];
  let whereClause = "";

  if (filters && filters.plan) { whereClause += (whereClause ? " AND" : " WHERE") + ` plan = ?`; params.push(filters.plan); }
  if (filters && filters.year) { whereClause += (whereClause ? " AND" : " WHERE") + ` substr(joinDate, 1, 4) = ?`; params.push(filters.year); }
  if (filters && filters.month) { whereClause += (whereClause ? " AND" : " WHERE") + ` substr(joinDate, 6, 2) = ?`; params.push(filters.month); }

  try {
    const rows = db
      .prepare(
        `SELECT plan, COUNT(*) as memberCount, SUM(CAST(amountPaid AS REAL)) as totalPaid, SUM(CAST(amountPending AS REAL)) as totalPending FROM members${whereClause} GROUP BY plan ORDER BY totalPaid DESC`,
      )
      .all(...params);
    event.reply("get-report-revenue-summary-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-revenue-summary-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-member-growth", (event, filters) => {
  const params = [];
  let whereClause = `WHERE joinDate IS NOT NULL AND joinDate != ''`;

  if (filters && filters.year) { whereClause += ` AND substr(joinDate, 1, 4) = ?`; params.push(filters.year); }
  if (filters && filters.month) { whereClause += ` AND substr(joinDate, 6, 2) = ?`; params.push(filters.month); }
  if (filters && filters.plan) { whereClause += ` AND plan = ?`; params.push(filters.plan); }

  try {
    const rows = db
      .prepare(
        `SELECT substr(joinDate, 1, 7) as month, COUNT(*) as count FROM members ${whereClause} GROUP BY month ORDER BY month ASC`,
      )
      .all(...params);
    event.reply("get-report-member-growth-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-member-growth-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-trainer-load", (event) => {
  try {
    const trainers = db.prepare(`SELECT * FROM trainers ORDER BY id DESC`).all();
    const counts = db
      .prepare(
        `SELECT assignedTrainerId, COUNT(*) as clientCount FROM members WHERE status = 'Active' AND assignedTrainerId != 'None' GROUP BY assignedTrainerId`,
      )
      .all();
    const countMap = {};
    (counts || []).forEach((c) => { countMap[String(c.assignedTrainerId)] = c.clientCount; });
    const result = trainers.map((t) => ({
      id: t.id,
      name: t.name,
      specialization: t.specialization,
      phone: t.phone,
      activeClients: countMap[String(t.id)] || 0,
    }));
    event.reply("get-report-trainer-load-response", { success: true, data: result });
  } catch (err) {
    event.reply("get-report-trainer-load-response", { success: false, error: err.message });
  }
});

ipcMain.on("export-report-csv", async (event, payload) => {
  const { headers, rows, defaultFilename } = payload;
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Export Report as CSV",
      defaultPath: defaultFilename || "report.csv",
      filters: [{ name: "CSV Files", extensions: ["csv"] }],
    });
    if (result.canceled || !result.filePath) {
      return event.reply("export-report-csv-response", { success: false, canceled: true });
    }
    const escapeCsv = (val) => {
      const str = String(val == null ? "" : val);
      if (str.includes(",") || str.includes('"') || str.includes("\n")) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };
    const csvLines = [headers.map(escapeCsv).join(",")];
    rows.forEach((row) => { csvLines.push(row.map(escapeCsv).join(",")); });
    fs.writeFileSync(result.filePath, "\uFEFF" + csvLines.join("\n"), "utf8");
    event.reply("export-report-csv-response", { success: true, filePath: result.filePath });
  } catch (err) {
    event.reply("export-report-csv-response", { success: false, error: err.message });
  }
});

app.on("window-all-closed", () => {
  void cameraServer.stopAllSessions();
  if (whatsappClient) {
    whatsappClient.destroy().catch(() => {});
    whatsappClient = null;
  }
  if (process.platform !== "darwin") app.quit();
});
