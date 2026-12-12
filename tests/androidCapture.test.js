const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createAndroidCapture } = require("../backend/androidCapture.js");

test("Android capture creates and removes only its loopback mapping", async () => {
  const commands = [];
  const bridge = createAndroidCapture(async (args) => {
    commands.push(args);
    return args.includes("get-serialno") ? "USB123\n" : "";
  });
  const url = "http://localhost:47521/capture/00000000-1111-2222-3333-444444444444";
  const cleanup = await bridge.open(url);
  await cleanup();
  assert.deepEqual(commands, [
    ["-d", "get-serialno"],
    ["-s", "USB123", "reverse", "--no-rebind", "tcp:47521", "tcp:47521"],
    ["-s", "USB123", "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url],
    ["-s", "USB123", "reverse", "--remove", "tcp:47521"],
  ]);
  await assert.rejects(bridge.open("http://localhost:47521/capture/0;bad"), /invalid/i);
  assert.equal(commands.length, 4);
});

test("an unsuccessful browser launch removes the mapping", async () => {
  const commands = [];
  const bridge = createAndroidCapture(async (args) => {
    commands.push(args);
    if (args.includes("shell")) throw new Error("Launch failed");
    return "USB123";
  });
  await assert.rejects(bridge.open("http://localhost:47521/capture/00000000-1111-2222-3333-444444444444"), /Launch failed/);
  assert.deepEqual(commands.at(-1), ["-s", "USB123", "reverse", "--remove", "tcp:47521"]);
});

test("temporary Android listener is loopback-only and removes the mapping on close", async (t) => {
  const server = require("../src/services/cameraServer.js");
  t.after(() => server.stopAllSessions());
  const session = await server.startSession({ usb: true });
  assert.equal(new URL(session.url).hostname, "localhost");
  assert.equal(server.SESSION_TTL_MS, 300_000);
  await assert.rejects(server.startSession(), /close the other|no LAN/i);
  let cleaned = false;
  await server.openUsb(session.sessionId, async (url) => {
    assert.equal(url, session.url);
    return async () => { cleaned = true; };
  });
  const response = await fetch(session.url);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /capture="environment"/);
  await server.stopSession(session.sessionId);
  assert.equal(cleaned, true);
  assert.equal(server.getBoundPort(), null);
});
