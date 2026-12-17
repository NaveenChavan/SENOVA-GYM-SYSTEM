const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");

const { createWriteGuard, READ_ONLY_MESSAGE } = require("../backend/guard.js");
const { GUARDED_CHANNELS, UNGUARDED_CHANNELS } = require("../backend/writeChannels.js");
const { splitHandlers, analyzeIpcSource } = require("../scripts/check-ipc-guards.js");

const GUARDED_FIXTURE = { "write-thing": "thing.write" };

function analyze(source, guarded = GUARDED_FIXTURE, unguarded = []) {
  return analyzeIpcSource(source, { guarded, unguarded });
}

function readMainSource() {
  return fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
}

function loadHandler(code, context) {
  const closureEnd = code.indexOf("\n});");
  assert.ok(closureEnd > 0);
  let handler;
  const register = (_channel, callback) => { handler = callback; };
  vm.runInNewContext(code.slice(0, closureEnd + 4), { ...context, ipcMain: { handle: register, on: register } });
  return handler;
}

test("write guard refuses a write in read-only mode and allows it otherwise", () => {
  const blocked = createWriteGuard({ isReadOnly: () => true });
  const denied = blocked("member.add");
  assert.equal(denied.error, READ_ONLY_MESSAGE);
  assert.equal(denied.action, "member.add");

  const allowed = createWriteGuard({ isReadOnly: () => false });
  assert.equal(allowed("member.add"), null);
});

test("write guard requires an action and a read-only predicate", () => {
  assert.throws(() => createWriteGuard({}), /isReadOnly/i);
  const allow = createWriteGuard({ isReadOnly: () => false });
  assert.throws(() => allow(), /action/i);
  assert.throws(() => allow(""), /action/i);
});

test("read-only permits recovery by Owner and door operations by Staff, while a locked session cannot write", () => {
  let role = "owner";
  const guard = createWriteGuard({ getRole: () => role, isReadOnly: () => true });
  for (const action of ["backup.create", "backup.restore", "license.activate", "report.exportCsv"]) assert.equal(guard(action), null);
  assert.equal(guard("member.delete").error, READ_ONLY_MESSAGE);
  role = "staff";
  assert.equal(guard("attendance.mark"), null);
  assert.equal(guard("member.faceDescriptor"), null);
  assert.match(guard("backup.restore").error, /owner/i);
  role = null;
  assert.match(guard("attendance.mark").error, /unlock/i);
  assert.equal(guard("session.unlock"), null);
});

test("real main-process IPC handlers reject Staff for every Owner-only channel", async () => {
  const source = readMainSource();
  const handlers = new Map(splitHandlers(source).map(({ channel, code }) => [channel, code]));
  const guardWrite = createWriteGuard({ getRole: () => "staff", isReadOnly: () => false });
  const ownerChannels = ["delete-member", "correct-collected", "correct-pending", "restore-backup", "create-backup",
    "save-settings", "configure-auto-backup", "activate-license", "relink-whatsapp", "export-report-pdf", "export-report-csv", "set-staff-pin", "export-member-data", "erase-member", "create-trainer-membership",
    "choose-member-import", "preview-member-import", "commit-member-import", "save-progress-card", "test-backup-recovery"];
  for (const channel of ownerChannels) {
    const sourceBlock = handlers.get(channel);
    assert.ok(sourceBlock, channel);
    const handler = loadHandler(sourceBlock, { guardWrite });
    let reply;
    const response = await handler({ reply(_responseChannel, payload) { reply = payload; } }, {});
    assert.equal((response || reply)?.success, false, channel);
    assert.match((response || reply)?.error, /owner/i, channel);
  }
});

test("settings snapshots keep backup paths, controls, and health metadata Owner-only", () => {
  const source = readMainSource();
  const start = source.indexOf("function broadcastSettings(");
  const end = source.indexOf('ipcMain.on("get-settings"', start);
  let role = "staff";
  const rows = Object.entries({
    gymName: "Fixture Gym", autoBackupFolder: "/fixture/private", autoBackupEnabled: true,
    autoBackupLast: "2026-12-12", autoBackupError: "fixture error",
    backupHealth: { result: "failed" }, cloudBackupHealth: { result: "failed" }, cloudBackupEnabled: true,
  }).map(([key, value]) => ({ key, value: JSON.stringify(value) }));
  const read = vm.runInNewContext(source.slice(start, end) + "broadcastSettings;", {
    roleSession: { getRole: () => role },
    db: { prepare: () => ({ all: () => rows }) },
    readOwnerSummaryConfig: () => ({}),
    readBackupHealth: () => ({ result: "verified" }),
    isAutoCloudBackupEnabled: () => false,
    readTelemetryId: () => null,
  });
  let snapshot;
  const event = { reply: (_channel, result) => { snapshot = result.data; } };
  read(event);
  assert.deepEqual(Object.keys(snapshot), ["gymName"]);
  role = "owner";
  read(event);
  assert.equal(snapshot.autoBackupFolder, "/fixture/private");
  assert.equal(snapshot.backupHealth.result, "verified");
  assert.equal(snapshot.cloudBackupEnabled, false);
});

