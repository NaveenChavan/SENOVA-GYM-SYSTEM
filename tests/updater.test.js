const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createUpdateController, updateFeed, verifyWindowsInstaller } = require("../backend/cloud/updater.js");

const fingerprint = "ab".repeat(32);
const config = {
  features: { cloud: true }, cloudMode: "live", apiBaseUrl: "https://api.example.invalid",
  updates: { channel: "stable", publisherFingerprint: fingerprint },
};

test("only packaged Windows builds with a pinned signer and live HTTPS can arm the updater", () => {
  const windows = { packaged: true, platform: "win32" };
  assert.equal(updateFeed(config, windows), "https://api.example.invalid/updates/stable/");
  assert.equal(updateFeed({ ...config, updates: { ...config.updates, channel: "beta" } }, windows), "https://api.example.invalid/updates/beta/");
  assert.equal(updateFeed(config, { ...windows, packaged: false }), null);
  assert.equal(updateFeed(config, { ...windows, platform: "linux" }), null);
  assert.equal(updateFeed({ ...config, cloudMode: "local" }, windows), null);
  assert.equal(updateFeed({ ...config, apiBaseUrl: "http://api.example.invalid" }, windows), null);
  assert.equal(updateFeed({ ...config, updates: { ...config.updates, publisherFingerprint: "" } }, windows), null);
});

test("Windows signature verification requires the expected signer and installer version", async () => {
  const good = JSON.stringify({ signatureType: "Authenticode", status: "Valid", version: "1.2.3", fingerprint });
  const verify = (stdout) => verifyWindowsInstaller("C:\\Test\\update.exe", { fingerprint, version: "1.2.3",
    async readSignature() { if (stdout instanceof Error) throw stdout; return JSON.parse(stdout); },
  });
  assert.equal(await verify(good), true);
  assert.equal(await verify(good.replace("1.2.3", "1.2.2")), false);
  assert.equal(await verify(good.replace(fingerprint, "a".repeat(64))), false);
  assert.equal(await verify(good.replace("Authenticode", "Catalog")), false);
  assert.equal(await verify(good.replace("Valid", "UnknownError")), false);
  assert.equal(await verify(new Error("powershell unavailable")), false);
});

test("an update is checked again before an authorized restart and never installs at ordinary quit", async () => {
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL(options) { assert.deepEqual(options, { provider: "generic", url: "https://api.example.invalid/updates/stable/", channel: "latest" }); },
    async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: "1.2.3" } }; },
    async downloadUpdate() { return ["fixture.exe"]; },
    quitAndInstall() { installations += 1; },
  });
  let signatures = true;
  let installations = 0;
  const controller = createUpdateController({ config, updater, verify: async () => signatures });
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.disableWebInstaller, true);
  assert.equal((await controller.check()).status, "ready");
  await assert.rejects(controller.install(() => false), /active work/);
  assert.equal(installations, 0);
  signatures = false;
  await assert.rejects(controller.install(() => true), /signature/);
  assert.equal(controller.status().status, "failed");
  signatures = true;
  await controller.check();
  await controller.install(() => true);
  assert.equal(installations, 1);
});

test("leaving the authorized screen while rechecking the installer prevents restart", async () => {
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL() {},
    async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: "1.2.3" } }; },
    async downloadUpdate() { return ["fixture.exe"]; },
    quitAndInstall() { assert.fail("installer may not restart after authorization was lost"); },
  });
  let active = true;
  let calls = 0;
  const controller = createUpdateController({ config, updater, verify: async () => {
    calls += 1;
    if (calls === 2) active = false;
    return true;
  } });
  assert.equal((await controller.check()).status, "ready");
  await assert.rejects(controller.install(() => active), /active work/);
  assert.equal(controller.status().status, "ready");
});
