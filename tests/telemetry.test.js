const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeTempDb } = require("./helpers.js");
const { runMigrations } = require("../backend/migrations/index.js");
const { describeCrash, createCrashReporter, readTelemetryId, setTelemetryConsent } = require("../backend/cloud/telemetry.js");

test("crash diagnostics contain only a fixed message and packaged app frame locations", () => {
  const raw = {
    message: "Member S Brown 9876543210 owed 4500",
    stack: [
      "TypeError: Member details",
      "    at S_Brown (file:///C:/Users/PersonalName/SENOVA/dist/assets/index-tAb910wx.js:5:601)",
      "    at file:///C:/Users/PersonalName/SENOVA/dist/assets/faceRecognition-1ab45t67.js:23:88",
      "    at https://example.invalid/index-ABC56789.js:2:9876543210",
      "    at file:///C:/Users/PersonalName/private.js:76:240",
    ].join("\n"),
  };
  assert.deepEqual(describeCrash("renderer-error", raw), {
    message: "Renderer application error",
    stack: "index:5:601\nfaceRecognition:23:88",
  });
  assert.deepEqual(describeCrash("untrusted", raw), { message: "Renderer application error", stack: "" });
});

test("reports require consent, are bounded, and an opt-out cancels the current request", async (t) => {
  const { db, cleanup } = makeTempDb();
  t.after(cleanup);
  runMigrations(db);
  const calls = [];
  let resolve;
  const reporter = createCrashReporter({
    getDb: () => db, appVersion: "1.0.0-beta.1", platform: "win32", osVersion: "10.0.31234-BUILDHOST",
    client: {
      crashReport(payload, signal) {
        calls.push({ payload, signal });
        return new Promise((done) => { resolve = done; });
      },
    },
  });
  assert.equal(await reporter.report("renderer-error"), false);
  assert.equal(readTelemetryId(db), null);
  const id = setTelemetryConsent(db, true);
  const first = reporter.report("renderer-error", { member: "ignored" });
  assert.equal(calls[0].payload.installId, id);
  assert.deepEqual(calls[0].payload, { installId: id, appVersion: "1.0.0-beta.1", os: "win32 10.0.31234",
    message: "Renderer application error", stack: "" });
  assert.equal(await reporter.report("renderer-error"), false);
  setTelemetryConsent(db, false);
  reporter.cancel();
  assert.equal(calls[0].signal.aborted, true);
  resolve();
  assert.equal(await first, false);
  assert.equal(await reporter.report("renderer-error"), false);
  assert.notEqual(setTelemetryConsent(db, true), id);
});