test("locked member photo and face-data IPC handlers return before reading the database", async () => {
  const handlers = new Map(splitHandlers(readMainSource()).map(({ channel, code }) => [channel, code]));
  for (const channel of ["get-member-photo", "get-face-data"]) {
    const handler = loadHandler(handlers.get(channel), { roleSession: { getRole: () => null }, LOCKED_MESSAGE: "Unlock the app" });
    const result = await handler({}, 1);
    assert.equal(result.success, false);
    assert.match(result.error, /unlock/i);
    assert.equal(result.photo, undefined);
    assert.equal(result.data, undefined);
  }
});

test("phone capture starts on request for Staff without consulting Settings", async () => {
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "start-camera-session");
  const getRole = () => "staff";
  const handler = loadHandler(block.code, {
    guardWrite: createWriteGuard({ getRole, isReadOnly: () => false }),
    roleSession: { getRole },
    readSettingsObject: () => assert.fail("phone capture must not depend on Settings"),
    cameraServer: { async startSession() { return { sessionId: "fixture-session", pairingCode: "0123" }; } },
  });
  const result = await handler({}, { consentGranted: true });
  assert.equal(result.success, true, result.error);
  assert.equal(result.sessionId, "fixture-session");
  assert.equal(result.pairingCode, "0123");
});

test("phone capture requires explicit member consent before opening a listener", async () => {
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "start-camera-session");
  const handler = loadHandler(block.code, {
    guardWrite: () => null,
    cameraServer: { startSession: () => assert.fail("started capture without consent") },
  });
  for (const payload of [undefined, null, { consentGranted: false }, { consentGranted: "true" }]) {
    const result = await handler({}, payload);
    assert.equal(result.success, false);
    assert.match(result.error, /consent/i);
  }
});

test("the camera handler closes a session that finishes starting after the app was locked", async () => {
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "start-camera-session");
  const stopped = [];
  let role = "owner";
  const handler = loadHandler(block.code, {
    guardWrite: () => null, roleSession: { getRole: () => role }, LOCKED_MESSAGE: "Unlock the app",
    cameraServer: {
      async startSession() { role = null; return { sessionId: "fixture-session" }; },
      async stopSession(id) { stopped.push(id); },
    },
  });
  const result = await handler({}, { consentGranted: true });
  assert.match(result.error, /unlock/i);
  assert.deepEqual(stopped, ["fixture-session"]);
  assert.equal(result.sessionId, undefined);
});

test("backup rechecks Owner authorization after the file picker changes the active session", async () => {
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "create-backup");
  let role = "owner";
  const handler = loadHandler(block.code, {
    guardWrite: createWriteGuard({ getRole: () => role, isReadOnly: () => false }),
    backup: { checkPassphrase() {}, createBackupFile() { assert.fail("backup called with the wrong role"); } },
    async chooseFolder() { role = "staff"; return "/synthetic"; },
  });
  const result = await handler({}, { passphrase: "synthetic" });
  assert.equal(result.success, false);
  assert.match(result.error, /owner/i);
});

test("preload role event callbacks receive payloads without Electron event capabilities", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "preload.js"), "utf8");
  let api;
  const callbacks = [];
  vm.runInNewContext(source, { require: () => ({
    contextBridge: { exposeInMainWorld: (_name, exposed) => { api = exposed.ipcRenderer; } },
    ipcRenderer: { on: (_channel, fn) => callbacks.push(fn), once: (_channel, fn) => callbacks.push(fn) },
  }) });
  const listener = (event, role) => { assert.deepEqual(Object.keys(event), []); assert.equal(role, "owner"); };
  api.on("role-change", listener);
  api.once("role-change", listener);
  assert.equal(callbacks.length, 2);
  for (const callback of callbacks) callback({ sender: { sensitive: true } }, "owner");
});

