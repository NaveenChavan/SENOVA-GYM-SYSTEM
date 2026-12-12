const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const exec = promisify(execFile);
async function runAdb(args) {
  try {
    return (await exec("adb", args, { timeout: 8000, maxBuffer: 64 * 1024, windowsHide: true })).stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Android Platform Tools (adb) are not installed or not on PATH.");
    if (/more than one/i.test(error.stderr || "")) throw new Error("Disconnect other Android phones and try again.");
    throw new Error("Could not connect to an authorized Android phone. Check the cable and accept the USB debugging prompt.");
  }
}

function createAndroidCapture(run = runAdb) {
  async function detect() {
    const serial = (await run(["-d", "get-serialno"])).trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(serial) || serial === "unknown") throw new Error("No authorized Android phone was found.");
    return serial;
  }

  async function open(url, stillActive = () => true) {
    const route = /^http:\/\/localhost:(\d{1,5})\/capture\/[a-f0-9-]{36}$/.exec(url);
    if (!route || Number(route[1]) < 1 || Number(route[1]) > 65535) throw new Error("Invalid USB capture address.");
    const serial = await detect();
    if (!stillActive()) throw new Error("This phone capture session was closed.");
    const port = `tcp:${route[1]}`;
    const command = (...args) => run(["-s", serial, ...args]);
    const cleanup = async () => { await command("reverse", "--remove", port).catch(() => {}); };
    await command("reverse", "--no-rebind", port, port);
    try {
      if (!stillActive()) throw new Error("This phone capture session was closed.");
      const result = await command("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url);
      if (/error:|unable to resolve/i.test(result)) throw new Error("No browser could open the capture page on the Android phone.");
      return cleanup;
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  return { detect, open };
}

module.exports = { createAndroidCapture };
