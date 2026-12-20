const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const {
  APP_DATA_DIR_NAME,
  resolveUserDataDir,
  findLegacyDataDirsToWarn,
  legacyWarningSettingKey,
  LEGACY_WARNING_KEY_PREFIX,
} = require("./backend/appPaths.js");

// A0-T7: pin the app data identity. NEVER CHANGE THESE LINES: gym.db, enc.key
// (safeStorage), logs and the WhatsApp session all live inside userData, so a
// new name or path orphans customer data and the database key. This must run
// before the single-instance lock, logger, crypto and database use userData.
app.setName(APP_DATA_DIR_NAME);
const pinnedUserDataDir = resolveUserDataDir(app.getPath("appData"));
fs.mkdirSync(pinnedUserDataDir, { recursive: true });
app.setPath("userData", pinnedUserDataDir);

const devRendererPort = Number(process.env.SENOVA_DEV_PORT ?? 5173);
if (!app.isPackaged && (!Number.isInteger(devRendererPort) || devRendererPort < 1 || devRendererPort > 65535)) {
  throw new Error("Invalid SENOVA development renderer port.");
}
const devRendererUrl = `http://127.0.0.1:${devRendererPort}`;

const { Client, LocalAuth } = require("whatsapp-web.js");
const { createTrainerMembership } = require("./backend/trainerMemberships.js");
const { validateGymLogo } = require("./backend/gymLogo.js");
const cameraServer = require("./src/services/cameraServer");
const { openEncryptedDatabase } = require("./db.js");
const ledger = require("./backend/ledger.js");
const { readMemberActivity } = require("./backend/memberActivity.js");
const { hasTable } = require("./backend/schema.js");
const { runMigrations, pendingMigrations } = require("./backend/migrations/index.js");
const license = require("./backend/license.js");
const { LICENSE_PUBLIC_KEY_PEM } = require("./backend/licensePublicKey.js");
const { snapshotBeforeMigration } = require("./backend/snapshot.js");
const { createWriteGuard, LOCKED_MESSAGE } = require("./backend/guard.js");
const { createRoleSession } = require("./backend/roleSession.js");
const { createLogger } = require("./backend/logger.js");
const { createRateLimiter } = require("./backend/rateLimit.js");
const { loadConfig, describeConfig } = require("./backend/config.js");
const { createLicenseRuntime } = require("./backend/cloud/licenseRuntime.js");
const { createPayuCheckout, sandboxLicenseKey } = require("./backend/cloud/payuCheckout.js");
const { createHttpCloudClient } = require("./backend/cloud/client.js");
const { createMockCloud } = require("./backend/cloud/mockCloud.js");
const { googleSignIn } = require("./backend/cloud/googleOAuth.js");
const { validateResetCode, consumeResetCode } = require("./backend/cloud/pinRecovery.js");
const { getMachineHash } = require("./backend/cloud/machine.js");
const { createCrashReporter, describeCrash, readTelemetryId, setTelemetryConsent } = require("./backend/cloud/telemetry.js");
const { createUpdateController, updateFeed } = require("./backend/cloud/updater.js");
const { createCloudBackupService } = require("./backend/cloud/backup.js");
const { createSessionStore } = require("./backend/cloud/sessionStore.js");
const { localDateStr, addDays, memberStatus } = require("./shared/dates.js");
const { recoverySheetHtml } = require("./backend/recoverySheet.js");
const { readAttendancePage, readAttendanceExport } = require("./backend/attendanceReport.js");
const { validateMemberInput, validateRenewalInput, validateTrainerInput } = require("./backend/validation.js");
const phoneRules = require("./backend/phoneRules.js");
const membersQuery = require("./backend/membersQuery.js");
const memberRecords = require("./backend/members.js");
const { readMemberExport, memberExportHtml } = require("./backend/memberExport.js");
const { eraseMember } = require("./backend/memberPrivacy.js");
const { readSpreadsheet, previewImport, commitImport } = require("./backend/memberImport.js");
const { readReceipt, receiptHtml } = require("./backend/receipts.js");
const { duesAge, readDailyClosing } = require("./backend/duesReport.js");
const { readChurnRadar } = require("./backend/churnRadar.js");
const { readEnquiries, saveEnquiry, convertEnquiry } = require("./backend/enquiries.js");
const { recordMeasurement, readMemberProgress, progressCardHtml } = require("./backend/memberProgress.js");
const { recordAttendance, isWindowMainFrame } = require("./backend/attendance.js");
const { writeDocumentExport } = require("./backend/documentExport.js");
const { normalizePlans } = require("./shared/plans.js");
const backup = require("./backend/backup.js");
const { readBackupHealth, recordBackupHealth } = require("./backend/backupHealth.js");
const { quiesceRestoreWriters, finalizeRestoreCandidate, createImportUndo, assertImportUndo, stageImportUndo } = require("./backend/restore.js");
const { findBrowserExecutable, puppeteerChromePath } = require("./backend/chromePath.js");
const { createKeyCustody, inspectSafeStorage } = require("./crypto.js");
const { escapeHtml } = require("./shared/html.js");
const { normalizeUpiVpa } = require("./shared/upi.js");
const { createOutboundQueue } = require("./shared/outboundQueue.js");
const { resolveDailyCap } = require("./shared/reminders.js");
const messageLog = require("./backend/messageLog.js");
const { enqueueDueReminders } = require("./backend/reminderScheduler.js");
const { enqueueOwnerSummary } = require("./backend/ownerSummary.js");
const { readOwnerSummaryConfig, saveOwnerSummaryConfig } = require("./backend/ownerSummaryConfig.js");
const { isQuietHours } = require("./shared/quietHours.js");
const { createWhatsAppWeb, selectMessagingProvider, PROVIDER_IDS, unavailableMessage } = require("./backend/providers/messaging/index.js");
const { MESSAGE_LANGUAGES } = require("./shared/messageTemplates.js");
const { isMessageTypeEnabled, validateMessagePreferences } = require("./shared/messagePolicy.js");

let whatsappClient,
  mainWindow,
  latestQrToken = null,
  whatsappStatus = "INITIALIZING";

// D-22: replaced with the rotating file logger inside app.whenReady(). Until
// then (and if the logs folder cannot be created) logs still reach the console.
let logger = console;
let crashReporter;

// The monitor leaves normal Node/Electron failure handling in place.
function reportAppFailure(kind, error) {
  const { message, stack } = describeCrash(kind, error);
  logger.error("[Application]", message, stack);
  void crashReporter?.report(kind, error);
}

process.on("uncaughtExceptionMonitor", (error) => reportAppFailure("process-exception", error));
process.on("unhandledRejection", (error) => reportAppFailure("process-rejection", error));

// SINGLE INSTANCE — two copies would fight over gym.db and the WhatsApp session.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

// DATABASE INITIALIZATION — gym.db uses whole-file SQLCipher. Effective
// protection depends on the OS credential store (D-32). The opener migrates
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
let databaseKey;
let duplicatePhones = [];
let restoringDatabase = false;
let erasingMember = false;
let memberImportSession = null;
let latestImportUndo = null;
let licenseRuntime;
let payuCheckout;
let cloudBackupService;
let cloudBackupJob = false;
let roleRevision = 0;
const dietProcessSession = require("node:crypto").randomUUID();
let cloudSignInPending = false;
let appUpdater;
let lastOperatorActivity = 0;
let updateSettingsOpen = false;
const roleSession = createRoleSession({
  getDb: () => db,
  onChange(role) {
    roleRevision += 1;
    updateSettingsOpen = false;
    memberImportSession = null;
    if (!role) void cameraServer.stopAllSessions().catch(() => {});
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("role-change", role);
  },
});

function denyLockedRead(event, responseChannel) {
  if (roleSession.getRole()) return false;
  event.reply(responseChannel, { success: false, error: LOCKED_MESSAGE });
  return true;
}

async function initializeDatabase() {
  const opened = openEncryptedDatabase(path.join(app.getPath("userData"), "gym.db"), {
    backupDir: path.join(app.getPath("userData"), "backups"),
    keyCustody: createKeyCustody({ app, safeStorage, warn: (message) => logger.warn("[db]", message) }),
  });
  ({ db, key: databaseKey } = opened);
  logger.info("Connected to the local SQLite database.");

  // Rule: an existing database is snapshotted BEFORE any schema change or data
  // migration. The snapshot uses VACUUM INTO, not db.backup(): see
  // backend/snapshot.js. If the snapshot fails, the error propagates to the
  // startup dialog below and nothing is migrated — an existing database is
  // never migrated without a verified snapshot.
  const legacyMigrationPending = () =>
    ledger.needsLedgerMigration(db) || phoneRules.phoneIndexesPending(db);
  const schemaPending = pendingMigrations(db).length > 0;
  if (hasTable(db, "members") && (schemaPending || legacyMigrationPending())) {
    const file = snapshotBeforeMigration(db, path.join(app.getPath("userData"), "backups"), "pre-migration");
    logger.info("[db] Pre-migration snapshot written:", file);
  }

  // D-02: schema changes only through backend/migrations/NNN_*.js. This also
  // stamps an existing (unversioned) database with PRAGMA user_version.
  const schemaMigration = runMigrations(db);
  if (schemaMigration.ran.length) {
    logger.info(
      `[db] Schema migrations applied: ${schemaMigration.ran.map((m) => `${m.version} ${m.name}`).join(", ")} (user_version=${schemaMigration.version}).`,
    );
  }

  db.prepare(`INSERT INTO app_state (key, value) VALUES ('keyMode', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE app_state.value IS NOT excluded.value`)
    .run(opened.mode === "os" ? "os" : "fallback");

  license.ensureTrialStart(db, localDateStr());
  const migration = ledger.migrateMembersToLedger(db, localDateStr());
  if (migration.ran) logger.info(`[db] Payment ledger migrated: ${migration.inserted} row(s).`);

  // Unique phone indexes only when no duplicates exist; otherwise report, don't fail.
  duplicatePhones = phoneRules.ensurePhoneIndexes(db);
  if (duplicatePhones.length) logger.warn(`[db] ${duplicatePhones.length} duplicate phone number(s) found; unique index not created.`);
}

function getDbBackupDir() {
  return path.join(app.getPath("userData"), "backups");
}

/** Plain-language startup failure: data is untouched, tell the owner where backups are. */
function showDatabaseStartupError(err) {
  logger.error("[db] Startup failed:", err);
  if (err?.code === "KEY_STORAGE_UNAVAILABLE") {
    dialog.showErrorBox("LiftRoster could not start", err.message);
    return;
  }
  const backupDir = getDbBackupDir();
  dialog.showErrorBox(
    "LiftRoster could not open its database",
    `Your data has not been deleted.\n\nReason: ${err?.message || err}\n\n` +
      `Automatic safety copies are in:\n${backupDir}\n\n` +
      `To restore the newest copy: close the app, copy the newest "gym-...db" file from that folder over ` +
      `"${path.join(app.getPath("userData"), "gym.db")}" (delete gym.db-wal and gym.db-shm next to it), then start the app again. ` +
      `If the error mentions the encryption key, the data folder was probably moved from another PC or Windows user; use a ` +
      `passphrase backup (Settings > Backup) from that PC instead.\n\nThe app will now close.`,
  );
  shell.openPath(backupDir).catch(() => {});
}