test("guard classification: every guarded action is named and read-only exceptions still check roles", () => {
  const actions = Object.values(GUARDED_CHANNELS);
  assert.equal(actions.length, 72);
  assert.equal(GUARDED_CHANNELS["payu-test-checkout"], "license.activate");
  for (const action of actions) assert.ok(typeof action === "string" && action.length > 0);

  for (const allowed of ["mark-attendance", "save-face-descriptor", "restore-backup", "create-backup", "activate-license", "sign-in-cloud-license", "refresh-cloud-license"]) {
    assert.ok(allowed in GUARDED_CHANNELS, `${allowed} must check the role`);
  }
  for (const channel of Object.keys(GUARDED_CHANNELS)) {
    assert.ok(!UNGUARDED_CHANNELS.includes(channel), `${channel} must not be in both lists`);
  }
  assert.equal(new Set(UNGUARDED_CHANNELS).size, UNGUARDED_CHANNELS.length, "no duplicate unguarded channels");
});

test("analyzer: a guarded handler with guardWrite first is clean", () => {
  const source = `
ipcMain.on("write-thing", (event) => {
  const denied = guardWrite("thing.write");
  if (denied) return event.reply("write-thing-response", { success: false, error: denied.error });
  event.reply("write-thing-response", { success: true });
});
`;
  assert.deepEqual(analyze(source), []);
});

test("analyzer: a guarded handler without guardWrite is reported", () => {
  const source = `
ipcMain.on("write-thing", (event) => {
  event.reply("write-thing-response", { success: true });
});
`;
  assert.deepEqual(analyze(source), [{ channel: "write-thing", kind: "missing-guard" }]);
});

test("analyzer: guardWrite after validation / an early return is reported as too late", () => {
  const source = `
ipcMain.on("write-thing", (event, payload) => {
  if (!payload) return event.reply("write-thing-response", { success: false });
  const denied = guardWrite("thing.write");
  if (denied) return event.reply("write-thing-response", { error: denied.error });
});
`;
  assert.deepEqual(analyze(source), [{ channel: "write-thing", kind: "guard-too-late" }]);
});

test("analyzer: ipcMain.handle is checked the same way", () => {
  const source = `
ipcMain.handle("write-thing", async () => {
  return { success: true };
});
`;
  assert.deepEqual(analyze(source), [{ channel: "write-thing", kind: "missing-guard" }]);
});

test("analyzer: a channel missing from both lists is reported", () => {
  const source = `
ipcMain.on("surprise-write", (event) => {
  event.reply("surprise-write-response", {});
});
`;
  assert.deepEqual(analyze(source, {}, []), [{ channel: "surprise-write", kind: "unclassified" }]);
});

test("analyzer: a channel in both lists is reported", () => {
  const source = `
ipcMain.on("read-thing", (event) => {
  event.reply("read-thing-response", {});
});
`;
  assert.deepEqual(
    analyze(source, GUARDED_FIXTURE, ["read-thing", "write-thing"]),
    [{ channel: "write-thing", kind: "in-both-lists" }],
  );
});

test("analyzer: a classified channel with no registration is reported", () => {
  assert.deepEqual(analyze("", GUARDED_FIXTURE, []), [{ channel: "write-thing", kind: "missing-handler" }]);
});

test("analyzer: the real main.js has every channel classified and every guard first", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  const handlers = splitHandlers(source);
  assert.equal(handlers.length, 104, "update the channel lists when adding an IPC handler");
  assert.deepEqual(analyzeIpcSource(source), []);
});

test("billing IPC takes recipient and amounts only from the saved member", async (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const messageLog = require("../backend/messageLog.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { amountPending: 470, phone: "9000000011" });
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "send-whatsapp-bill");
  const handler = loadHandler(block.code, {
    db, messageLog, guardWrite: () => null, isWhatsAppConnected: () => true,
    activeMessagingProvider: () => ({ capabilities: () => ({ configured: true }) }),
    readSettingsObject: () => ({ gymName: "Saved Gym" }), notifyMessageLogChanged() {}, outboundQueue: { kick() {} },
  });
  let reply;
  await handler({ reply(_channel, payload) { reply = payload; } }, {
    memberId: member.id, type: "reminder", phone: "9000000099", amountPending: 1500, gymName: "Other Gym",
  });
  assert.equal(reply.success, true);
  const queued = messageLog.nextQueued(db);
  assert.equal(queued.phone, "919000000011");
  assert.match(queued.body, /470/);
  assert.doesNotMatch(queued.body, /1500|Other Gym/);
});

