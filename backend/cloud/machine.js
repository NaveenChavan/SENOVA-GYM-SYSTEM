const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const os = require("node:os");

const MACHINE_SALT = "senova-gym machine identity v1";
const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function readMachineGuid() {
  return execFileSync("reg.exe", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
    { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
}

function getMachineHash({ platform = process.platform, readRegistry = readMachineGuid, hostname, username } = {}) {
  let identity;
  if (platform === "win32") {
    try {
      const guid = /^\s*MachineGuid\s+REG_SZ\s+(\S+)\s*$/im.exec(readRegistry())?.[1];
      if (!guid || !GUID.test(guid)) throw new Error("Invalid identity.");
      identity = guid.toLowerCase();
    } catch {
      throw new Error("Windows could not provide this PC’s machine identity.");
    }
  } else {
    identity = `${hostname ?? os.hostname()}\0${username ?? os.userInfo().username}`;
  }
  return createHash("sha256").update(MACHINE_SALT).update("\0").update(identity).digest("hex");
}

module.exports = { getMachineHash };