// 🚀 LIVE BROADCAST AGGREGATORS (Ensures frontend auto-syncs without manual reload)
function broadcastTrainersAndMembers(targetEvent = null) {
  if (!roleSession.getRole()) return;
  let trainers, members;
  try {
    trainers = db.prepare(`SELECT * FROM trainers ORDER BY id DESC`).all();
    const today = localDateStr();
    members = db
      .prepare(`SELECT id, name, phone, assignedTrainerId, status, expiryDate, joinDate, member_type FROM members`)
      .all().filter((member) => memberStatus(member, today) === "Active");
  } catch (err) {
    logger.error("[broadcastTrainersAndMembers]", err.message);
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
  if (!roleSession.getRole()) return;
  let rows;
  try {
    // No photo / faceDescriptor in list broadcasts: see backend/membersQuery.js.
    rows = membersQuery.listMembers(db);
  } catch (err) {
    logger.error("[broadcastMembersList]", err.message);
    const failure = { success: false, error: "Could not load members. Try refreshing the directory." };
    if (targetEvent) targetEvent.reply("get-members-response", failure);
    else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("get-members-response", failure);
    return;
  }
  if (targetEvent) targetEvent.reply("get-members-response", { success: true, data: rows });
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("get-members-response", { success: true, data: rows });
}

// 📱 WHATSAPP BACKGROUND ENGINE ─ Robust Startup Manager
const dns = require("dns");

const WA_MAX_RETRIES = 5;
const WA_WATCHDOG_MS = 60000;
const WA_BACKOFF_BASE = 5000; // exponential: 5s, 10s, 20s, 40s, 80s

let waWatchdog = null;

function broadcastWhatsAppStatus() {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("whatsapp-status-update", activeMessagingProvider().status());
}

/**
 * Remove all stale Chromium/LevelDB lock files that prevent clean startup.
 */
// The WhatsApp session lives in the per-user data folder (the app folder is
// read-only once packaged in an asar). LocalAuth stores it under <dataPath>/session.
function getWaDataPath() {
  return path.join(app.getPath("userData"), "wa-session");
}

function cleanStaleLocks() {
  const sessionPath = path.join(getWaDataPath(), "session");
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
          logger.info("[WhatsApp] Network connectivity confirmed.");
          return resolve(true);
        }
        attempts++;
        if (attempts >= maxAttempts) {
          logger.warn("[WhatsApp] Network check failed after 10 attempts. Proceeding anyway...");
          return resolve(false);
        }
        logger.info(`[WhatsApp] Waiting for network... (attempt ${attempts}/${maxAttempts})`);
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
  if (restoringDatabase) return;
  if (!activeMessagingProvider().capabilities().configured) {
    broadcastWhatsAppStatus();
    return;
  }
  // Clear any previous watchdog
  if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }

  // Destroy previous client if it exists
  if (whatsappClient) {
    whatsappClient.destroy().catch(() => {});
    whatsappClient = null;
  }

  // WhatsApp needs a Chromium browser: puppeteer's own Chrome if it was
  // downloaded, otherwise an installed Chrome / Edge. When none exists, say so
  // in the app instead of looping on a download that cannot succeed.
  const browserPath = findBrowserExecutable({ puppeteerPath: puppeteerChromePath() });
  if (!browserPath) {
    logger.error("[WhatsApp] No Chrome/Edge found.");
    whatsappStatus = "NO_BROWSER";
    broadcastWhatsAppStatus();
    return;
  }

  cleanStaleLocks();

  const attemptLabel = `${retryCount + 1}/${WA_MAX_RETRIES + 1}`;
  logger.info(`[WhatsApp] ── Initialization attempt ${attemptLabel} ──`);
  whatsappStatus = retryCount === 0 ? "INITIALIZING" : "RETRYING";
  broadcastWhatsAppStatus();

  whatsappClient = new Client({
    authStrategy: new LocalAuth({ dataPath: getWaDataPath() }),
    puppeteer: {
      executablePath: browserPath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    },
  });

  // ─── Full Event Registration ───────────────────────────────

  whatsappClient.on("loading_screen", (percent, message) => {
    logger.info(`[WhatsApp] Loading: ${percent}% — ${message}`);
    whatsappStatus = "LOADING";
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", `LOADING:${percent}`);
  });

  whatsappClient.on("authenticated", () => {
    logger.info("[WhatsApp] Session authenticated successfully.");
    whatsappStatus = "AUTHENTICATED";
    broadcastWhatsAppStatus();
  });

  whatsappClient.on("qr", (qr) => {
    if (activeMessagingProvider() !== whatsappWeb) return;
    logger.info("[WhatsApp] QR code received.");
    // QR means waiting for scan — cancel watchdog (user action needed)
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    latestQrToken = qr;
    whatsappStatus = "QR_READY";
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (roleSession.getRole() === "owner") mainWindow.webContents.send("whatsapp-qr", qr);
      mainWindow.webContents.send("whatsapp-status-update", "QR_READY");
    }
  });

  whatsappClient.on("ready", () => {
    if (restoringDatabase || activeMessagingProvider() !== whatsappWeb) return;
    logger.info("[WhatsApp] ✓ Connected and ready.");
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    latestQrToken = null;
    whatsappStatus = "CONNECTED";
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", "CONNECTED");

    // Kick off the automatic expiry-reminder scheduler now that we can
    // actually send messages — see checkExpiryReminders/startExpiryReminderScheduler.
    startExpiryReminderScheduler();
    outboundQueue.kick(); // resume anything left queued while disconnected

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
      logger.error("[WhatsApp] Could not persist whatsappLinkedNumber:", e?.message || e);
    }
  });

  whatsappClient.on("change_state", (state) => {
    logger.info(`[WhatsApp] State changed: ${state}`);
  });

  whatsappClient.on("disconnected", (reason) => {
    logger.info(`[WhatsApp] Disconnected: ${reason}`);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappStatus = "DISCONNECTED";
    latestQrToken = null;
    whatsappClient = null;
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send("whatsapp-status-update", "DISCONNECTED");
  });

  whatsappClient.on("auth_failure", (msg) => {
    logger.error("[WhatsApp] Authentication failure:", msg);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappStatus = "AUTH_FAILURE";
    broadcastWhatsAppStatus();
  });

  // ─── Start watchdog BEFORE calling initialize ─────────────
  waWatchdog = setTimeout(() => {
    logger.error(`[WhatsApp] ✗ Watchdog timeout (${WA_WATCHDOG_MS / 1000}s) — no READY event received.`);
    waWatchdog = null;

    // Force-kill the hung client
    if (whatsappClient) {
      whatsappClient.destroy().catch(() => {});
      whatsappClient = null;
    }

    // Retry with backoff
    if (retryCount < WA_MAX_RETRIES) {
      const delay = WA_BACKOFF_BASE * Math.pow(2, retryCount); // 5s, 10s, 20s, 40s, 80s
      logger.info(`[WhatsApp] Retrying in ${delay / 1000}s... (attempt ${retryCount + 2}/${WA_MAX_RETRIES + 1})`);
      whatsappStatus = "RETRYING";
      broadcastWhatsAppStatus();
      setTimeout(() => initWhatsApp(retryCount + 1), delay);
    } else {
      logger.error("[WhatsApp] ✗ All retry attempts exhausted. Status: FAILED.");
      whatsappStatus = "FAILED";
      broadcastWhatsAppStatus();
    }
  }, WA_WATCHDOG_MS);

  // ─── Launch initialize (catch handles immediate throw errors) ──
  const initializingClient = whatsappClient;
  initializingClient.initialize().catch((err) => {
    if (whatsappClient !== initializingClient || restoringDatabase) return;
    logger.error(`[WhatsApp] Initialize threw (attempt ${attemptLabel}):`, err?.message || err);
    if (waWatchdog) { clearTimeout(waWatchdog); waWatchdog = null; }
    whatsappClient = null;

    if (retryCount < WA_MAX_RETRIES) {
      const delay = WA_BACKOFF_BASE * Math.pow(2, retryCount);
      logger.info(`[WhatsApp] Retrying in ${delay / 1000}s...`);
      whatsappStatus = "RETRYING";
      broadcastWhatsAppStatus();
      setTimeout(() => initWhatsApp(retryCount + 1), delay);
    } else {
      logger.error("[WhatsApp] ✗ All retry attempts exhausted. Status: FAILED.");
      whatsappStatus = "FAILED";
      broadcastWhatsAppStatus();
    }
  });
}