test("conversion IPC registers the saved enquiry identity and posts its payment atomically", async (t) => {
  const { makeTempDb } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const { saveEnquiry, convertEnquiry } = require("../backend/enquiries.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const enquiryId = saveEnquiry(db, { name: "Saved Enquiry", phone: "9000000001" });
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "add-member");
  const handler = loadHandler(block.code, {
    db, convertEnquiry, guardWrite: () => null, validateMemberInput: require("../backend/validation.js").validateMemberInput,
    ledger: require("../backend/ledger.js"), phoneRules: require("../backend/phoneRules.js"), localDateStr: () => "2026-12-07",
    isMessageTypeEnabled: require("../shared/messagePolicy.js").isMessageTypeEnabled, readSettingsObject: () => ({}),
    broadcastMembersList() {}, broadcastTrainersAndMembers() {},
  });
  let reply;
  await handler({ reply(_channel, payload) { reply = payload; } }, {
    enquiryId, name: "Renderer Enquiry", phone: "9000000002", plan: "Monthly", amountPaid: 123, remindersEnabled: 0,
    joinDate: "2026-12-07", expiryDate: "2027-01-07",
  });
  assert.equal(reply.success, true);
  assert.equal(reply.receipt, 1);
  assert.equal(reply.sendBill, false);
  assert.equal(db.prepare("SELECT remindersEnabled FROM members").pluck().get(), 0);
  assert.deepEqual(db.prepare("SELECT name, phone FROM members").get(), { name: "Saved Enquiry", phone: "9000000001" });
  assert.deepEqual(db.prepare("SELECT memberName, amount FROM payments").get(), { memberName: "Saved Enquiry", amount: 123 });
  assert.equal(db.prepare("SELECT convertedMemberId FROM enquiries").pluck().get(), reply.id);
});

