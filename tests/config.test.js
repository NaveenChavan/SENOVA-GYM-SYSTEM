const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { resolveConfig, loadConfig, describeConfig } = require("../backend/config.js");

test("built-in default is mock with no URL or client id", () => {
  const config = resolveConfig({ env: {}, file: {} });
  assert.deepEqual(config, { cloudMode: "mock", apiBaseUrl: "", googleClientId: "", features: { cloud: false }, updates: { channel: "stable", publisherFingerprint: "" } });
});

test("precedence is env > file > built-in default", () => {
  const fromFile = resolveConfig({
    env: {},
    file: {
      CLOUD_MODE: "local",
      SENOVA_API_BASE_URL: "http://localhost:8787/",
      SENOVA_GOOGLE_CLIENT_ID: "file-client",
    },
  });
  assert.equal(fromFile.cloudMode, "local");
  assert.equal(fromFile.apiBaseUrl, "http://localhost:8787");
  assert.equal(fromFile.googleClientId, "file-client");

  const fromEnv = resolveConfig({
    env: {
      CLOUD_MODE: "live",
      SENOVA_API_BASE_URL: "https://api.example.com/",
      SENOVA_GOOGLE_CLIENT_ID: "env-client",
    },
    file: {
      CLOUD_MODE: "local",
      SENOVA_API_BASE_URL: "http://localhost:8787",
      SENOVA_GOOGLE_CLIENT_ID: "file-client",
    },
  });
  assert.equal(fromEnv.cloudMode, "live");
  assert.equal(fromEnv.apiBaseUrl, "https://api.example.com");
  assert.equal(fromEnv.googleClientId, "env-client");
});

test("blank env values fall back to the file", () => {
  const config = resolveConfig({
    env: { CLOUD_MODE: "  ", SENOVA_API_BASE_URL: "", SENOVA_GOOGLE_CLIENT_ID: " " },
    file: {
      CLOUD_MODE: "live",
      SENOVA_API_BASE_URL: "https://api.example.com/",
      SENOVA_GOOGLE_CLIENT_ID: "file-client",
    },
  });
  assert.deepEqual(config, {
    cloudMode: "live",
    apiBaseUrl: "https://api.example.com",
    googleClientId: "file-client",
    features: { cloud: false }, updates: { channel: "stable", publisherFingerprint: "" },
  });
});

test("an unknown mode throws", () => {
  assert.throws(() => resolveConfig({ env: { CLOUD_MODE: "cloud" }, file: {} }), /CLOUD_MODE/);
  assert.throws(() => resolveConfig({ env: { CLOUD_MODE: "MOCK " }, file: {} }), /CLOUD_MODE/);
});

test("local and live require a valid http(s) URL", () => {
  for (const mode of ["local", "live"]) {
    assert.throws(() => resolveConfig({ env: { CLOUD_MODE: mode }, file: {} }), /SENOVA_API_BASE_URL/);
    assert.throws(
      () => resolveConfig({ env: { CLOUD_MODE: mode, SENOVA_API_BASE_URL: "ftp://example.com" }, file: {} }),
      /SENOVA_API_BASE_URL/,
    );
    assert.throws(
      () => resolveConfig({ env: { CLOUD_MODE: mode, SENOVA_API_BASE_URL: "not a url" }, file: {} }),
      /SENOVA_API_BASE_URL/,
    );
    assert.equal(
      resolveConfig({ env: { CLOUD_MODE: mode, SENOVA_API_BASE_URL: "https://localhost:8787" }, file: {} })
        .apiBaseUrl,
      "https://localhost:8787",
    );
  }
});

test("mock does not require a URL and still strips trailing slashes", () => {
  assert.equal(resolveConfig({ env: {}, file: {} }).apiBaseUrl, "");
  assert.equal(
    resolveConfig({ env: { SENOVA_API_BASE_URL: "http://localhost:8787///" }, file: {} }).apiBaseUrl,
    "http://localhost:8787",
  );
});

test("the desktop OAuth client matches production while cloud features default off", () => {
  const config = loadConfig({ env: {} });
  const workerConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "cloud", "api", "wrangler.production.jsonc"), "utf8"));
  assert.equal(config.cloudMode, "mock");
  assert.equal(config.features.cloud, false);
  assert.match(config.googleClientId, /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  assert.equal(config.googleClientId, workerConfig.vars.GOOGLE_CLIENT_ID);
});

test("loadConfig reads a file, tolerates a missing file and rejects malformed JSON", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "senova-config-"));
  try {
    const filePath = path.join(dir, "config.defaults.json");
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        CLOUD_MODE: "local",
        SENOVA_API_BASE_URL: "http://127.0.0.1:8787/",
        SENOVA_GOOGLE_CLIENT_ID: "from-file",
      }),
    );
    assert.deepEqual(loadConfig({ env: {}, filePath }), {
      cloudMode: "local",
      apiBaseUrl: "http://127.0.0.1:8787",
      googleClientId: "from-file",
      features: { cloud: false }, updates: { channel: "stable", publisherFingerprint: "" },
    });

    assert.equal(loadConfig({ env: {}, filePath: path.join(dir, "missing.json") }).cloudMode, "mock");

    fs.writeFileSync(filePath, "{not json");
    assert.throws(() => loadConfig({ env: {}, filePath }), /config\.defaults\.json/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("describeConfig logs the resolved mode only, never the URL or client id", () => {
  const config = resolveConfig({
    env: {},
    file: {
      CLOUD_MODE: "live",
      SENOVA_API_BASE_URL: "https://api.example.com",
      SENOVA_GOOGLE_CLIENT_ID: "client-123",
    },
  });
  const line = describeConfig(config);
  assert.match(line, /live/);
  assert.ok(!line.includes("api.example.com"));
  assert.ok(!line.includes("client-123"));
});

test("cloud feature is explicit and mode-specific origins cannot fall through to a remote service", () => {
  assert.equal(resolveConfig({ env: { SENOVA_FEATURES_CLOUD: "true" } }).features.cloud, true);
  assert.throws(() => resolveConfig({ env: { SENOVA_FEATURES_CLOUD: "yes" } }), /must be true or false/);
  assert.throws(() => resolveConfig({ env: { CLOUD_MODE: "local", SENOVA_API_BASE_URL: "https://remote.invalid" } }), /loopback/);
  assert.throws(() => resolveConfig({ env: { CLOUD_MODE: "live", SENOVA_API_BASE_URL: "http://remote.invalid" } }), /HTTPS/);
});


test("update channel is configurable while the publisher trust anchor is baked in", () => {
  const updates = resolveConfig({
    env: { SENOVA_UPDATE_CHANNEL: "beta", SENOVA_UPDATE_SIGNER_SHA256: "a".repeat(64) },
    file: { SENOVA_UPDATE_SIGNER_SHA256: "B".repeat(64) },
  }).updates;
  assert.deepEqual(updates, { channel: "beta", publisherFingerprint: "b".repeat(64) });
  assert.throws(() => resolveConfig({ env: { SENOVA_UPDATE_CHANNEL: "nightly" } }), /stable or beta/);
});
