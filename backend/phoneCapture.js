const { randomInt, timingSafeEqual } = require("node:crypto");

const MAX_WRONG_CODES = 5;

function createPairingCode(random = randomInt) {
  return String(random(10_000)).padStart(4, "0");
}

function bindCaptureAddress(session, address) {
  if (!address || (session.captureAddress && session.captureAddress !== address)) return null;
  return { ...session, captureAddress: address };
}

function safeMatch(input, expected) {
  if (typeof input !== "string" || input.length !== expected.length) return false;
  const supplied = Buffer.from(input);
  const target = Buffer.from(expected);
  return supplied.length === target.length && timingSafeEqual(supplied, target);
}

function checkPhonePairing(session, address, token, code) {
  if (session.wrongAttempts >= MAX_WRONG_CODES) return { status: 410, error: "This pairing session has ended." };
  if (!address || session.captureAddress !== address) return { status: 403, error: "Open the capture page on this phone first." };
  if (!safeMatch(token, session.token)) return { status: 401, error: "Invalid capture token." };
  if (safeMatch(code, session.pairingCode)) return { ok: true };
  const wrongAttempts = session.wrongAttempts + 1;
  const expired = wrongAttempts >= MAX_WRONG_CODES;
  return { status: expired ? 410 : 401, wrongAttempts, expired,
    error: expired ? "Too many incorrect pairing codes. Ask staff for a new QR code." : "Incorrect pairing code." };
}

module.exports = { createPairingCode, bindCaptureAddress, checkPhonePairing };