test("member PDFs cannot be saved after the selected record is erased during rendering", async (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const { eraseMember } = require("../backend/memberPrivacy.js");
  const { recordMeasurement, readMemberProgress, progressCardHtml } = require("../backend/memberProgress.js");
  const { readMemberExport, memberExportHtml } = require("../backend/memberExport.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const handlers = new Map(splitHandlers(readMainSource()).map(({ channel, code }) => [channel, code]));
  for (const channel of ["export-member-data", "save-progress-card"]) {
    const member = insertMember(db);
    recordMeasurement(db, { memberId: member.id, takenOn: "2026-12-07", weightKg: 80 }, "2026-12-07");
    const handler = loadHandler(handlers.get(channel), {
      db, guardWrite: () => null, restoringDatabase: false, erasingMember: false, mainWindow: {},
      roleRevision: 1, isWindowMainFrame: () => true,
      readMemberProgress, progressCardHtml, readMemberExport, memberExportHtml,
      dialog: { showSaveDialog: async () => ({ filePath: "fixture.pdf" }) },
      app: { getPath: () => "fixture" },
      async renderPdf() { eraseMember(db, member.id, "owner"); return Buffer.from("fixture"); },
      writeDocumentExport() { assert.fail("wrote a member PDF after erasure"); },
    });
    const result = await handler({}, { memberId: member.id, format: "pdf", month: "2026-12" });
    assert.equal(result.success, false, channel);
    assert.match(result.error, /member not found/i, channel);
  }
});

test("face attendance refuses a revoked profile while manual check-in remains available", async (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const { recordAttendance } = require("../backend/attendance.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { expiryDate: "2026-12-31" });
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "mark-attendance");
  const handler = loadHandler(block.code, { db, guardWrite: () => null, recordAttendance: (database, input) => recordAttendance(database, { ...input, now: new Date(2026, 11, 7, 10) }) });
  let reply;
  const event = { reply(_channel, payload) { reply = payload; } };
  await handler(event, { memberId: member.id, source: "face" });
  assert.equal(reply.success, false);
  assert.match(reply.error, /front desk/i);
  assert.equal(db.prepare("SELECT COUNT(*) FROM attendance").pluck().get(), 0);
  await handler(event, { memberId: member.id });
  assert.equal(reply.success, true);
});

test("kiosk channels reject a renderer that is not the dedicated kiosk window", async () => {
  const handlers = new Map(splitHandlers(readMainSource()).map(({ channel, code }) => [channel, code]));
  const kioskContents = {};
  const isKioskSender = (event) => event?.sender === kioskContents;
  const guardWrite = createWriteGuard({ getRole: () => null, isReadOnly: () => true, isKioskSender });
  for (const channel of ["get-kiosk-face-data", "mark-kiosk-attendance", "close-attendance-kiosk"]) {
    const handler = loadHandler(handlers.get(channel), { guardWrite, isKioskSender, LOCKED_MESSAGE: "Unlock the app." });
    const result = await handler({ sender: {} }, 1);
    assert.equal(result.success, false, channel);
    assert.match(result.error, /unlock|kiosk/i);
  }
  assert.equal(guardWrite("attendance.kioskMark", { sender: kioskContents }), null);
  assert.equal(guardWrite("attendance.kioskClose", { sender: kioskContents }), null);
  assert.match(guardWrite("payment.record", { sender: kioskContents }).error, /unlock/i);
});

test("the kiosk checks in only a valid face profile and exposes a limited result", async (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const { recordAttendance } = require("../backend/attendance.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db, { name: "Fixture Member", expiryDate: "2026-12-08" });
  db.prepare("UPDATE members SET photo = 'fixture-photo', faceDescriptor = 'fixture-descriptor' WHERE id = ?").run(member.id);
  const kioskContents = {};
  const isKioskSender = (event) => event?.sender === kioskContents;
  const guardWrite = createWriteGuard({ getRole: () => null, isReadOnly: () => true, isKioskSender });
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "mark-kiosk-attendance");
  const handler = loadHandler(block.code, {
    guardWrite, db, restoringDatabase: false, erasingMember: false,
    recordAttendance: (database, payload) => recordAttendance(database, { ...payload, now: new Date(2026, 11, 7, 10) }),
  });
  const result = await handler({ sender: kioskContents }, member.id);
  assert.deepEqual(result, { success: true, firstName: "Fixture", daysLeft: 1 });
  assert.deepEqual(await handler({ sender: kioskContents }, member.id), { success: false, duplicate: true });
  assert.equal(db.prepare("SELECT COUNT(*) FROM attendance").pluck().get(), 1);
  assert.match(fs.readFileSync(path.join(__dirname, "../preload-kiosk.js"), "utf8"), /exposeInMainWorld\("attendanceKiosk"/);
  assert.ok(require("../package.json").build.files.includes("preload-kiosk.js"));
});

test("kiosk authorization requires the live window's top-level frame", () => {
  const { isWindowMainFrame } = require("../backend/attendance.js");
  const mainFrame = {};
  const contents = { mainFrame };
  const win = { isDestroyed: () => false, webContents: contents };
  assert.equal(isWindowMainFrame(win, { sender: contents, senderFrame: mainFrame }), true);
  assert.equal(isWindowMainFrame(win, { sender: contents, senderFrame: {} }), false);
  assert.equal(isWindowMainFrame(win, { sender: contents, senderFrame: null }), false);
  assert.equal(isWindowMainFrame({ ...win, isDestroyed: () => true }, { sender: contents, senderFrame: mainFrame }), false);
});

test("kiosk face data includes only saved descriptor IDs, arrays and the threshold", async (t) => {
  const { makeTempDb, insertMember } = require("./helpers.js");
  const { runMigrations } = require("../backend/migrations/index.js");
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const member = insertMember(db);
  const descriptor = Array(128).fill(0.02);
  db.prepare("UPDATE members SET photo = ?, faceDescriptor = ? WHERE id = ?").run("fixture photo", JSON.stringify(descriptor), member.id);
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "get-kiosk-face-data");
  const handler = loadHandler(block.code, {
    isKioskSender: () => true, db, membersQuery: require("../backend/membersQuery.js"), readSettingsObject: () => ({ faceMatchThreshold: 0.47 }),
  });
  const result = await handler({});
  assert.deepEqual(Object.keys(result).sort(), ["descriptors", "success", "threshold"]);
  assert.deepEqual(result.descriptors, [{ id: member.id, descriptor }]);
  assert.equal(result.threshold, 0.47);
});

test("a recovery sheet cannot be written after main loses Owner authorization during PDF rendering", async () => {
  const block = splitHandlers(readMainSource()).find(({ channel }) => channel === "save-backup-recovery-sheet");
  let role = "staff";
  let dialogs = 0;
  const guardWrite = createWriteGuard({ getRole: () => role, isReadOnly: () => true });
  const handler = loadHandler(block.code, {
    guardWrite, db: {}, roleRevision: 1, restoringDatabase: false,
    sameBackupOwner: () => role === "owner", mainWindow: {},
    dialog: { async showSaveDialog() { dialogs += 1; return { filePath: "fixture.pdf" }; } },
    readSettingsObject: () => ({ gymName: "Fixture" }),
    recoverySheetHtml: () => "",
    async renderPdf() { role = null; return Buffer.from("fixture"); },
    app: { getVersion: () => "fixture" },
    writeDocumentExport: () => assert.fail("must not export after the Owner locks"),
  });
  assert.match((await handler({})).error, /only the owner/i);
  assert.equal(dialogs, 0);
  role = "owner";
  assert.match((await handler({})).error, /unlock as owner/i);
  assert.equal(dialogs, 1);
});
