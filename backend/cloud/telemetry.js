const { randomUUID } = require("node:crypto");
const { appendAudit } = require("../audit.js");
const { createRateLimiter } = require("../rateLimit.js");

const ID_KEY = "crashTelemetryInstallId";
const UUID_V4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const MESSAGES = {
  "renderer-error": "Renderer application error",
  "renderer-crash": "Renderer process stopped",
  "process-exception": "Main process exception",
  "process-rejection": "Main process promise rejection",
};
const RENDERER_FRAME = /(?:^|\s|\()file:\/\/[^\s)]*\/dist\/assets\/(index|faceRecognition)-[\w-]{8,16}\.js:(\d{1,5}):(\d{1,7})(?:\)|$)/;
const MAIN_FRAME = /(?:^|\s|\()[^\s)]*[\\/]app\.asar[\\/](main)\.js:(\d{1,5}):(\d{1,7})(?:\)|$)/;

function describeCrash(kind, error) {
  const pattern = kind === "renderer-error" ? RENDERER_FRAME
    : kind === "process-exception" || kind === "process-rejection" ? MAIN_FRAME : null;
  const stack = typeof error?.stack === "string" && pattern
    ? error.stack.slice(0, 4096).split("\n").flatMap((entry) => {
      if (!entry.trimStart().startsWith("at ")) return [];
      const match = pattern.exec(entry);
      return match ? [`${match[1]}:${match[2]}:${match[3]}`] : [];
    }).slice(0, 5).join("\n")
    : "";
  const message = Object.hasOwn(MESSAGES, kind) ? MESSAGES[kind] : MESSAGES["renderer-error"];
  return { message, stack };
}

function readTelemetryId(db) {
  const id = db.prepare("SELECT value FROM app_state WHERE key = ?").pluck().get(ID_KEY);
  return typeof id === "string" && UUID_V4.test(id) ? id : null;
}

function setTelemetryConsent(db, enabled) {
  const existing = readTelemetryId(db);
  if (Boolean(existing) === enabled) return existing;
  const id = enabled ? randomUUID() : null;
  db.transaction(() => {
    if (id) db.prepare("INSERT OR REPLACE INTO app_state VALUES (?, ?)").run(ID_KEY, id);
    else db.prepare("DELETE FROM app_state WHERE key = ?").run(ID_KEY);
    appendAudit(db, { action: "telemetry.consent", entityType: "settings", actorRole: "owner", after: { enabled } });
  })();
  return id;
}

function createCrashReporter({ client, getDb, appVersion, platform, osVersion, now = Date.now }) {
  const take = createRateLimiter({ limit: 3, windowMs: 60 * 60_000, now });
  const version = /^\d{1,4}\.\d{1,4}(?:\.\d{1,8})?/.exec(osVersion)?.[0];
  const os = `${["win32", "linux", "darwin"].includes(platform) ? platform : "other"}${version ? ` ${version}` : ""}`;
  let pending;
  return {
    async report(kind, error) {
      if (!client || pending) return false;
      try {
        const db = getDb();
        const installId = db?.open && readTelemetryId(db);
        if (!installId || !take()) return false;
        pending = new AbortController();
        await client.crashReport({ installId, appVersion, os, ...describeCrash(kind, error) }, pending.signal);
        return !pending.signal.aborted;
      } catch {
        return false;
      } finally {
        pending = null;
      }
    },
    cancel() { pending?.abort(); },
  };
}

module.exports = { describeCrash, readTelemetryId, setTelemetryConsent, createCrashReporter };