/**
 * Explicitly relinks WhatsApp to a different account: logs out and destroys
 * the current client (so WhatsApp's servers see the session end, not just an
 * abandoned local session), deletes the persisted wa-session folder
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
  const sessionAuthPath = getWaDataPath();
  try {
    fs.rmSync(sessionAuthPath, { recursive: true, force: true });
  } catch (e) {
    logger.error("[WhatsApp] Could not remove the WhatsApp session during relink:", e?.message || e);
  }

  cleanStaleLocks();

  whatsappStatus = "INITIALIZING";
  latestQrToken = null;
  broadcastWhatsAppStatus();

  initWhatsApp(0);
}

ipcMain.handle("relink-whatsapp", async () => {
  const denied = guardWrite("whatsapp.relink");
  if (denied) return { success: false, error: denied.error };
  if (!activeMessagingProvider().capabilities().qr) return { success: false, error: unavailableMessage };
  try {
    await relinkWhatsApp();
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || "Could not relink WhatsApp." };
  }
});

// ─── Application Window & Startup Sequence ─────────────────────

function warnAboutLegacyData({ currentHadGymDb }) {
  try {
    const settings = readSettingsObject();
    const legacyDirs = findLegacyDataDirsToWarn({
      appDataDir: app.getPath("appData"),
      userDataDir: app.getPath("userData"),
      exists: fs.existsSync,
      currentHadGymDb,
      isDismissed: (dir) => settings[legacyWarningSettingKey(dir)] === true,
    });
    if (legacyDirs.length === 0) return;

    for (const dir of legacyDirs) {
      logger.warn(`[Startup] Old app data found at ${dir}; NOT imported automatically. Contact support.`);
    }

    // One non-blocking dialog for all new legacy paths. Mark each path as
    // dismissed only after the owner closes it, so a crash cannot hide it.
    dialog
      .showMessageBox({
        type: "warning",
        title: "Old gym data found",
        message: "Old gym data was found, but it was NOT imported automatically.",
        detail:
          `${legacyDirs.join("\n")}\n\n` +
          "Nothing was copied, moved or deleted. Please contact support before entering new data.",
        buttons: ["OK"],
      })
      .then(() => {
        for (const dir of legacyDirs) {
          try {
            setSetting(legacyWarningSettingKey(dir), true);
          } catch (err) {
            logger.error("[Startup] Could not remember the legacy data warning:", err?.message || err);
          }
        }
      })
      .catch((err) => {
        logger.error("[Startup] Could not show the legacy data warning:", err?.message || err);
      });
  } catch (err) {
    logger.error("[Startup] Legacy data check failed:", err?.message || err);
  }
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // A0-T7: remember this before initializeDatabase() creates a fresh gym.db;
  // otherwise the new empty database would suppress the legacy-data warning.
  const currentHadGymDb = fs.existsSync(path.join(app.getPath("userData"), "gym.db"));
  // D-22: rotating file logger in userData/logs (5 × 1 MB, phones masked).
  // If the folder cannot be created, keep using the console — logging must
  // never stop the app from opening the owner's data.
  try {
    logger = createLogger({ dir: path.join(app.getPath("userData"), "logs") });
  } catch (err) {
    console.error("[Logger] File logging unavailable:", err?.message || err);
  }
  // A0-T5: resolve config once at startup. Only the mode is logged; the API
  // base URL and Google client id never reach the log. An invalid config is
  // reported but does not block the offline app (no cloud code runs in A0).
  let config;
  try {
    config = loadConfig();
    logger.info("[config]", describeConfig(config));
  } catch (err) {
    logger.error("[config] Invalid configuration:", err.message);
  }
  // Must happen after app.whenReady() — see initializeDatabase's call site
  // comment above `let db;` for why (safeStorage reliability).
  try {
    await initializeDatabase();
  } catch (err) {
    showDatabaseStartupError(err);
    app.exit(1);
    return;
  }

  licenseRuntime = initializeLicenseRuntime(config);
  currentLicenseState();
  startLicenseRefresh();
  startAppUpdater(config);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1020,
    minHeight: 700,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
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
    mainWindow.loadURL(devRendererUrl);
  }

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    if (["crashed", "oom", "abnormal-exit", "launch-failed"].includes(details.reason)) reportAppFailure("renderer-crash");
  });
  warnAboutLegacyData({ currentHadGymDb });
  startAutoBackupScheduler();

  mainWindow.webContents.on("did-finish-load", async () => {
    logger.info("[Startup] BrowserWindow fully loaded.");
    if (!app.isPackaged && process.argv.includes("--offline-preview")) return;
    logger.info("[Startup] Checking network connectivity...");
    await waitForConnectivity();
    logger.info("[Startup] Starting WhatsApp engine...");
    initWhatsApp();
  });
});

// ========================================================
// CORE DISPATCH PIPELINES (IPC CHANNELS)
// ========================================================

ipcMain.on("request-whatsapp-status", (event) => {
  const provider = activeMessagingProvider();
  event.reply("whatsapp-status-update", provider.status());
  if (provider.capabilities().qr && latestQrToken && roleSession.getRole() === "owner") event.reply("whatsapp-qr", latestQrToken);
});

ipcMain.on("get-members", (event) => {
  if (!denyLockedRead(event, "get-members-response")) broadcastMembersList(event);
});
ipcMain.on("get-trainers", (event) => {
  if (!denyLockedRead(event, "get-trainers-response")) broadcastTrainersAndMembers(event);
});

// MOBILE CAMERA CAPTURE
ipcMain.handle("start-camera-session", async (_event, options = {}) => {
  const denied = guardWrite("camera.start");
  if (denied) return { success: false, error: denied.error };
  try {
    if (options?.consentGranted !== true) return { success: false, error: "Record the member’s consent before starting phone capture." };
    const session = await cameraServer.startSession({
      ip: typeof options.ip === "string" ? options.ip : undefined,
    });
    if (!roleSession.getRole()) {
      await cameraServer.stopSession(session.sessionId);
      return { success: false, error: LOCKED_MESSAGE };
    }
    return { success: true, sessionId: session.sessionId, pairingCode: session.pairingCode,
      url: session.url, expiresAt: session.expiresAt, ip: session.ip, candidates: session.candidates };
  } catch (error) {
    return { success: false, error: error.message || "Could not start the camera capture server." };
  }
});

ipcMain.handle("camera-session-status", (_event, sessionId) => {
  const denied = guardWrite("camera.status");
  if (denied) return { success: false, error: denied.error };
  const session = typeof sessionId === "string" && cameraServer.getSession(sessionId);
  return { success: true, connected: Boolean(session?.captureAddress && session.expiresAt > Date.now()) };
});

ipcMain.handle("stop-camera-session", async (_event, sessionId) => {
  const denied = guardWrite("camera.stop");
  if (denied) return { success: false, error: denied.error };
  try {
    if (typeof sessionId === "string") await cameraServer.stopSession(sessionId);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message || "Could not stop the camera session." };
  }
});

cameraServer.events.on("photo-received", (payload) => {
  if (!restoringDatabase && db?.open && roleSession.getRole()
    && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("photo-received", payload);
  }
});

cameraServer.events.on("session-expired", (payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("camera-session-expired", payload);
  }
});

cameraServer.events.on("server-error", (error) => {
  logger.error("[CameraServer] HTTP server error:", error);
});

// FACE RECOGNITION — persist a member's computed face descriptor (128-d JSON).
// Used to backfill/cache descriptors so attendance face-matching does not have
// to recompute from the stored photo on every scan. Does not touch photo/save.
ipcMain.on("save-face-descriptor", (event, payload) => {
  const denied = guardWrite("member.faceDescriptor");
  if (denied) return event.reply("save-face-descriptor-response", { success: false, error: denied.error });
  const { id, descriptor } = payload || {};
  if (!id || !Array.isArray(descriptor) || descriptor.length !== 128 || !descriptor.every(Number.isFinite)) {
    return event.reply("save-face-descriptor-response", { success: false, error: "Invalid descriptor payload." });
  }
  try {
    const result = db.prepare(`UPDATE members SET faceDescriptor = ? WHERE id = ? AND photo IS NOT NULL
      AND photo != '' AND consentAt IS NOT NULL AND consentVersion IS NOT NULL`).run(
      JSON.stringify(descriptor),
      id,
    );
    if (!result.changes) return event.reply("save-face-descriptor-response", { success: false, error: "Member photo consent is required." });
    event.reply("save-face-descriptor-response", { success: true, id });
  } catch (err) {
    event.reply("save-face-descriptor-response", { success: false, error: err.message });
  }
});

// PHOTOS & FACE DATA — the member list never carries these (see backend/membersQuery.js).
ipcMain.handle("get-member-photo", (_event, id) => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, photo: membersQuery.getMemberPhoto(db, Number(id)) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle("get-face-data", (_event, options) => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, data: membersQuery.getFaceData(db, { force: options?.force === true }) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Data problems the owner should fix.
ipcMain.handle("get-data-warnings", () => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    const keyMode = db.prepare("SELECT value FROM app_state WHERE key = 'keyMode'").pluck().get();
    return { success: true, data: { duplicatePhones: phoneRules.findDuplicates(db), weakerDatabaseProtection: keyMode === "fallback" } };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// CREATE MEMBER (Includes Photo injection)
ipcMain.on("add-member", (event, rawData) => {
  const denied = guardWrite("member.add");
  if (denied) return event.reply("add-member-response", { success: false, error: denied.error });
  const checked = validateMemberInput(rawData, { isNew: true });
  if (checked.error) return event.reply("add-member-response", { success: false, error: checked.error });
  const memberData = checked.value;
  const { faceDescriptor, joinTime, consentGranted, enquiryId, remindersEnabled = 1 } = rawData;
  if (![0, 1].includes(remindersEnabled)) {
    return event.reply("add-member-response", { success: false, error: "Choose whether the member allows WhatsApp messages." });
  }

  try {
    // faceDescriptor arrives pre-computed by the renderer at photo-save time
    // (computeDescriptorFromDataUrl in MembersPage) — a 128-length number[] or
    // null when no face was detectable in the registered photo. Stored as
    // JSON text, same shape as the "save-face-descriptor" backfill path.
    const descriptorJson =
      Array.isArray(faceDescriptor) && faceDescriptor.length === 128
        ? JSON.stringify(faceDescriptor)
        : null;

    const sendBill = remindersEnabled === 1 && isMessageTypeEnabled("bill", readSettingsObject().whatsappTemplateEnabled);
    const register = (details) =>
      ledger.registerMember(db, { ...memberData, ...details, joinTime, consentGranted, descriptorJson, remindersEnabled },
        localDateStr(), undefined, { details: true });
    const registered = enquiryId == null ? register(memberData) : convertEnquiry(db, enquiryId, register);
    event.reply("add-member-response", { success: true, ...registered, sendBill });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("add-member-response", { success: false, error: err.message });
  }
});

ipcMain.handle("get-enquiries", () => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, data: readEnquiries(db) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle("save-enquiry", (_event, payload) => {
  const denied = guardWrite("enquiry.save");
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
  try {
    return { success: true, id: saveEnquiry(db, payload) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// UPDATE MEMBER
ipcMain.on("update-member", (event, rawPayload) => {
  const denied = guardWrite("member.update");
  if (denied) return event.reply("update-member-response", { success: false, error: denied.error });
  const checked = validateMemberInput(rawPayload, { isNew: false });
  if (checked.error || !Number.isInteger(Number(rawPayload?.id))) {
    return event.reply("update-member-response", { success: false, error: checked.error || "Invalid member." });
  }
  const { id, joinTime, photoChanged, faceDescriptor, remindersEnabled, consentGranted } = rawPayload;
  if (remindersEnabled != null && ![0, 1].includes(remindersEnabled)) {
    return event.reply("update-member-response", { success: false, error: "Choose whether the member allows WhatsApp messages." });
  }

  try {
    memberRecords.updateMember(db, { ...checked.value, id, joinTime, photoChanged, faceDescriptor, remindersEnabled, consentGranted }, roleSession.getRole());
    event.reply("update-member-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("update-member-response", { success: false, error: err.message });
  }
});

// RENEW MEMBER (Update plan, expiryDate, status, payment fields, joinDate on renewal)
ipcMain.on("renew-member", (event, payload) => {
  const denied = guardWrite("member.renew");
  if (denied) return event.reply("renew-member-response", { success: false, error: denied.error });
  const checked = validateRenewalInput(payload);
  if (checked.error || !Number.isSafeInteger(payload?.id) || payload.id < 1) {
    return event.reply("renew-member-response", { success: false, error: checked.error || "Missing required renewal fields." });
  }

  try {
    const renewed = ledger.renewMember(db, { id: payload.id, ...checked.value }, localDateStr(), { details: true });
    if (!renewed) {
      return event.reply("renew-member-response", { success: false, error: "Member not found." });
    }
    event.reply("renew-member-response", { success: true, ...renewed });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("renew-member-response", { success: false, error: err.message });
  }
});

// COLLECT DUES — records a 'dues' payment and reduces amountPending (never below 0).
ipcMain.on("record-payment", (event, payload) => {
  const denied = guardWrite("payment.record");
  if (denied) return event.reply("record-payment-response", { success: false, error: denied.error });
  try {
    const { memberId, amount, mode } = payload || {};
    if (typeof mode !== "string" || !["Cash", "UPI", "Google Pay", "PhonePe", "Card", "Other"].includes(mode)) {
      throw new Error("Choose a payment method.");
    }
    const collected = ledger.collectDues(db, { memberId, amount, mode }, localDateStr(), { details: true });
    event.reply("record-payment-response", { success: true, ...collected });
    broadcastMembersList();
  } catch (err) {
    event.reply("record-payment-response", { success: false, error: err.message });
  }
});

ipcMain.handle("correct-collected", (_event, payload) => {
  const denied = guardWrite("payment.adjust");
  if (denied) return { success: false, error: denied.error };
  try {
    ledger.correctCollected(db, payload || {}, localDateStr(), roleSession.getRole());
    broadcastMembersList();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle("correct-pending", (_event, payload) => {
  const denied = guardWrite("payment.pendingCorrect");
  if (denied) return { success: false, error: denied.error };
  try {
    ledger.correctPending(db, payload || {}, roleSession.getRole());
    broadcastMembersList();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

function changeMemberFreeze(memberId, frozen) {
  try {
    const changed = memberRecords.setMemberFrozen(db, memberId, frozen, localDateStr(), roleSession.getRole());
    if (changed) {
      broadcastMembersList();
      broadcastTrainersAndMembers();
    }
    return { success: true, changed };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

ipcMain.handle("freeze-member", (_event, memberId) => {
  const denied = guardWrite("member.freeze");
  if (denied) return { success: false, error: denied.error };
  return changeMemberFreeze(memberId, true);
});

ipcMain.handle("unfreeze-member", (_event, memberId) => {
  const denied = guardWrite("member.unfreeze");
  if (denied) return { success: false, error: denied.error };
  return changeMemberFreeze(memberId, false);
});

// DELETE MEMBER
ipcMain.on("delete-member", (event, memberId) => {
  const denied = guardWrite("member.delete");
  if (denied) return event.reply("delete-member-response", { success: false, error: denied.error });
  try {
    memberRecords.deleteMember(db, memberId, roleSession.getRole());
    event.reply("delete-member-response", { success: true });
    broadcastMembersList();
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("delete-member-response", { success: false, error: err.message });
  }
});

ipcMain.handle("erase-member", async (_event, memberId) => {
  const denied = guardWrite("member.erase");
  if (denied) return { success: false, error: denied.error };
  if (erasingMember || restoringDatabase) return { success: false, error: "Wait for the current data operation to finish." };
  erasingMember = true;
  try {
    await outboundQueue.pause();
    const afterPause = guardWrite("member.erase");
    if (afterPause) return { success: false, error: afterPause.error };
    if (!eraseMember(db, memberId, roleSession.getRole())) return { success: false, error: "Member not found." };
    notifyMessageLogChanged();
    broadcastMembersList();
    broadcastTrainersAndMembers();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || "Could not erase the member." };
  } finally {
    erasingMember = false;
    outboundQueue.resume();
  }
});

ipcMain.handle("choose-member-import", async () => {
  const denied = guardWrite("member.import");
  if (denied) return { success: false, error: denied.error };
  const session = { spreadsheet: null, preview: null };
  memberImportSession = session;
  try {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: "Choose Member Spreadsheet", properties: ["openFile"],
      filters: [{ name: "Member spreadsheets", extensions: ["xlsx", "csv"] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return { success: false, canceled: true };
    const afterDialog = guardWrite("member.import");
    if (afterDialog) return { success: false, error: afterDialog.error };
    const spreadsheet = await readSpreadsheet(picked.filePaths[0]);
    if (memberImportSession !== session) return { success: false, error: "The import session changed. Select the spreadsheet again." };
    session.spreadsheet = spreadsheet;
    return { success: true, headers: spreadsheet.headers, count: spreadsheet.rows.length, filename: path.basename(picked.filePaths[0]) };
  } catch (err) {
    return { success: false, error: err.message || "Could not read the spreadsheet." };
  }
});

ipcMain.handle("preview-member-import", (_event, columns) => {
  const denied = guardWrite("member.import");
  if (denied) return { success: false, error: denied.error };
  const session = memberImportSession;
  if (!session?.spreadsheet) return { success: false, error: "Choose a spreadsheet first." };
  session.preview = null;
  try {
    const plans = normalizePlans(readSettingsObject().gymPlans);
    const preview = previewImport(db, session.spreadsheet.rows, columns, plans);
    session.preview = { rows: preview.valid, plans: JSON.stringify(plans) };
    return { success: true, ready: preview.valid.length, errors: preview.errors, shared: preview.shared };
  } catch (err) {
    return { success: false, error: err.message || "Could not preview the spreadsheet." };
  }
});

ipcMain.handle("commit-member-import", () => {
  const denied = guardWrite("member.import");
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
  const preview = memberImportSession?.preview;
  if (!preview?.rows.length) return { success: false, error: "Preview a spreadsheet with eligible rows first." };
  memberImportSession.preview = null;
  try {
    if (preview.plans !== JSON.stringify(normalizePlans(readSettingsObject().gymPlans))) {
      return { success: false, error: "Plans changed. Run the preview again." };
    }
    let snapshotPath;
    const dataVersion = db.pragma("data_version", { simple: true });
    const shared = [];
    const imported = commitImport(db, preview.rows, {
      shared, today: localDateStr(), snapshot: () => { snapshotPath = snapshotBeforeMigration(db, getDbBackupDir(), "pre-import"); },
    });
    memberImportSession = null;
    latestImportUndo = createImportUndo(db, snapshotPath, dataVersion);
    broadcastMembersList();
    broadcastTrainersAndMembers();
    return { success: true, imported, shared, snapshotName: path.basename(snapshotPath) };
  } catch (err) {
    return { success: false, error: err.message || "Could not import members." };
  }
});

ipcMain.handle("create-trainer-membership", (_event, payload) => {
  const denied = guardWrite("trainer.membership");
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
  try {
    const memberId = createTrainerMembership(db, payload, normalizePlans(readSettingsObject().gymPlans), roleSession.getRole());
    broadcastMembersList();
    return { success: true, memberId };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ADD TRAINER
ipcMain.on("add-trainer", (event, trainerData) => {
  const denied = guardWrite("trainer.add");
  if (denied) return event.reply("add-trainer-response", { success: false, error: denied.error });
  const checked = validateTrainerInput(trainerData);
  if (checked.error) return event.reply("add-trainer-response", { success: false, error: checked.error });
  const { name, specialization, phone } = checked.value;

  try {
    const owner = phoneRules.findTrainerByPhone(db, phone);
    if (owner) {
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

// EDIT TRAINER
ipcMain.on("update-trainer", (event, payload) => {
  const denied = guardWrite("trainer.update");
  if (denied) return event.reply("update-trainer-response", { success: false, error: denied.error });
  const checked = validateTrainerInput(payload);
  const id = Number(payload?.id);
  if (checked.error || !Number.isInteger(id)) {
    return event.reply("update-trainer-response", { success: false, error: checked.error || "Invalid trainer." });
  }
  const { name, specialization, phone } = checked.value;

  try {
    const owner = phoneRules.findTrainerByPhone(db, phone, id);
    if (owner) {
      return event.reply("update-trainer-response", { success: false, error: "Another trainer with this mobile number already exists." });
    }
    const info = db.prepare(`UPDATE trainers SET name = ?, specialization = ?, phone = ? WHERE id = ?`).run(name, specialization, phone, id);
    if (info.changes === 0) return event.reply("update-trainer-response", { success: false, error: "Trainer not found." });
    event.reply("update-trainer-response", { success: true });
    broadcastTrainersAndMembers();
  } catch (err) {
    event.reply("update-trainer-response", { success: false, error: err.message });
  }
});

// DELETE TRAINER (Auto-shifts clients to General Training)
ipcMain.on("delete-trainer", (event, trainerId) => {
  const denied = guardWrite("trainer.delete");
  if (denied) return event.reply("delete-trainer-response", { success: false, error: denied.error });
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
  const denied = guardWrite("attendance.mark");
  if (denied) return event.reply("mark-attendance-response", { success: false, error: denied.error });
  try {
    const { memberId, source } = payload || {};
    const result = recordAttendance(db, { memberId, source });
    event.reply("mark-attendance-response", result);
  } catch (err) {
    event.reply("mark-attendance-response", { success: false, error: err.message });
  }
});

let kioskWindow = null;

function isKioskSender(event) {
  return db?.open && isWindowMainFrame(kioskWindow, event);
}

ipcMain.handle("start-attendance-kiosk", (event) => {
  const denied = guardWrite("attendance.kioskEnter");
  if (denied) return { success: false, error: denied.error };
  if (!isWindowMainFrame(mainWindow, event)) return { success: false, error: "Open the kiosk from the attendance screen." };
  if (kioskWindow || restoringDatabase || erasingMember) return { success: false, error: "The kiosk is unavailable during the current operation." };
  try {
    const window = new BrowserWindow({
      show: false, kiosk: true, autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload-kiosk.js"), contextIsolation: true,
        nodeIntegration: false, sandbox: true, devTools: false, partition: "senova-attendance-kiosk",
      },
    });
    kioskWindow = window;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (navigation) => navigation.preventDefault());
    window.webContents.on("render-process-gone", () => { if (!window.isDestroyed()) window.close(); });
    window.once("closed", () => {
      kioskWindow = null;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
    });
    window.once("ready-to-show", () => window.show());

    roleSession.lock();
    mainWindow.hide();
    const load = app.isPackaged
      ? window.loadFile(path.join(__dirname, "dist", "index.html"))
      : window.loadURL(devRendererUrl);
    load.catch(() => { if (!window.isDestroyed()) window.close(); });
    return { success: true };
  } catch (err) {
    if (kioskWindow && !kioskWindow.isDestroyed()) kioskWindow.close();
    return { success: false, error: err.message || "Could not open the attendance kiosk." };
  }
});

ipcMain.handle("get-kiosk-face-data", (event) => {
  if (!isKioskSender(event)) return { success: false, error: LOCKED_MESSAGE };
  try {
    const { descriptors } = membersQuery.getFaceData(db);
    const threshold = Number(readSettingsObject().faceMatchThreshold);
    return { success: true, descriptors, threshold: threshold > 0 && threshold < 1 ? threshold : undefined };
  } catch {
    return { success: false, error: "Face data could not be loaded. Ask the front desk." };
  }
});

ipcMain.handle("mark-kiosk-attendance", (event, memberId) => {
  const denied = guardWrite("attendance.kioskMark", event);
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Ask the front desk." };
  try {
    return recordAttendance(db, { memberId, source: "face" });
  } catch {
    return { success: false, error: "The check-in could not be recorded. Ask the front desk." };
  }
});

ipcMain.handle("close-attendance-kiosk", (event) => {
  const denied = guardWrite("attendance.kioskClose", event);
  if (denied) return { success: false, error: denied.error };
  kioskWindow.close();
  return { success: true };
});

ipcMain.on("get-today-attendance", (event) => {
  if (denyLockedRead(event, "get-today-attendance-response")) return;
  const today = localDateStr();
  try {
    const rows = db.prepare(`SELECT a.*, m.member_type FROM attendance a LEFT JOIN members m ON m.id = a.memberId WHERE a.date = ? ORDER BY a.id DESC`).all(today);
    event.reply("get-today-attendance-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-today-attendance-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-attendance-history", (event, date) => {
  if (denyLockedRead(event, "get-attendance-history-response")) return;
  try {
    const rows = db.prepare(`SELECT a.*, m.member_type FROM attendance a LEFT JOIN members m ON m.id = a.memberId WHERE a.date = ? ORDER BY a.id DESC`).all(date);
    event.reply("get-attendance-history-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-attendance-history-response", { success: false, error: err.message });
  }
});

// GYM SETTINGS
const PROTECTED_SETTING_KEYS = new Set([
  ledger.MIGRATION_FLAG,
  "whatsappLinkedNumber",
  "autoBackupEnabled",
  "autoBackupFolder",
  "autoBackupLast",
  "autoBackupError",
  "backupHealth",
  "cloudBackupHealth",
  "cloudBackupEnabled",
  "crashTelemetryEnabled",
  "allowPhonePhotoCapture", // Retired setting from older installations.
]);
ipcMain.on("save-settings", (event, settingsData) => {
  const denied = guardWrite("settings.save");
  if (denied) return event.reply("save-settings-response", { success: false, error: denied.error });
  try {
    if (Object.hasOwn(settingsData, "gymLogo")) validateGymLogo(settingsData.gymLogo);
    if (Object.hasOwn(settingsData,"dietProteinStock") && !require("./backend/diet/supplementSelections").validProteinStock(settingsData.dietProteinStock)) throw new Error("Choose valid supplement stock categories.");
    const hasProviderChange = Object.hasOwn(settingsData, "whatsappProvider");
    if (hasProviderChange && !PROVIDER_IDS.includes(settingsData.whatsappProvider)) throw new Error("Choose a valid messaging provider.");
    const previousProvider = hasProviderChange ? activeMessagingProvider() : null;
    if (["whatsappQuietStart", "whatsappQuietEnd", "whatsappTemplateEnabled"].some((key) => Object.hasOwn(settingsData, key))) {
      validateMessagePreferences(settingsData, readSettingsObject());
    }
    if (Object.hasOwn(settingsData, "whatsappLanguage") && !MESSAGE_LANGUAGES.includes(settingsData.whatsappLanguage)) {
      throw new Error("Choose a valid message language.");
    }
    const hasUpiAddress = Object.hasOwn(settingsData, "upiVpa");
    const upiVpa = hasUpiAddress ? normalizeUpiVpa(settingsData.upiVpa) : null;
    if (hasUpiAddress && upiVpa === null) throw new Error("Enter a UPI address such as gym@bank, or leave it blank.");
    const stmt = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`);
    db.transaction(() => {
      for (const key of Object.keys(settingsData)) {
        if (key === "ownerDailySummary") {
          saveOwnerSummaryConfig(db, settingsData[key]);
          continue;
        }
        // The renderer may resubmit settings that belong to the main process.
        if (PROTECTED_SETTING_KEYS.has(key) || key.startsWith(LEGACY_WARNING_KEY_PREFIX)) continue;
        stmt.run(key, JSON.stringify(key === "upiVpa" ? upiVpa : settingsData[key]));
      }
    })();
    if (hasProviderChange && activeMessagingProvider() !== previousProvider) synchronizeMessagingTransport();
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
  const role = roleSession.getRole();
  if (!role) return;
  const owner = role === "owner";
  const privateBackupFields = new Set([
    "autoBackupEnabled", "autoBackupFolder", "autoBackupLast", "autoBackupError",
    "backupHealth", "cloudBackupHealth", "cloudBackupEnabled",
  ]);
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
    if (!owner && privateBackupFields.has(row.key)) return;
    // A malformed/corrupt value must not crash the whole settings load.
    try {
      config[row.key] = JSON.parse(row.value);
    } catch {
      config[row.key] = row.value;
    }
  });
  if (owner) {
    config.ownerDailySummary = readOwnerSummaryConfig(db);
    config.backupHealth = readBackupHealth(db);
    config.cloudBackupHealth = readBackupHealth(db, "cloudBackupHealth");
    config.cloudBackupEnabled = isAutoCloudBackupEnabled(db);
    config.crashTelemetryEnabled = Boolean(readTelemetryId(db));
  }
  const payload = { success: true, data: config };
  if (targetEvent) targetEvent.reply("get-settings-response", payload);
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("get-settings-response", payload);
}

ipcMain.on("get-settings", (event) => {
  if (!denyLockedRead(event, "get-settings-response")) broadcastSettings(event);
});

// License enforcement remains in main and keeps read and recovery paths available.
function initializeLicenseRuntime(config) {
  const dir = app.getPath("userData");
  const cloudEnabled = Boolean(config?.features.cloud && (!app.isPackaged || config.cloudMode !== "mock"));
  const mock = cloudEnabled && config.cloudMode === "mock" ? createMockCloud() : null;
  const client = cloudEnabled ? mock?.client ?? createHttpCloudClient({ mode: config.cloudMode, baseUrl: config.apiBaseUrl }) : null;
  if (client) {
    cloudBackupService = createCloudBackupService({ client, workDir: getBackupWorkDir() });
    crashReporter = createCrashReporter({
      client, getDb: () => restoringDatabase ? null : db, appVersion: app.getVersion(),
      platform: process.platform, osVersion: process.getSystemVersion(),
    });
  }
  const testPublicKey = client && sandboxLicenseKey({
    mode: config.cloudMode, packaged: app.isPackaged, pem: process.env.SENOVA_LOCAL_LICENSE_PUBLIC_KEY,
  });
  const runtime = createLicenseRuntime({
    getDb: () => db, dir, getMachineHash, offlinePublicKey: LICENSE_PUBLIC_KEY_PEM,
    cloudPublicKey: mock?.publicKey ?? testPublicKey ?? LICENSE_PUBLIC_KEY_PEM, client, cloudEnabled,
    identify: mock?.mockIdentity ?? ((options) => googleSignIn({
      ...options, clientId: config.googleClientId, openExternal: (url) => shell.openExternal(url),
    })),
    sessions: createSessionStore({ dir, safeStorage }),
    legacyState: () => license.getLicenseState(db, localDateStr(), LICENSE_PUBLIC_KEY_PEM),
  });
  payuCheckout = testPublicKey ? createPayuCheckout({
    client, accountAccess: runtime.subscriptionAccess, refresh: runtime.refresh,
    returnOrigin: config.apiBaseUrl, openExternal: (url) => shell.openExternal(url),
  }) : null;
  return runtime;
}

function currentLicenseState(includeAccount = false) {
  try {
    return { ...licenseRuntime.status({ includeAccount }), ...(includeAccount && payuCheckout ? { payuTestEnabled: true } : {}) };
  } catch {
    return { mode: "read-only", readOnly: true, reason: "invalid-license" };
  }
}

function isReadOnly() {
  return currentLicenseState().readOnly;
}

function startLicenseRefresh() {
  const refresh = () => licenseRuntime.refresh({
    dueOnly: true, authorized: (source) => source?.open && source === db && !restoringDatabase && !erasingMember,
  }).then((changed) => {
    if (changed && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("license-change");
  }).catch(() => logger.warn("[License] Background refresh failed. The saved lease is still in use."));
  void refresh();
  setInterval(refresh, 60 * 60_000).unref();
}

// Defined here but used by handlers registered earlier in this file: those
// callbacks only run after startup, by which time this binding is initialized.
// D-06: every guarded write handler starts with guardWrite(action).
const checkWritePermission = createWriteGuard({ isReadOnly, getRole: roleSession.getRole, isKioskSender, canStaffDietExport:()=>staffDietExportEnabled() });
function guardWrite(action, event) {
  if (!db?.open) return { error: "LiftRoster is restarting. Try again when it opens." };
  return checkWritePermission(action, event);
}

ipcMain.handle("get-role-status", () => db?.open ? roleSession.status() : null);
ipcMain.handle("setup-owner-pin", (_event, pin) => {
  const denied = guardWrite("session.setupOwner");
  if (denied) return { success: false, error: denied.error };
  return roleSession.setupOwner(pin);
});

ipcMain.handle("unlock-session", (_event, { role, pin, trainerId } = {}) => {
  const denied = guardWrite("session.unlock");
  if (denied) return { success: false, error: denied.error };
  return roleSession.unlock(role, pin, trainerId);
});

ipcMain.handle("lock-session", () => {
  const denied = guardWrite("session.lock");
  if (denied) return { success: false, error: denied.error };
  roleSession.lock();
  return { success: true };
});

ipcMain.on("session-activity", () => {
  const denied = guardWrite("session.activity");
  if (denied) return;
  roleSession.touch();
  lastOperatorActivity = Date.now();
});

function canRecoverOwner(event, revision, source) {
  return isWindowMainFrame(mainWindow, event) && !roleSession.getRole()
    && roleRevision === revision && source === db && db?.open && !restoringDatabase && !erasingMember
    && !roleSession.status().needsSetup;
}

ipcMain.handle("get-pin-recovery-info", (event) => {
  if (!canRecoverOwner(event, roleRevision, db)) return { success: false, error: "Start recovery from the locked Owner screen." };
  let machineHash;
  if (LICENSE_PUBLIC_KEY_PEM) {
    try { machineHash = licenseRuntime.machine(); } catch { /* A recovery code requires a machine identity. */ }
  }
  return { success: true, machineHash, googleAvailable: licenseRuntime.googleRecoveryAvailable(db) };
});

