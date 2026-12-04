const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { createWriteGuard, READ_ONLY_MESSAGE } = require("../backend/guard.js");
const { GUARDED_CHANNELS, UNGUARDED_CHANNELS } = require("../backend/writeChannels.js");
const { splitHandlers, analyzeIpcSource } = require("../scripts/check-ipc-guards.js");

const GUARDED_FIXTURE = { "write-thing": "thing.write" };

function analyze(source, guarded = GUARDED_FIXTURE, unguarded = []) {
  return analyzeIpcSource(source, { guarded, unguarded });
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

test("guard classification: every guarded action is named and the owner's read-only exceptions are not guarded", () => {
  const actions = Object.values(GUARDED_CHANNELS);
  assert.equal(actions.length, 13);
  for (const action of actions) assert.ok(typeof action === "string" && action.length > 0);

  for (const allowed of ["mark-attendance", "save-face-descriptor", "restore-backup", "create-backup", "activate-license"]) {
    assert.ok(!(allowed in GUARDED_CHANNELS), `${allowed} must remain allowed in read-only`);
    assert.ok(UNGUARDED_CHANNELS.includes(allowed), `${allowed} must be classified`);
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
  assert.equal(handlers.length, 40, "update the channel lists when adding an IPC handler");
  assert.deepEqual(analyzeIpcSource(source), []);
});
