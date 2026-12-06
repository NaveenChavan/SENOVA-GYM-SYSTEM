const { test } = require("node:test");
const assert = require("node:assert/strict");
const { bindCaptureAddress, checkPhonePairing, createPairingCode } = require("../backend/phoneCapture.js");
const { phoneCaptureAllowed } = require("../shared/photoConsent.js");

const initial = { pairingCode: "0123", token: "fixture-token", captureAddress: null, wrongAttempts: 0 };

test("phone capture is off unless the saved setting is the boolean true", () => {
  for (const state of [undefined, null, {}, { allowPhonePhotoCapture: false }, { allowPhonePhotoCapture: "true" }]) {
    assert.equal(phoneCaptureAllowed(state), false);
  }
  assert.equal(phoneCaptureAllowed({ allowPhonePhotoCapture: true }), true);
});

test("only the first capture-page address is paired and forwarded headers cannot substitute for it", () => {
  const first = bindCaptureAddress(initial, "192.0.2.1");
  assert.equal(initial.captureAddress, null);
  assert.equal(first.captureAddress, "192.0.2.1");
  assert.equal(bindCaptureAddress(first, "192.0.2.1").captureAddress, "192.0.2.1");
  assert.equal(bindCaptureAddress(first, "192.0.2.2"), null);
  assert.equal(checkPhonePairing(initial, "192.0.2.1", initial.token, "0123").status, 403);
  assert.equal(checkPhonePairing(first, "192.0.2.2", first.token, "0123").status, 403);
});

test("invalid tokens do not spend guesses and the fifth wrong code ends the session", () => {
  let session = bindCaptureAddress(initial, "192.0.2.1");
  assert.equal(checkPhonePairing(session, session.captureAddress, "bad-token", "0123").status, 401);
  assert.equal(checkPhonePairing(session, session.captureAddress, session.token, "0123").ok, true);
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const result = checkPhonePairing(session, session.captureAddress, session.token, "9999");
    assert.equal(result.wrongAttempts, attempt);
    assert.equal(result.expired, attempt === 5);
    session = { ...session, wrongAttempts: result.wrongAttempts };
  }
  assert.equal(checkPhonePairing(session, session.captureAddress, session.token, "0123").status, 410);
});

test("desktop pairing codes are four digits including leading zeroes", () => {
  assert.equal(createPairingCode(() => 7), "0007");
  assert.match(createPairingCode(), /^\d{4}$/);
});
