const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { normalizeApiOrigin } = require("./client.js");

const SHA256 = /^[a-f0-9]{64}$/i;
const VERSION = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/i;
const CHECK_INTERVAL_MS = 86_400_000;

function updateFeed(config, { packaged, platform }) {
  if (!packaged || platform !== "win32" || !config?.features.cloud || config.cloudMode !== "live"
    || !["stable", "beta"].includes(config.updates.channel) || !SHA256.test(config.updates.publisherFingerprint)) return null;
  try {
    const origin = normalizeApiOrigin("live", config.apiBaseUrl);
    return `${origin}/updates/${config.updates.channel}/`;
  } catch {
    return null;
  }
}

async function readWindowsSignature(file) {
  const root = process.env.SystemRoot;
  if (!root || !path.win32.isAbsolute(root)) throw new Error("Windows signature verification is unavailable.");
  const powershell = path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = `
    $ErrorActionPreference = 'Stop'
    $file = $env:SENOVA_UPDATE_INSTALLER
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode') { exit 1 }
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $digest = $sha256.ComputeHash($signature.SignerCertificate.RawData)
    @{
      fingerprint = [BitConverter]::ToString($digest).Replace('-', '')
      version = (Get-Item -LiteralPath $file).VersionInfo.ProductVersion
      status = $signature.Status.ToString()
      signatureType = $signature.SignatureType.ToString()
    } | ConvertTo-Json -Compress`;
  const { stdout } = await promisify(execFile)(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true, timeout: 20_000, maxBuffer: 8192, env: { ...process.env, SENOVA_UPDATE_INSTALLER: file },
  });
  return JSON.parse(stdout);
}

async function verifyWindowsInstaller(file, { fingerprint, version, readSignature = readWindowsSignature }) {
  try {
    const signature = await readSignature(file);
    return signature.status === "Valid" && signature.signatureType === "Authenticode" && signature.version === version
      && typeof signature.fingerprint === "string" && signature.fingerprint.toLowerCase() === fingerprint.toLowerCase();
  } catch {
    return false;
  }
}

function createUpdateController({ config, updater, verify = verifyWindowsInstaller, onChange = () => {}, now = Date.now }) {
  let installer;
  let pending = false;
  let lastCheck;
  const channel = config.updates.channel;
  let state = { status: "idle", channel };
  const fingerprint = config.updates.publisherFingerprint;
  const set = (status, extra) => {
    state = { status, channel, ...extra };
    onChange(state);
    return state;
  };

  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.disableWebInstaller = true;
  updater.allowPrerelease = channel === "beta";
  updater.allowDowngrade = false;
  updater.logger = null;
  updater.on("error", () => {});
  updater.setFeedURL({ provider: "generic", url: `${config.apiBaseUrl}/updates/${channel}/`, channel: "latest" });

  async function check({ dueOnly = false } = {}) {
    if (pending || state.status === "ready" || state.status === "installing") return state;
    if (dueOnly && lastCheck !== undefined && now() - lastCheck < CHECK_INTERVAL_MS) return state;
    pending = true;
    lastCheck = now();
    try {
      set("checking");
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) return set("current");
      const version = result.updateInfo?.version;
      if (typeof version !== "string" || !VERSION.test(version) || (channel === "stable" && version.split("+")[0].includes("-"))) {
        return set("failed", { error: "This update version does not match the release channel." });
      }
      const [file] = await updater.downloadUpdate();
      if (!file || !await verify(file, { fingerprint, version })) {
        return set("failed", { error: "The update’s publisher signature or version could not be verified." });
      }
      installer = { file, version };
      return set("ready", { version });
    } catch {
      return set("failed", { error: "The update could not be checked or downloaded." });
    } finally {
      pending = false;
    }
  }

  async function install(authorized) {
    if (!authorized()) throw new Error("Finish active work before installing an update.");
    if (pending || !installer || state.status !== "ready") throw new Error("There is no verified update ready to install.");
    pending = true;
    try {
      if (!await verify(installer.file, { fingerprint, version: installer.version })) {
        installer = null;
        set("failed", { error: "The update’s publisher signature or version could not be verified." });
        throw new Error(state.error);
      }
      if (!authorized()) throw new Error("Finish active work before installing an update.");
      set("installing", { version: installer.version });
      updater.quitAndInstall(false, true);
    } finally {
      pending = false;
    }
  }

  return { check, install, status: () => state };
}

module.exports = { updateFeed, createUpdateController, verifyWindowsInstaller };
