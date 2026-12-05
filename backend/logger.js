/**
 * Rotating file logger (D-22).
 *
 * Writes `${ISO-UTC} ${LEVEL} ${message}` to <dir>/app.log and rotates by size
 * to app.1.log … app.<maxFiles-1>.log (5 × 1 MB by default). Every line is
 * passed through maskPhones() first: support logs must never contain a full
 * phone number, stack trace included. Photos/face descriptors are never logged
 * by callers.
 *
 * No Electron dependency: main.js passes app.getPath("userData")/logs, tests
 * pass a temp directory. If the directory cannot be created the caller falls
 * back to console rather than blocking startup.
 */
const fs = require("fs");
const path = require("path");

const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_FILES = 5;
const BASE_NAME = "app.log";

/** 10–13 digit runs -> first 2 + "****" + last 2, e.g. 9876543210 -> 98****21. */
function maskPhones(text) {
  return String(text).replace(/\b\d{10,13}\b/g, (digits) => `${digits.slice(0, 2)}****${digits.slice(-2)}`);
}

function formatPart(part) {
  if (typeof part === "string") return part;
  if (part instanceof Error) return part.stack || `${part.name}: ${part.message}`;
  if (part === undefined) return "undefined";
  if (part === null) return "null";
  try {
    return JSON.stringify(part);
  } catch {
    return String(part);
  }
}

function fileNameFor(index) {
  return index === 0 ? BASE_NAME : `app.${index}.log`;
}

function createLogger({
  dir,
  maxBytes = DEFAULT_MAX_BYTES,
  maxFiles = DEFAULT_MAX_FILES,
  now = () => new Date(),
  echo = true,
} = {}) {
  if (typeof dir !== "string" || !dir) throw new Error("createLogger requires a directory.");
  if (!Number.isInteger(maxFiles) || maxFiles < 1) throw new Error("maxFiles must be a positive integer.");
  if (!Number.isInteger(maxBytes) || maxBytes < 1) throw new Error("maxBytes must be a positive integer.");

  fs.mkdirSync(dir, { recursive: true });
  const currentPath = path.join(dir, BASE_NAME);

  function rotate() {
    fs.rmSync(path.join(dir, fileNameFor(maxFiles - 1)), { force: true });
    for (let i = maxFiles - 2; i >= 0; i--) {
      const from = path.join(dir, fileNameFor(i));
      if (fs.existsSync(from)) fs.renameSync(from, path.join(dir, fileNameFor(i + 1)));
    }
  }

  function write(level, parts) {
    const message = maskPhones(parts.map(formatPart).join(" "));
    const line = `${now().toISOString()} ${level} ${message}\n`;
    const size = fs.existsSync(currentPath) ? fs.statSync(currentPath).size : 0;
    if (size > 0 && size + Buffer.byteLength(line, "utf8") > maxBytes) rotate();
    fs.appendFileSync(currentPath, line, "utf8");
    if (echo) {
      const sink = level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.info;
      sink.call(console, line.trimEnd());
    }
  }

  return {
    filePath: currentPath,
    info: (...parts) => write("INFO", parts),
    warn: (...parts) => write("WARN", parts),
    error: (...parts) => write("ERROR", parts),
  };
}

module.exports = { maskPhones, createLogger, DEFAULT_MAX_BYTES, DEFAULT_MAX_FILES };
