/**
 * App configuration (A0-T5).
 *
 * Precedence: environment variable > backend/config.defaults.json > built-in
 * default. The JSON file is committed, non-secret, and baked into the build
 * (package.json build.files includes backend/**). Secrets never belong here:
 * cloud secrets live only in Worker secrets / local .dev.vars (D-19).
 *
 * Only the resolved mode may be logged. The API base URL and Google client id
 * are never printed by this module.
 */
const fs = require("fs");
const path = require("path");
const { normalizeApiOrigin } = require("./cloud/client.js");

const CONFIG_FILE_NAME = "config.defaults.json";

const BUILTIN_DEFAULTS = Object.freeze({
  CLOUD_MODE: "mock",
  SENOVA_API_BASE_URL: "",
  SENOVA_GOOGLE_CLIENT_ID: "",
  SENOVA_FEATURES_CLOUD: "false",
  SENOVA_UPDATE_CHANNEL: "stable",
});

const VALID_MODES = Object.freeze(["mock", "local", "live"]);

function pick(env, file, key) {
  const fromEnv = env?.[key];
  if (fromEnv !== undefined && fromEnv !== null && String(fromEnv).trim() !== "") {
    return String(fromEnv).trim();
  }
  const fromFile = file?.[key];
  if (fromFile !== undefined && fromFile !== null && String(fromFile).trim() !== "") {
    return String(fromFile).trim();
  }
  return BUILTIN_DEFAULTS[key];
}

function stripTrailingSlashes(value) {
  return value.replace(/\/+$/, "");
}

/**
 * Resolves configuration from an env-like object and a parsed JSON object.
 * Throws on an unknown mode and when local/live has no valid http(s) URL.
 */
function resolveConfig({ env = process.env, file = {} } = {}) {
  const cloudMode = pick(env, file, "CLOUD_MODE");
  if (!VALID_MODES.includes(cloudMode)) {
    throw new Error(`CLOUD_MODE must be one of ${VALID_MODES.join(", ")}; got "${cloudMode}".`);
  }

  const rawOrigin = stripTrailingSlashes(pick(env, file, "SENOVA_API_BASE_URL"));
  const apiBaseUrl = cloudMode === "mock" ? rawOrigin : normalizeApiOrigin(cloudMode, rawOrigin);
  const cloudFlag = pick(env, file, "SENOVA_FEATURES_CLOUD");
  if (!["true", "false"].includes(cloudFlag)) throw new Error("SENOVA_FEATURES_CLOUD must be true or false.");

  const updateChannel = pick(env, file, "SENOVA_UPDATE_CHANNEL");
  if (!["stable", "beta"].includes(updateChannel)) throw new Error("SENOVA_UPDATE_CHANNEL must be stable or beta.");
  // The trust anchor ships with the app. Environment overrides may select a
  // channel but cannot replace the trusted installer signer.
  const publisherFingerprint = String(file.SENOVA_UPDATE_SIGNER_SHA256 ?? "").trim().toLowerCase();
  if (publisherFingerprint && !/^[a-f0-9]{64}$/.test(publisherFingerprint)) {
    throw new Error("SENOVA_UPDATE_SIGNER_SHA256 must be the signer certificate’s SHA-256 fingerprint.");
  }

  return Object.freeze({
    cloudMode,
    apiBaseUrl,
    googleClientId: pick(env, file, "SENOVA_GOOGLE_CLIENT_ID"),
    features: Object.freeze({ cloud: cloudFlag === "true" }),
    updates: Object.freeze({ channel: updateChannel, publisherFingerprint }),
  });
}

/** Reads config.defaults.json (missing = built-in defaults) and resolves it. */
function loadConfig({
  env = process.env,
  filePath = path.join(__dirname, CONFIG_FILE_NAME),
  readFile = fs.readFileSync,
} = {}) {
  let file = {};
  try {
    file = JSON.parse(readFile(filePath, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") {
      throw new Error(`Could not read ${CONFIG_FILE_NAME}: ${err.message}`);
    }
  }
  return resolveConfig({ env, file });
}

/** Safe for logs: the resolved mode only, never the URL or client id. */
function describeConfig(config) {
  return `CLOUD_MODE=${config.cloudMode}`;
}

module.exports = {
  BUILTIN_DEFAULTS,
  VALID_MODES,
  CONFIG_FILE_NAME,
  resolveConfig,
  loadConfig,
  describeConfig,
};