ipcMain.handle("reset-owner-pin-offline", (event, payload) => {
  const denied = guardWrite("session.recoverOwner");
  if (denied) return { success: false, error: denied.error };
  if (!canRecoverOwner(event, roleRevision, db)) return { success: false, error: "Start recovery from the locked Owner screen." };
  try {
    return roleSession.recoverOwnerPin(payload?.pin, (source) => {
      const now = licenseRuntime.readClock(true);
      const grant = validateResetCode(payload?.code, { publicKey: LICENSE_PUBLIC_KEY_PEM, machineHash: licenseRuntime.machine(), now });
      consumeResetCode(source, grant, now);
    }, "offline");
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("reset-owner-pin-google", async (event, pin) => {
  const denied = guardWrite("session.recoverOwner");
  if (denied) return { success: false, error: denied.error };
  const revision = roleRevision;
  if (!canRecoverOwner(event, revision, db)) return { success: false, error: "Start recovery from the locked Owner screen." };
  if (typeof pin !== "string" || !/^\d{6,8}$/.test(pin)) return { success: false, error: "Enter a new PIN of 6 to 8 digits." };
  if (cloudSignInPending) return { success: false, error: "A Google sign-in is already open." };
  cloudSignInPending = true;
  try {
    const authorized = (source) => canRecoverOwner(event, revision, source);
    const source = db;
    const verify = await licenseRuntime.verifyGoogleRecovery(source, authorized);
    if (!authorized(source)) return { success: false, error: "Start recovery again from the locked Owner screen." };
    return roleSession.recoverOwnerPin(pin, verify, "google");
  } catch (error) {
    return { success: false, error: error.message };
  } finally {
    cloudSignInPending = false;
  }
});

ipcMain.handle("set-staff-pin", (_event, pin) => {
  const denied = guardWrite("session.staffPin");
  if (denied) return { success: false, error: denied.error };
  return roleSession.setStaffPin(pin);
});

ipcMain.handle("set-trainer-pin", (event, payload) => {
  const denied = guardWrite("session.trainerPin");
  if (denied) return {success:false,error:denied.error};
  if (!isWindowMainFrame(mainWindow,event)) return {success:false,error:LOCKED_MESSAGE};
  return roleSession.setTrainerPin(payload?.trainerId,payload?.pin);
});

ipcMain.handle("get-license-status", () => {
  const role = roleSession.getRole();
  if (!role) return { success: false, error: LOCKED_MESSAGE };
  return { success: true, data: currentLicenseState(role === "owner") };
});

function canChangeLicense(event, revision, source) {
  return isWindowMainFrame(mainWindow, event) && roleSession.getRole() === "owner"
    && roleRevision === revision && source === db && db?.open && !restoringDatabase && !erasingMember;
}

ipcMain.handle("activate-license", (event, licenseKey) => {
  const denied = guardWrite("license.activate");
  if (denied) return { success: false, error: denied.error };
  if (!canChangeLicense(event, roleRevision, db)) return { success: false, error: "Open license Settings as Owner." };
  try {
    licenseRuntime.activateOffline(licenseKey);
    return { success: true, data: currentLicenseState(true) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("sign-in-cloud-license", async (event) => {
  const denied = guardWrite("license.activate");
  if (denied) return { success: false, error: denied.error };
  const revision = roleRevision;
  if (!canChangeLicense(event, revision, db)) return { success: false, error: "Open license Settings as Owner." };
  if (cloudSignInPending) return { success: false, error: "A Google sign-in is already open." };
  cloudSignInPending = true;
  try {
    await licenseRuntime.signIn((source) => canChangeLicense(event, revision, source));
    return { success: true, data: currentLicenseState(true) };
  } catch (error) {
    return { success: false, error: error.message };
  } finally {
    cloudSignInPending = false;
  }
});

ipcMain.handle("refresh-cloud-license", async (event) => {
  const denied = guardWrite("license.activate");
  if (denied) return { success: false, error: denied.error };
  const revision = roleRevision;
  if (!canChangeLicense(event, revision, db)) return { success: false, error: "Open license Settings as Owner." };
  try {
    const changed = await licenseRuntime.refresh({ actorRole: "owner", authorized: (source) => canChangeLicense(event, revision, source) });
    if (!changed) return { success: false, error: "The license changed during refresh. Try again." };
    return { success: true, data: currentLicenseState(true) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("payu-test-checkout", async (event, payload) => {
  const denied = guardWrite("license.activate");
  if (denied) return { success: false, error: denied.error };
  const revision = roleRevision;
  const source = db;
  const authorized = () => canChangeLicense(event, revision, source);
  if (!payuCheckout || !authorized()) return { success: false, error: "Open sandbox checkout as Owner." };
  try {
    const data = await payuCheckout({ source, authorized, action: payload?.action, plan: payload?.plan, phone: payload?.phone });
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

function updaterIdle() {
  return db?.open && !restoringDatabase && !erasingMember && !cloudBackupJob && !kioskWindow && !cloudSignInPending;
}

function startAppUpdater(config) {
  if (!updateFeed(config, { packaged: app.isPackaged, platform: process.platform })) return;
  try {
    const { autoUpdater } = require("electron-updater");
    appUpdater = createUpdateController({ config, updater: autoUpdater, onChange() {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("app-update-change");
    } });
    const check = () => {
      if (updaterIdle() && Date.now() - lastOperatorActivity > 60_000) void appUpdater.check({ dueOnly: true });
    };
    check();
    setInterval(check, 15 * 60_000).unref();
  } catch {
    logger.warn("[Update] Automatic update configuration is unavailable.");
  }
}

ipcMain.on("set-update-settings-open", (event, open) => {
  const denied = guardWrite("app.update");
  if (denied || !isWindowMainFrame(mainWindow, event)) return;
  updateSettingsOpen = open === true;
});

ipcMain.handle("get-app-update-status", (event) => {
  if (!isWindowMainFrame(mainWindow, event) || roleSession.getRole() !== "owner") return null;
  return appUpdater?.status() ?? null;
});

ipcMain.handle("check-app-update", async (event) => {
  const denied = guardWrite("app.update");
  if (denied) return { success: false, error: denied.error };
  if (!appUpdater || !updaterIdle() || !sameBackupOwner(event, roleRevision, db)) {
    return { success: false, error: "Update checking is unavailable right now." };
  }
  await appUpdater.check();
  return { success: true };
});

ipcMain.handle("install-app-update", async (event) => {
  const denied = guardWrite("app.update");
  if (denied) return { success: false, error: denied.error };
  const source = db;
  const revision = roleRevision;
  const authorized = () => updateSettingsOpen && sameBackupOwner(event, revision, source) && updaterIdle();
  try {
    if (!appUpdater) throw new Error("There is no verified update ready to install.");
    await appUpdater.install(authorized);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// SUPPORT LOGGING (A0-T3/T4). The renderer may only learn where the log lives
// and report its own crash; it cannot read or write arbitrary files. The file
// logger retains only a fixed diagnostic and packaged frame locations. Crash
// events are rate-limited so a render loop cannot flood the log.
const rendererErrorLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 1000 });

ipcMain.handle("get-log-path", () => {
  try {
    return { success: true, data: { dir: path.join(app.getPath("userData"), "logs") } };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.on("renderer-error", (event, payload) => {
  if (!isWindowMainFrame(mainWindow, event) || !rendererErrorLimiter()) return;
  reportAppFailure("renderer-error", payload);
});

ipcMain.handle("configure-crash-telemetry", (event, enabled) => {
  const denied = guardWrite("settings.telemetry");
  if (denied) return { success: false, error: denied.error };
  if (typeof enabled !== "boolean" || !sameBackupOwner(event, roleRevision, db) || restoringDatabase) {
    return { success: false, error: "Open crash reporting Settings as Owner." };
  }
  if (enabled && !crashReporter) return { success: false, error: "Crash reporting is unavailable in this build." };
  try {
    setTelemetryConsent(db, enabled);
    if (!enabled) crashReporter?.cancel();
    broadcastSettings();
    return { success: true };
  } catch {
    return { success: false, error: "Crash reporting preferences could not be saved." };
  }
});

// WHATSAPP MESSAGING DISPATCH
// Nothing is sent from here directly: messages go into message_log (status
// 'queued') and the single outbound worker sends them with pacing and a daily
// cap. The reply reports what really happened, never an assumed success.
function isWhatsAppConnected() {
  return activeMessagingProvider().status() === "CONNECTED";
}

const whatsappWeb = createWhatsAppWeb({ getClient: () => whatsappClient, getStatus: () => whatsappStatus });
let messagingTransition = Promise.resolve();

function activeMessagingProvider() {
  return selectMessagingProvider(db?.open ? readSettingsObject().whatsappProvider : "", whatsappWeb);
}

function synchronizeMessagingTransport() {
  messagingTransition = messagingTransition.then(async () => {
    if (!activeMessagingProvider().capabilities().configured) await stopWhatsAppForRestore();
    else if (!whatsappClient) initWhatsApp();
    broadcastWhatsAppStatus();
  }).catch(() => logger.warn("[Messaging] Could not change provider connection."));
}

function notifyMessageLogChanged() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("message-log-updated");
}

function readSettingsObject() {
  const config = {};
  db.prepare(`SELECT * FROM settings`).all().forEach((row) => {
    try {
      config[row.key] = JSON.parse(row.value);
    } catch {
      config[row.key] = row.value;
    }
  });
  return config;
}

async function sendQueuedMessage(item) {
  const provider = activeMessagingProvider();
  return messageLog.sendMemberMessage(db, item, provider, {
    getTemplateEnabled: () => readSettingsObject().whatsappTemplateEnabled,
    canSend: ({ type }) => !restoringDatabase && !erasingMember && !isReadOnly()
      && activeMessagingProvider() === provider
      && messageLog.sentTodayCount(db) < resolveDailyCap(readSettingsObject().whatsappDailyCap)
      && (!(type === "owner_summary" || type.startsWith("reminder_")) || !areQuietHours()),
  });
}

function areQuietHours() {
  const { whatsappQuietStart: start, whatsappQuietEnd: end } = readSettingsObject();
  return isQuietHours(new Date(), { start, end });
}

const outboundQueue = createOutboundQueue({
  store: messageLog.createQueueStore(() => db, areQuietHours),
  send: sendQueuedMessage,
  isConnected: () => isWhatsAppConnected() && !isReadOnly(),
  getDailyCap: () => resolveDailyCap(readSettingsObject().whatsappDailyCap),
  onChange: notifyMessageLogChanged,
});

ipcMain.on("send-whatsapp-bill", (event, payload) => {
  const denied = guardWrite("whatsapp.sendBill");
  if (denied) return event.reply("send-whatsapp-bill-response", { success: false, queued: false, error: denied.error });
  if (!activeMessagingProvider().capabilities().configured) {
    return event.reply("send-whatsapp-bill-response", { success: false, queued: false, error: unavailableMessage });
  }
  const { memberId, type = "bill" } = payload || {};
  const issued = new Date();
  const issuedOn = `${String(issued.getDate()).padStart(2, "0")}/${String(issued.getMonth() + 1).padStart(2, "0")}/${issued.getFullYear()}`;
  try {
    // A bill is time-sensitive: when WhatsApp is down, record the failure now
    // (Retry is in the WhatsApp tab) instead of sending it days later.
    const { gymName, gymPhone, whatsappLanguage: language, whatsappTemplateEnabled: templateEnabled } = readSettingsObject();
    const result = messageLog.queueMemberMessage(db, { memberId, type, gymName, gymPhone, issuedOn, connected: isWhatsAppConnected(), language, templateEnabled });
    event.reply("send-whatsapp-bill-response", {
      success: result.status === "queued",
      queued: result.status === "queued",
      error: result.error,
      type: type === "reminder" ? "dues_reminder" : type,
    });
    notifyMessageLogChanged();
    outboundQueue.kick();
  } catch (err) {
    event.reply("send-whatsapp-bill-response", { success: false, queued: false, error: err.message });
  }
});

ipcMain.on("get-message-log", (event) => {
  if (denyLockedRead(event, "get-message-log-response")) return;
  try {
    event.reply("get-message-log-response", {
      success: true,
      data: {
        rows: messageLog.recentMessages(db, 100, { includeOwner: roleSession.getRole() === "owner" }),
        sentToday: messageLog.sentTodayCount(db),
        queued: messageLog.queuedCount(db),
        dailyCap: resolveDailyCap(readSettingsObject().whatsappDailyCap),
      },
    });
  } catch (err) {
    event.reply("get-message-log-response", { success: false, error: err.message });
  }
});

ipcMain.on("retry-whatsapp-message", (event, id) => {
  const denied = guardWrite("whatsapp.retry");
  if (denied) return event.reply("retry-whatsapp-message-response", { success: false, error: denied.error });
  try {
    let reason;
    const ok = messageLog.retryMessage(db, id, {
      actorRole: roleSession.getRole(), onBlocked: (error) => { reason = error; },
      getTemplateEnabled: () => readSettingsObject().whatsappTemplateEnabled,
    });
    event.reply("retry-whatsapp-message-response", { success: ok, error: ok ? undefined : reason || "Only failed messages can be retried." });
    notifyMessageLogChanged();
    outboundQueue.kick();
  } catch (err) {
    event.reply("retry-whatsapp-message-response", { success: false, error: err.message });
  }
});

// ========================================================
// AUTOMATIC MEMBERSHIP EXPIRY REMINDERS
// ========================================================
// Policy (shared/reminders.js): "upcoming" 2 days before expiry, "due_today",
// then at most 3 "overdue" reminders, 3+ days apart, none later than 30 days
// after expiry. A renewal changes expiryDate and starts a new cycle.
// This scan only ENQUEUES (backend/reminderScheduler.js); the outbound worker
// paces the sending. It runs when WhatsApp connects and every 6 hours while
// the app is open; reminders that fall due while the app is closed are
// picked up on the next run, oldest expiry first and limited by the daily cap.

function checkExpiryReminders() {
  if (!db || !isWhatsAppConnected() || isReadOnly()) return;
  try {
    const settings = readSettingsObject();
    const added = enqueueDueReminders(db, {
      today: localDateStr(),
      dailyCap: resolveDailyCap(settings.whatsappDailyCap),
      gymName: settings.gymName || "Your Gym",
      gymPhone: settings.gymPhone || "",
      language: settings.whatsappLanguage,
      templateEnabled: settings.whatsappTemplateEnabled,
    });
    if (added > 0) {
      notifyMessageLogChanged();
      outboundQueue.kick();
    }
  } catch (err) {
    logger.error("[ExpiryReminders] Scan failed:", err?.message || err);
  }
}

const EXPIRY_REMINDER_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
let expiryReminderTimer = null;
let ownerSummaryTimer = null;

function checkOwnerSummary() {
  if (!db || restoringDatabase || erasingMember || isReadOnly()) return;
  if (!activeMessagingProvider().capabilities().configured) return;
  try {
    const settings = readSettingsObject();
    if (enqueueOwnerSummary(db, { now: new Date(), dailyCap: resolveDailyCap(settings.whatsappDailyCap), settings })) {
      notifyMessageLogChanged();
    }
    outboundQueue.kick(); // release automatic messages deferred by quiet hours
  } catch (err) {
    logger.error("[Owner summary] Check failed:", err.message);
  }
}

function startExpiryReminderScheduler() {
  checkExpiryReminders();
  checkOwnerSummary();
  expiryReminderTimer ??= setInterval(checkExpiryReminders, EXPIRY_REMINDER_INTERVAL_MS);
  ownerSummaryTimer ??= setInterval(checkOwnerSummary, 60_000);
}

function stopExpiryReminderScheduler() {
  clearInterval(expiryReminderTimer);
  expiryReminderTimer = null;
  clearInterval(ownerSummaryTimer);
  ownerSummaryTimer = null;
}

// ========================================================
// BACKUP & RESTORE (see backend/backup.js for why a plain copy is not enough)
// ========================================================
const AUTO_BACKUP_PREFIX = "senova-auto";
const AUTO_BACKUP_KEEP = 7;
const AUTO_BACKUP_CHECK_MS = 3 * 60 * 60 * 1000;
let autoBackupTimer = null;

function startAutoBackupScheduler() {
  if (autoBackupTimer) return;
  const run = () => {
    runAutoBackupIfDue();
    void runAutoCloudBackup().catch(() => logger.warn("[Backup] Automatic cloud backup could not be completed."));
  };
  run();
  autoBackupTimer = setInterval(run, AUTO_BACKUP_CHECK_MS);
}

function stopAutoBackupScheduler() {
  clearInterval(autoBackupTimer);
  autoBackupTimer = null;
}

function setSetting(key, value) {
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`).run(key, JSON.stringify(value));
}

function getBackupWorkDir() {
  return path.join(app.getPath("userData"), "tmp");
}

// The passphrase for unattended daily backups is kept encrypted by the OS
// credential store (same mechanism as the database key), never in the database.
function getAutoBackupPassFile() {
  return path.join(app.getPath("userData"), "backup.pass");
}

function readAutoBackupPassphrase() {
  try {
    if (!inspectSafeStorage(safeStorage).osProtected) return null;
    return safeStorage.decryptString(fs.readFileSync(getAutoBackupPassFile()));
  } catch {
    return null;
  }
}

function persistLocalBackupHealth(kind, error = null) {
  try {
    recordBackupHealth(db, {
      kind, verified: !error, verificationFailed: error?.code === backup.VERIFICATION_FAILED,
      actorRole: kind === "manual" ? roleSession.getRole() : undefined,
    });
    broadcastSettings();
  } catch {
    logger.error("[Backup] Could not record backup health.");
  }
}

function runAutoBackupIfDue({ force = false } = {}) {
  if (!db) return { success: false, error: "Database is not open." };
  try {
    const settings = readSettingsObject();
    if (!settings.autoBackupEnabled || !settings.autoBackupFolder) return { success: true, skipped: true };
    const today = localDateStr();
    if (!force && settings.autoBackupLast === today) return { success: true, skipped: true };
    const passphrase = readAutoBackupPassphrase();
    if (!passphrase) throw new Error("The backup passphrase could not be read. Turn automatic backup off and on again.");

    const file = path.join(settings.autoBackupFolder, backup.backupFileName(AUTO_BACKUP_PREFIX));
    backup.createBackupFile(db, file, passphrase, getBackupWorkDir(), databaseKey);
    setSetting("autoBackupLast", today);
    setSetting("autoBackupError", "");
    persistLocalBackupHealth("automatic");
    try {
      backup.pruneBackups(settings.autoBackupFolder, AUTO_BACKUP_PREFIX, AUTO_BACKUP_KEEP);
    } catch {
      logger.warn("[Backup] Could not prune older automatic backups.");
    }
    return { success: true, filePath: file };
  } catch (err) {
    logger.error("[AutoBackup] Failed:", err?.message || err);
    try { setSetting("autoBackupError", err?.message || "Backup failed"); } catch { /* DB unavailable */ }
    persistLocalBackupHealth("automatic", err);
    return { success: false, error: err?.message || "Backup failed" };
  }
}

async function chooseFolder(title) {
  const result = await dialog.showOpenDialog(mainWindow, { title, properties: ["openDirectory", "createDirectory"] });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
}

ipcMain.handle("create-backup", async (_event, payload) => {
  const denied = guardWrite("backup.create");
  if (denied) return { success: false, error: denied.error };
  let attempted = false;
  try {
    backup.checkPassphrase(payload?.passphrase);
    const folder = await chooseFolder("Choose a folder for the backup file");
    if (!folder) return { success: false, canceled: true };
    const afterDialog = guardWrite("backup.create");
    if (afterDialog) return { success: false, error: afterDialog.error };
    if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
    const file = path.join(folder, backup.backupFileName());
    attempted = true;
    backup.createBackupFile(db, file, payload.passphrase, getBackupWorkDir(), databaseKey);
    persistLocalBackupHealth("manual");
    return { success: true, filePath: file };
  } catch (err) {
    if (attempted) persistLocalBackupHealth("manual", err);
    return { success: false, error: err?.message || "Backup failed." };
  }
});

function isAutoCloudBackupEnabled(source) {
  return source.prepare("SELECT value FROM app_state WHERE key = 'cloudBackupEnabled'").pluck().get() === "true";
}

function sameBackupOwner(event, revision, source) {
  return isWindowMainFrame(mainWindow, event) && roleSession.getRole() === "owner"
    && roleRevision === revision && source === db && db?.open && !erasingMember;
}

function requireCloudBackup(access, upload = false) {
  if (!cloudBackupService) throw new Error("Cloud backup is off in this build.");
  const selected = licenseRuntime.backupAccess({ upload });
  if (access && (access.token !== selected.token || access.accountId !== selected.accountId)) {
    throw new Error("The cloud account changed. Try again from Settings.");
  }
  return selected;
}

function cloudBackupAuthorization(access, authorized, upload = false) {
  return () => {
    if (!authorized()) return false;
    try { return Boolean(requireCloudBackup(access, upload)); } catch { return false; }
  };
}

async function runCloudBackup({ source, databaseKey, passphrase, authorized, kind }) {
  if (cloudBackupJob) throw new Error("A cloud backup is already running.");
  cloudBackupJob = true;
  try {
    const access = requireCloudBackup(null, true);
    await cloudBackupService.upload({ db: source, databaseKey, passphrase, token: access.token,
      authorized: cloudBackupAuthorization(access, authorized, true) });
    if (source === db && source.open && !restoringDatabase) {
      recordBackupHealth(source, { cloud: true, kind, verified: true });
      broadcastSettings();
    }
  } catch (error) {
    if (source === db && source.open && !restoringDatabase && authorized()) {
      recordBackupHealth(source, { cloud: true, kind, verified: false, verificationFailed: error.code === backup.VERIFICATION_FAILED });
      broadcastSettings();
    }
    throw error;
  } finally {
    cloudBackupJob = false;
  }
}

async function runAutoCloudBackup() {
  const source = db;
  if (!cloudBackupService || !source?.open || restoringDatabase || erasingMember
    || cloudBackupJob || !isAutoCloudBackupEnabled(source)) return;
  const status = readBackupHealth(source, "cloudBackupHealth");
  if (status?.result === "verified" && localDateStr(new Date(status.verifiedAt)) === localDateStr()) return;
  const passphrase = readAutoBackupPassphrase();
  if (!passphrase) {
    recordBackupHealth(source, { cloud: true, kind: "automatic", verified: false });
    broadcastSettings();
    return;
  }
  await runCloudBackup({ source, databaseKey, passphrase, kind: "automatic",
    authorized: () => source === db && source.open && !restoringDatabase && !erasingMember && isAutoCloudBackupEnabled(source) });
}

ipcMain.handle("list-cloud-backups", async (event) => {
  const denied = guardWrite("backup.restore");
  if (denied) return { success: false, error: denied.error };
  const source = db;
  const revision = roleRevision;
  try {
    if (!sameBackupOwner(event, revision, source) || restoringDatabase) throw new Error("Open cloud backups from Settings as Owner.");
    const access = requireCloudBackup();
    const authorized = cloudBackupAuthorization(access, () => sameBackupOwner(event, revision, source) && !restoringDatabase);
    return { success: true, data: await cloudBackupService.list({ token: access.token, authorized }) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("upload-cloud-backup", async (event, passphrase) => {
  const denied = guardWrite("backup.cloudUpload");
  if (denied) return { success: false, error: denied.error };
  const source = db;
  const revision = roleRevision;
  const authorized = () => sameBackupOwner(event, revision, source) && !restoringDatabase;
  try {
    if (!authorized()) throw new Error("Open cloud backups from Settings as Owner.");
    backup.checkPassphrase(passphrase);
    await runCloudBackup({ source, databaseKey, passphrase, authorized, kind: "manual" });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("configure-cloud-backup", (event, enabled) => {
  const denied = guardWrite("backup.configure");
  if (denied) return { success: false, error: denied.error };
  try {
    if (typeof enabled !== "boolean" || !sameBackupOwner(event, roleRevision, db) || restoringDatabase) {
      throw new Error("Open cloud backups from Settings as Owner.");
    }
    if (enabled) {
      requireCloudBackup(null, true);
      if (!readSettingsObject().autoBackupEnabled || !readAutoBackupPassphrase()) {
        throw new Error("Turn on automatic local backup with a protected passphrase first.");
      }
    }
    db.prepare("INSERT OR REPLACE INTO app_state VALUES ('cloudBackupEnabled', ?)").run(String(enabled));
    broadcastSettings();
    if (enabled) void runAutoCloudBackup().catch(() => logger.warn("[Backup] Automatic cloud backup could not be completed."));
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

async function chooseBackupFile(title) {
  const picked = await dialog.showOpenDialog(mainWindow, {
    title, properties: ["openFile"],
    filters: [{ name: "SENOVA backup", extensions: ["senovabackup"] }, { name: "All files", extensions: ["*"] }],
  });
  return picked.canceled || !picked.filePaths[0] ? null : picked.filePaths[0];
}

ipcMain.handle("test-backup-recovery", async (_event, payload) => {
  const denied = guardWrite("backup.restore");
  if (denied) return { success: false, error: denied.error };
  try {
    backup.checkPassphrase(payload?.passphrase);
    const file = await chooseBackupFile("Choose a backup to test");
    if (!file) return { success: false, canceled: true };
    const afterDialog = guardWrite("backup.restore");
    if (afterDialog) return { success: false, error: afterDialog.error };
    return { success: true, data: backup.testBackupRecovery(file, payload.passphrase, getBackupWorkDir()) };
  } catch (err) {
    return { success: false, error: err.message || "The backup could not be read." };
  }
});

async function stopWhatsAppForRestore() {
  clearTimeout(waWatchdog);
  waWatchdog = null;
  const client = whatsappClient;
  whatsappClient = null;
  whatsappStatus = "DISCONNECTED";
  latestQrToken = null;
  if (client) {
    client.removeAllListeners();
    await client.destroy();
  }
}

// An expired license must still allow the Owner to recover data.
ipcMain.handle("restore-backup", async (event, payload) => {
  const denied = guardWrite("backup.restore");
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
  const source = db;
  const revision = roleRevision;
  if (!sameBackupOwner(event, revision, source)) return { success: false, error: "Open recovery from Settings as Owner." };
  restoringDatabase = true;
  const dbPath = path.join(app.getPath("userData"), "gym.db");
  let restoredPath;
  let downloaded;
  let paused = false;
  let swapped = false;
  try {
    const undo = payload?.undoImport ? latestImportUndo : null;
    if (payload?.undoImport) {
      if (!undo || payload.undoImport !== path.basename(undo.snapshotPath)) {
        return { success: false, error: "This import is no longer available to undo." };
      }
      restoredPath = stageImportUndo(db, undo, app.getPath("userData"));
    } else if (payload?.cloudBackupId !== undefined) {
      backup.checkPassphrase(payload.passphrase);
      const access = requireCloudBackup();
      const authorized = cloudBackupAuthorization(access, () => sameBackupOwner(event, revision, source));
      downloaded = await cloudBackupService.download({ id: payload.cloudBackupId, token: access.token,
        authorized, passphrase: payload.passphrase });
      restoredPath = backup.prepareRestore(downloaded.file, payload.passphrase, databaseKey, app.getPath("userData"), { requireV2: true });
    } else {
      const file = await chooseBackupFile("Choose a SENOVA backup file");
      if (!file) return { success: false, canceled: true };
      const afterDialog = guardWrite("backup.restore");
      if (afterDialog) return { success: false, error: afterDialog.error };
      restoredPath = backup.prepareRestore(file, String(payload?.passphrase ?? ""), databaseKey, app.getPath("userData"));
    }
    paused = true;
    await quiesceRestoreWriters({
      stopReminders: stopExpiryReminderScheduler,
      stopAutoBackup: stopAutoBackupScheduler,
      pauseOutbound: outboundQueue.pause,
      stopWhatsApp: stopWhatsAppForRestore,
    });
    const afterPause = guardWrite("backup.restore");
    if (afterPause) return { success: false, error: afterPause.error };
    if (!sameBackupOwner(event, revision, source)) return { success: false, error: "Unlock again as Owner and restart recovery." };
    if (undo) assertImportUndo(db, undo);
    finalizeRestoreCandidate({ liveDb: db, restoredPath, databaseKey, actorRole: roleSession.getRole() });
    snapshotBeforeMigration(db, getDbBackupDir(), "pre-restore");
    if (db.pragma("wal_checkpoint(TRUNCATE)")[0]?.busy) throw new Error("The database is busy. Try the restore again.");
    if (undo) assertImportUndo(db, undo);
    db.close();
    const oldCopy = backup.swapInRestoredDatabase(dbPath, restoredPath);
    swapped = true;
    latestImportUndo = null;
    logger.info("[Restore] Previous database kept as:", oldCopy);
    return { success: true, previousCopy: oldCopy };
  } catch (err) {
    if (!db.open) {
      try {
        const reopened = openEncryptedDatabase(dbPath, { backupDir: getDbBackupDir() });
        ({ db, key: databaseKey } = reopened);
      } catch (reopenError) {
        showDatabaseStartupError(reopenError);
        app.exit(1);
      }
    }
    return { success: false, error: err?.message || "Restore failed." };
  } finally {
    try { downloaded?.cleanup(); } catch { logger.warn("[Restore] Could not remove the downloaded encrypted backup."); }
    if (restoredPath && !swapped) {
      try { fs.rmSync(restoredPath, { force: true }); } catch (err) { logger.warn("[Restore] Could not remove the staged database:", err.message); }
    }
    if (swapped) {
      // Electron may deliver queued IPC while its windows close.
      roleSession.lock();
      app.relaunch();
      app.exit(0);
    } else {
      restoringDatabase = false;
      if (paused && db.open) {
        outboundQueue.resume();
        startAutoBackupScheduler();
        initWhatsApp();
      }
    }
  }
});

ipcMain.handle("configure-auto-backup", async (_event, payload) => {
  const denied = guardWrite("backup.configure");
  if (denied) return { success: false, error: denied.error };
  try {
    if (!payload?.enabled) {
      setSetting("autoBackupEnabled", false);
      db.prepare("DELETE FROM app_state WHERE key = 'cloudBackupEnabled'").run();
      fs.rmSync(getAutoBackupPassFile(), { force: true });
      broadcastSettings();
      return { success: true };
    }
    if (!inspectSafeStorage(safeStorage).osProtected) {
      return { success: false, error: "Automatic backup needs the operating system’s credential store. You can still create a manual backup." };
    }
    backup.checkPassphrase(payload.passphrase);
    const folder = await chooseFolder("Choose a folder for automatic daily backups");
    if (!folder) return { success: false, canceled: true };
    const afterDialog = guardWrite("backup.configure");
    if (afterDialog) return { success: false, error: afterDialog.error };
    if (!inspectSafeStorage(safeStorage).osProtected || restoringDatabase || erasingMember) {
      return { success: false, error: "Automatic backup could not be configured. Try again when protected storage and the database are available." };
    }
    fs.writeFileSync(getAutoBackupPassFile(), safeStorage.encryptString(payload.passphrase));
    setSetting("autoBackupFolder", folder);
    setSetting("autoBackupEnabled", true);
    return runAutoBackupIfDue({ force: true });
  } catch (err) {
    return { success: false, error: err?.message || "Could not turn on automatic backup." };
  }
});

// ========================================================
// REPORTS MODULE IPC HANDLERS (Sprint 5A)
// ========================================================

// REPORT SUMMARY CARDS (Sprint 5B)
ipcMain.on("get-report-summary", (event) => {
  if (denyLockedRead(event, "get-report-summary-response")) return;
  const today = localDateStr();
  const future7Date = addDays(today, 7);

  try {
    // Revenue comes from the payment ledger; pending is each member's current balance.
    const revenueRow = { totalRevenue: ledger.totalRevenue(db), totalPending: ledger.totalPending(db) };
    const active = db.prepare("SELECT status, expiryDate FROM members").all()
      .filter((member) => memberStatus(member, today) === "Active");
    const expiring = active.filter(({ expiryDate }) => expiryDate >= today && expiryDate <= future7Date);
    const attendanceRow = db
      .prepare(`SELECT COUNT(*) as count FROM attendance WHERE date = ?`)
      .get(today);

    event.reply("get-report-summary-response", {
      success: true,
      data: {
        totalRevenue: Math.round(revenueRow.totalRevenue),
        totalPending: Math.round(revenueRow.totalPending),
        activeMembers: active.length,
        expiringMembers: expiring.length,
        todayAttendance: attendanceRow.count,
      },
    });
  } catch (err) {
    event.reply("get-report-summary-response", { success: false, error: err.message });
  }
});

async function renderPdf(htmlContent) {
  const pdfWindow = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, javascript: false } });
  try {
    await pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);
    return await pdfWindow.webContents.printToPDF({ printBackground: true, landscape: false, pageSize: "A4" });
  } finally {
    if (!pdfWindow.isDestroyed()) pdfWindow.close();
  }
}

ipcMain.handle("save-backup-recovery-sheet", async (event, gymLabel) => {
  const denied = guardWrite("report.exportPdf");
  if (denied) return { success: false, error: denied.error };
  const source = db;
  const revision = roleRevision;
  const authorized = () => sameBackupOwner(event, revision, source) && !restoringDatabase;
  if (!authorized()) return { success: false, error: "Open recovery as Owner." };
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save backup recovery sheet", defaultPath: "SENOVA-backup-recovery.pdf",
      filters: [{ name: "PDF files", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) return { success: false, canceled: true };
    if (!authorized()) throw new Error("Unlock as Owner and try saving again.");
    const config = readSettingsObject();
    const content = await renderPdf(recoverySheetHtml({
      gymName: config.gymName || (typeof gymLabel === "string" ? gymLabel.trim().slice(0, 120) : ""),
      folder: config.autoBackupFolder, appVersion: app.getVersion(),
    }));
    if (!authorized()) throw new Error("Unlock as Owner and try saving again.");
    writeDocumentExport(result.filePath, content, app.getPath("userData"));
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message || "Could not save the recovery sheet." };
  }
});

ipcMain.handle("get-member-activity", (event, memberId) => {
  if (!isWindowMainFrame(mainWindow, event) || !roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, data: readMemberActivity(db, memberId) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("get-member-progress", (_event, payload) => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, data: readMemberProgress(db, payload?.memberId, payload?.month) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle("add-member-measurement", (_event, payload) => {
  const denied = guardWrite("measurement.add");
  if (denied) return { success: false, error: denied.error };
  if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
  try {
    return { success: true, id: recordMeasurement(db, payload, localDateStr()) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle("save-progress-card", async (_event, payload) => {
  const denied = guardWrite("member.export");
  if (denied) return { success: false, error: denied.error };
  try {
    const { memberId, month } = payload || {};
    if (!Number.isSafeInteger(memberId) || memberId < 1 || typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return { success: false, error: "Choose a valid member and month." };
    }
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Save monthly progress card",
      defaultPath: `member-${memberId}-progress-${month}.pdf`,
      filters: [{ name: "PDF files", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { success: false, canceled: true };
    const afterDialog = guardWrite("member.export");
    if (afterDialog) return { success: false, error: afterDialog.error };
    if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
    const data = readMemberProgress(db, memberId, month);
    if (!data.measurements.length) return { success: false, error: "There are no measurements for this month." };
    const content = await renderPdf(progressCardHtml(data));
    const beforeWrite = guardWrite("member.export");
    if (beforeWrite) return { success: false, error: beforeWrite.error };
    if (restoringDatabase || erasingMember) return { success: false, error: "Wait for the current data operation to finish." };
    readMemberProgress(db, memberId, month); // a member erased while rendering must not be exported
    writeDocumentExport(filePath, content, app.getPath("userData"));
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || "Could not save the progress card." };
  }
});

ipcMain.handle("save-payment-receipt", async (_event, no) => {
  const denied = guardWrite("receipt.export");
  if (denied) return { success: false, error: denied.error };
  if (!Number.isSafeInteger(no) || no < 1) return { success: false, error: "Choose a valid receipt." };
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Save payment receipt",
      defaultPath: `receipt-${no}.pdf`,
      filters: [{ name: "PDF files", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { success: false, canceled: true };
    const afterDialog = guardWrite("receipt.export");
    if (afterDialog) return { success: false, error: afterDialog.error };
    if (restoringDatabase) return { success: false, error: "Wait for the database restore to finish." };
    const receipt = readReceipt(db, no);
    if (!receipt) return { success: false, error: "Receipt not found." };
    const content = await renderPdf(receiptHtml(receipt, readSettingsObject().gymName || "LiftRoster"));
    const beforeWrite = guardWrite("receipt.export");
    if (beforeWrite) return { success: false, error: beforeWrite.error };
    if (restoringDatabase || receipt.memberName !== readReceipt(db, no)?.memberName) {
      return { success: false, error: "The receipt changed. Open it again to save the current version." };
    }
    writeDocumentExport(filePath, content, app.getPath("userData"));
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || "Could not save the receipt." };
  }
});


const { dietService, dietHtml } = require("./backend/diet/service");
const { assets: loadDietAssets } = require("./backend/diet/catalog");
let dietAssets;
try { dietAssets = loadDietAssets(app.isPackaged, {}); }
catch { dietAssets = null; }
function staffDietExportEnabled(){
  return db?.open&&db.prepare("SELECT value FROM app_state WHERE key='dietStaffPdfExport'").pluck().get()==="true";
}
async function dietRequest(event, operation, payload) {
  const source = db, session = roleRevision;
  const authorized = () => db === source && db?.open && session === roleRevision
    && roleSession.getRole() && isWindowMainFrame(mainWindow,event) && !restoringDatabase && !erasingMember;
  if (!authorized()) return { success:false,error:LOCKED_MESSAGE };
  if (operation === "status") return {success:true,data:{enabled:Boolean(dietAssets),preview:!dietAssets,staffExport:staffDietExportEnabled()}};
  if(operation==="export-permission")return {success:true,data:{enabled:staffDietExportEnabled()}};
  if(operation==="set-export-permission"){
    if(typeof payload?.enabled!=="boolean")return {success:false,error:"INVALID_INPUT"};
    db.transaction(()=>{db.prepare("INSERT OR REPLACE INTO app_state(key,value) VALUES ('dietStaffPdfExport',?)").run(String(payload.enabled));require("./backend/audit").appendAudit(db,{action:"diet.staffPdfPermission",actorRole:"owner",after:{enabled:payload.enabled}});})();
    return {success:true,data:{enabled:payload.enabled}};
  }
  const currentActor=()=>({...roleSession.getActor(),session:dietProcessSession+":"+String(session)});
  const context=()=>({actor:currentActor(),staffExport:roleSession.getRole()==="staff"&&!isReadOnly()&&staffDietExportEnabled()});
  if(!dietAssets)return {success:false,error:"DISABLED"};
  let computedSchedule;
  const read = () => dietService(db,dietAssets,operation,payload,roleSession.getRole(),localDateStr(),computedSchedule,context());
  try {
    if(operation==="batch")return {success:true,data:require("./backend/diet/fastIntake").batchRows(db,currentActor(),localDateStr())};
    if(operation==="bulk"){
      if(payload?.confirm!==true||!Array.isArray(payload.items)||!payload.items.length||payload.items.length>100)throw Error("INVALID_INPUT");
      const data=db.transaction(()=>payload.items.map(item=>dietService(db,dietAssets,"finalize",{...item,confirm:true},roleSession.getRole(),localDateStr(),undefined,context()))).immediate();
      return {success:true,data};
    }
    if (operation === "generate") {
      const draft = dietService(db,dietAssets,"read",{memberId:payload.memberId,revision:payload.revision},roleSession.getRole(),localDateStr(),undefined,context());
      if (draft.state !== "draft" || draft.version !== payload.version || payload.confirm !== true) throw new Error("STALE_REVISION");
      if(payload.regenerate===true&&draft.intake.preferences)draft.intake.preferences.variant=(draft.intake.preferences.variant??0)+1;
      computedSchedule = await require("./backend/diet/rotationWorker").runRotation({
        intake:draft.intake,policy:dietAssets.policy,foods:require("./backend/diet/prices").regionalFoods(dietAssets.foods,draft.intake.region,draft.start,dietAssets.policy.priceDays),start:draft.start
      });
      if (!authorized() || guardWrite("diet.generate")) throw new Error("STALE_REVISION");
    }
    const data = read();
    if (operation !== "export") return {success:true,data};
    const saved = await dialog.showSaveDialog(mainWindow,{title:"Save diet plan outside the app",defaultPath:"diet-plan.pdf",filters:[{name:"PDF",extensions:["pdf"]}]});
    if (saved.canceled || !saved.filePath) return {success:false,canceled:true,error:"CANCELED"};
    if (!authorized() || guardWrite("diet.export")) return {success:false,error:LOCKED_MESSAGE};
    const pdf = await renderPdf(dietHtml(read()));
    if (!authorized() || guardWrite("diet.export")) return {success:false,error:LOCKED_MESSAGE};
    const final=read();
    db.transaction(()=>{
      require("./backend/diet/fastIntake").recordPdfExport(db,final,currentActor(),payload.translationOverride,new Date().toISOString());
      writeDocumentExport(saved.filePath,pdf,app.getPath("userData"));
    })();
    return {success:true,data:{revision:payload.revision}};
  } catch (err) {
    const allowed = ["EXCLUSION_UNKNOWN","BUSY","INVALID_INPUT","DISABLED","NOT_FOUND","CONSENT_STALE","CONSENT_REQUIRED","REFERRAL_REQUIRED","OUTSIDE_POLICY","DRAFT_EXISTS","ASSETS_CHANGED","INVALID_STATE","IDEMPOTENCY_CONFLICT","STALE_REVISION","SCREENING_EXPIRED","UNSAFE_INGREDIENT","PLAN_INVALID","PORTION_LIMIT","PROTEIN_GAP","NO_FIT","VARIETY_UNAVAILABLE","CATALOG_TOO_SMALL","MEASUREMENT_INCOMPLETE","MEASUREMENT_YIELD","MEASUREMENT_SOURCE","MEASUREMENT_OIL","SYNTHETIC_BLOCKED","REVIEW_REQUIRED","TRANSLATION_REVIEW_REQUIRED","SEARCH_LIMIT","PRICE_UNKNOWN"];
    const code = allowed.includes(err.message) ? err.message : "DIET_OPERATION_FAILED";
    return {success:false,error:code,code};
  }
}

ipcMain.handle("diet-status", (event, payload) => {
  return dietRequest(event,"status",payload);
});


ipcMain.handle("diet-save-checkpoint", (event,payload) => {
  const denied = guardWrite("diet.checkpoint");
  if (denied) return {success:false,error:denied.error};
  return dietRequest(event,"checkpoint",payload);
});
ipcMain.handle("diet-mark-review", (event,payload) => {
  const denied = guardWrite("diet.review");
  if (denied) return {success:false,error:denied.error};
  return dietRequest(event,"review",payload);
});
ipcMain.handle("diet-batch", event => {
  return dietRequest(event,"batch");
});
ipcMain.handle("diet-bulk-approve", (event,payload) => {
  const denied = guardWrite("diet.finalize");
  if (denied) return {success:false,error:denied.error};
  return dietRequest(event,"bulk",payload);
});
ipcMain.handle("diet-get-export-permission", event => {
  return dietRequest(event,"export-permission");
});
ipcMain.handle("diet-set-export-permission", (event,payload) => {
  const denied = guardWrite("diet.settings");
  if (denied) return {success:false,error:denied.error};
  return dietRequest(event,"set-export-permission",payload);
});

ipcMain.handle("diet-get-progress", (event, payload) => {
  return dietRequest(event,"progress",payload);
});

ipcMain.handle("diet-save-progress", (event, payload) => {
  const denied = guardWrite("diet.progress");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"save-progress",payload);
});

ipcMain.handle("diet-add-label", (event, payload) => {
  const denied = guardWrite("diet.label");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"add-label",payload);
});

ipcMain.handle("diet-add-recipe", (event, payload) => {
  const denied = guardWrite("diet.recipe");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"add-recipe",payload);
});

ipcMain.handle("diet-pick-supplement", (event, payload) => {
  const denied = guardWrite("diet.pickSupplement");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"pick-supplement",payload);
});

ipcMain.handle("diet-get-workspace", (event, payload) => {
  return dietRequest(event,"workspace",payload);
});

ipcMain.handle("diet-get-revision", (event, payload) => {
  return dietRequest(event,"read",payload);
});

ipcMain.handle("diet-find-catalog-items", (event, payload) => {
  return dietRequest(event,"catalog",payload);
});

ipcMain.handle("diet-calculate-targets", (event, payload) => {
  const denied = guardWrite("diet.calculate");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"calculate",payload);
});

ipcMain.handle("diet-set-consent", (event, payload) => {
  const denied = guardWrite("diet.grant");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"grant",payload);
});

ipcMain.handle("diet-withdraw-consent", (event, payload) => {
  const denied = guardWrite("diet.withdraw");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"withdraw",payload);
});

ipcMain.handle("diet-start-draft", (event, payload) => {
  const denied = guardWrite("diet.start");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"start",payload);
});

ipcMain.handle("diet-save-draft", (event, payload) => {
  const denied = guardWrite("diet.save");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"save",payload);
});

ipcMain.handle("diet-close-draft", (event, payload) => {
  const denied = guardWrite("diet.close");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"close",payload);
});

ipcMain.handle("diet-finalize", (event, payload) => {
  const denied = guardWrite("diet.finalize");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"finalize",payload);
});

ipcMain.handle("diet-generate-rotation", (event, payload) => {
  const denied = guardWrite("diet.generate");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"generate",payload);
});

ipcMain.handle("diet-preview-swaps", (event, payload) => {
  const denied = guardWrite("diet.preview");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"swaps",payload);
});

ipcMain.handle("diet-apply-swap", (event, payload) => {
  const denied = guardWrite("diet.swap");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"swap",payload);
});

ipcMain.handle("diet-add-supplement", (event, payload) => {
  const denied = guardWrite("diet.supplement");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"supplement",payload);
});

ipcMain.handle("diet-export-pdf", (event, payload) => {
  const denied = guardWrite("diet.export");
  if (denied) return { success:false,error:denied.error };
  return dietRequest(event,"export",payload);
});

ipcMain.handle("export-member-data", async (_event, payload) => {
  const denied = guardWrite("member.export");
  if (denied) return { success: false, error: denied.error };
  const source = db, revision = roleRevision;
  const valid = () => source === db && db?.open && revision === roleRevision && isWindowMainFrame(mainWindow,_event) && !restoringDatabase && !erasingMember;
  if (!valid()) return {success:false,error:LOCKED_MESSAGE};
  const { memberId, format } = payload || {};
  if (!["json", "pdf"].includes(format) || !Number.isSafeInteger(memberId) || memberId < 1) {
    return { success: false, error: "Choose a member and a JSON or PDF export." };
  }
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Export Member Data",
      defaultPath: `member-${memberId}.${format}`,
      filters: [{ name: `${format.toUpperCase()} files`, extensions: [format] }],
    });
    if (canceled || !filePath) return { success: false, canceled: true };
    const afterDialog = guardWrite("member.export");
    if (afterDialog) return { success: false, error: afterDialog.error };
    if (!valid()) return { success: false, error: "Wait for the current data operation to finish." };
    const data = readMemberExport(db, memberId);
    const content = format === "json" ? JSON.stringify(data, null, 2) : await renderPdf(memberExportHtml(data));
    const beforeWrite = guardWrite("member.export");
    if (beforeWrite) return { success: false, error: beforeWrite.error };
    if (!valid()) return { success: false, error: "Wait for the current data operation to finish." };
    if (!db.prepare("SELECT id FROM members WHERE id = ?").get(memberId)) {
      return { success: false, error: "Member not found." };
    }
    writeDocumentExport(filePath, content, app.getPath("userData"));
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || "Could not export member data." };
  }
});

// PDF export uses Electron's built-in printToPDF in an isolated hidden window.
ipcMain.on("export-report-pdf", async (event, payload) => {
  const denied = guardWrite("report.exportPdf");
  if (denied) return event.reply("export-report-pdf-response", { success: false, error: denied.error });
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
    const afterDialog = guardWrite("report.exportPdf");
    if (afterDialog) return event.reply("export-report-pdf-response", { success: false, error: afterDialog.error });

    // Build HTML content for PDF
    const summaryHtml = summaryCards && summaryCards.length > 0
      ? `<div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap;">${summaryCards.map(c => `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:8px 14px;flex:1;min-width:120px;"><span style="display:block;font-size:9px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">${escapeHtml(c.label)}</span><span style="display:block;font-size:14px;font-weight:900;color:#0f172a;margin-top:2px;">${escapeHtml(c.value)}</span></div>`).join("")}</div>`
      : "";

    const tableHtml = rows.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin-top:8px;">
          <thead><tr>${headers.map(h => `<th style="background:#f1f5f9;border:1px solid #e2e8f0;padding:6px 10px;text-align:left;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#475569;">${escapeHtml(h)}</th>`).join("")}</tr></thead>
          <tbody>${rows.map((row, i) => `<tr style="background:${i % 2 === 0 ? "#fff" : "#f8fafc"}">${row.map(cell => `<td style="border:1px solid #e2e8f0;padding:5px 10px;font-size:10px;color:#334155;">${escapeHtml(cell ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>`
      : `<p style="text-align:center;color:#94a3b8;padding:32px;font-size:12px;">No data available.</p>`;

    const htmlContent = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:'Segoe UI',Arial,sans-serif;padding:24px;color:#1e293b;font-size:11px;}</style></head><body>
      <div style="text-align:center;margin-bottom:16px;border-bottom:2px solid #e2e8f0;padding-bottom:12px;">
        <h1 style="font-size:18px;font-weight:900;color:#0f172a;">${escapeHtml(title)}</h1>
        ${subtitle ? `<p style="font-size:10px;color:#64748b;margin-top:4px;">${escapeHtml(subtitle)}</p>` : ""}
        <p style="font-size:10px;color:#64748b;margin-top:4px;">Generated: ${new Date().toLocaleString()}</p>
      </div>
      ${summaryHtml}${tableHtml}
      <div style="margin-top:16px;text-align:center;font-size:9px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px;">LiftRoster by SENOVA Digital Labs</div>
    </body></html>`;

    const pdfBuffer = await renderPdf(htmlContent);
    const beforeWrite = guardWrite("report.exportPdf");
    if (beforeWrite) return event.reply("export-report-pdf-response", { success: false, error: beforeWrite.error });
    writeDocumentExport(result.filePath, pdfBuffer, app.getPath("userData"));
    event.reply("export-report-pdf-response", { success: true, filePath: result.filePath });
  } catch (err) {
    event.reply("export-report-pdf-response", { success: false, error: err.message });
  }
});

ipcMain.handle("get-churn-radar", () => {
  if (!roleSession.getRole()) return { success: false, error: LOCKED_MESSAGE };
  try {
    return { success: true, data: readChurnRadar(db, localDateStr()) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.on("get-report-pending-payments", (event, filters) => {
  if (denyLockedRead(event, "get-report-pending-payments-response")) return;
  const params = [];
  let whereClause = `WHERE CAST(amountPending AS REAL) > 0`;

  if (filters && filters.plan) { whereClause += ` AND plan = ?`; params.push(filters.plan); }
  if (filters && filters.trainer) { whereClause += ` AND assignedTrainerId = ?`; params.push(filters.trainer); }
  try {
    const today = localDateStr();
    const rows = db
      .prepare(
        `SELECT id, name, phone, plan, amountPaid, amountPending, expiryDate, status, assignedTrainerId, remindersEnabled
         FROM members ${whereClause} ORDER BY CAST(amountPending AS REAL) DESC`,
      )
      .all(...params)
      .map((member) => ({ ...member, status: memberStatus(member, today), age: duesAge(member.expiryDate, today) }))
      .filter((member) => !filters?.status || member.status === filters.status);
    const todayCollection = readDailyClosing(db, today);
    const selectedDate = filters?.closingDate || today;
    const closing = selectedDate === today ? todayCollection : readDailyClosing(db, selectedDate);
    event.reply("get-report-pending-payments-response", { success: true, data: rows, todayCollection, closing });
  } catch (err) {
    event.reply("get-report-pending-payments-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-expiring-members", (event, payload) => {
  if (denyLockedRead(event, "get-report-expiring-members-response")) return;
  // Backward compatible: payload can be a number (days) or an object {days, plan, trainer}
  let days = 7, plan = null, trainer = null;
  if (typeof payload === "number") {
    days = payload;
  } else if (payload && typeof payload === "object") {
    days = payload.days || 7;
    plan = payload.plan || null;
    trainer = payload.trainer || null;
  }

  const today = localDateStr();
  const futureDate = addDays(today, Number(days) || 7);

  const params = [today, futureDate];
  let whereClause = `WHERE expiryDate >= ? AND expiryDate <= ?`;

  if (plan) { whereClause += ` AND plan = ?`; params.push(plan); }
  if (trainer) { whereClause += ` AND assignedTrainerId = ?`; params.push(trainer); }

  try {
    const rows = db
      .prepare(
        `SELECT id, name, phone, plan, expiryDate, status, assignedTrainerId FROM members ${whereClause} ORDER BY expiryDate ASC`,
      )
      .all(...params)
      .filter((member) => memberStatus(member, today) === "Active")
      .map((member) => ({ ...member, status: "Active" }));
    event.reply("get-report-expiring-members-response", { success: true, data: rows });
  } catch (err) {
    event.reply("get-report-expiring-members-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-attendance-range", (event, payload) => {
  if (denyLockedRead(event, "get-report-attendance-range-response")) return;
  try {
    event.reply("get-report-attendance-range-response", { success: true, ...readAttendancePage(db, payload) });
  } catch (error) {
    event.reply("get-report-attendance-range-response", { success: false, error: error.message });
  }
});

ipcMain.handle("get-attendance-export", (event, range) => {
  const denied = guardWrite("report.exportCsv");
  if (denied) return { success: false, error: denied.error };
  if (!isWindowMainFrame(mainWindow, event) || restoringDatabase) return { success: false, error: "Open the attendance report as Owner." };
  try {
    return { success: true, rows: readAttendanceExport(db, range) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.on("get-report-revenue-summary", (event, filters) => {
  if (denyLockedRead(event, "get-report-revenue-summary-response")) return;
  try {
    event.reply("get-report-revenue-summary-response", { success: true, data: ledger.revenueByPlan(db, filters) });
  } catch (err) {
    event.reply("get-report-revenue-summary-response", { success: false, error: err.message });
  }
});

ipcMain.on("get-report-member-growth", (event, filters) => {
  if (denyLockedRead(event, "get-report-member-growth-response")) return;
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
  if (denyLockedRead(event, "get-report-trainer-load-response")) return;
  try {
    const trainers = db.prepare(`SELECT * FROM trainers ORDER BY id DESC`).all();
    const today = localDateStr();
    const members = db.prepare("SELECT assignedTrainerId, status, expiryDate FROM members WHERE assignedTrainerId != 'None'").all();
    const countMap = new Map();
    for (const member of members) {
      if (memberStatus(member, today) === "Active") {
        const id = String(member.assignedTrainerId);
        countMap.set(id, (countMap.get(id) || 0) + 1);
      }
    }
    const result = trainers.map((t) => ({
      id: t.id,
      name: t.name,
      specialization: t.specialization,
      phone: t.phone,
      activeClients: countMap.get(String(t.id)) || 0,
    }));
    event.reply("get-report-trainer-load-response", { success: true, data: result });
  } catch (err) {
    event.reply("get-report-trainer-load-response", { success: false, error: err.message });
  }
});

ipcMain.on("export-report-csv", async (event, payload) => {
  const denied = guardWrite("report.exportCsv");
  if (denied) return event.reply("export-report-csv-response", { success: false, error: denied.error });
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
    const afterDialog = guardWrite("report.exportCsv");
    if (afterDialog) return event.reply("export-report-csv-response", { success: false, error: afterDialog.error });
    const escapeCsv = (val) => {
      const str = String(val == null ? "" : val);
      if (str.includes(",") || str.includes('"') || str.includes("\n")) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };
    const csvLines = [headers.map(escapeCsv).join(",")];
    rows.forEach((row) => { csvLines.push(row.map(escapeCsv).join(",")); });
    writeDocumentExport(result.filePath, "\uFEFF" + csvLines.join("\n"), app.getPath("userData"));
    event.reply("export-report-csv-response", { success: true, filePath: result.filePath });
  } catch (err) {
    event.reply("export-report-csv-response", { success: false, error: err.message });
  }
});

let captureShutdownFinished = false;
app.on("before-quit", (event) => {
  if (captureShutdownFinished) return;
  event.preventDefault();
  void cameraServer.stopAllSessions().finally(() => {
    captureShutdownFinished = true;
    app.quit();
  });
});

app.on("window-all-closed", () => {
  if (process.platform === "darwin") void cameraServer.stopAllSessions();
  if (whatsappClient) {
    whatsappClient.destroy().catch(() => {});
    whatsappClient = null;
  }
  if (process.platform !== "darwin") app.quit();
});
