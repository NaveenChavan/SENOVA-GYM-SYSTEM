const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { inspectSafeStorage } = require("../../crypto.js");

const isToken = (token) => typeof token === "string" && /^[A-Za-z0-9_-]{20,512}$/.test(token);

function createSessionStore({ dir, safeStorage }) {
  const file = path.join(dir, "session.bin");
  return {
    canWrite: () => inspectSafeStorage(safeStorage).osProtected,
    read() {
      try {
        if (!inspectSafeStorage(safeStorage).osProtected) return null;
        const token = safeStorage.decryptString(fs.readFileSync(file));
        return isToken(token) ? token : null;
      } catch {
        return null;
      }
    },
    write(token) {
      if (!isToken(token)) throw new Error("The cloud service returned an invalid session token.");
      if (!inspectSafeStorage(safeStorage).osProtected) throw new Error("Google sign-in needs the operating system’s credential store.");
      fs.mkdirSync(dir, { recursive: true });
      const staged = path.join(dir, `session-${randomUUID()}.pending`);
      try {
        fs.writeFileSync(staged, safeStorage.encryptString(token), { mode: 0o600, flag: "wx" });
        fs.renameSync(staged, file);
      } finally {
        fs.rmSync(staged, { force: true });
      }
    },
    clear() { fs.rmSync(file, { force: true }); },
  };
}

module.exports = { createSessionStore };
