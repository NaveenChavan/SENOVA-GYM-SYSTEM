/**
 * Finds a Chromium-based browser for whatsapp-web.js (puppeteer).
 * Order: puppeteer's own downloaded Chrome, then an installed Chrome / Edge.
 * Returns an executable path, or null when nothing usable is installed.
 */
const fs = require("fs");

function windowsCandidates(env) {
  const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
  const relative = [
    "\\Google\\Chrome\\Application\\chrome.exe",
    "\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  return relative.flatMap((rel) => roots.map((root) => `${root}${rel}`));
}

const MAC_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];
const LINUX_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
];

function candidatesFor(platform, env) {
  if (platform === "win32") return windowsCandidates(env);
  if (platform === "darwin") return MAC_CANDIDATES;
  return LINUX_CANDIDATES;
}

function findBrowserExecutable({ puppeteerPath, platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  const candidates = [puppeteerPath, ...candidatesFor(platform, env)].filter(Boolean);
  return candidates.find((p) => exists(p)) || null;
}

/** puppeteer's bundled Chrome path, or undefined when it is not installed/resolvable. */
function puppeteerChromePath() {
  try {
    return require("puppeteer").executablePath();
  } catch {
    return undefined;
  }
}

module.exports = { findBrowserExecutable, puppeteerChromePath, candidatesFor };
