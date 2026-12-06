export const PHOTO_CONSENT_VERSION = "draft-2026-12-07.1";
export const PHONE_CAPTURE_OFF_MESSAGE = "Phone capture is off. Enable it in Settings (owner)";
export const PHONE_CAPTURE_NETWORK_WARNING = "Phone photo capture uses unencrypted HTTP. Use only on a private staff network or phone hotspot, not on member Wi-Fi.";
export const PHOTO_CONSENT_NOTICE = `The gym uses a photo and face-matching measurements for attendance. The app stores them on the gym’s computer. You can check in by name or phone instead and ask the gym to export or erase your data. Erasure removes data from the active database. Existing backups may still contain it until they expire. ${PHONE_CAPTURE_NETWORK_WARNING}`;

export function phoneCaptureAllowed(settings) {
  return settings?.allowPhonePhotoCapture === true;
}

export function photoConsentRecord(granted, hasFaceData, now = new Date()) {
  if (granted !== true) {
    if (hasFaceData) throw new Error("Record the member’s consent before saving a photo or face data.");
    return { consentAt: null, consentVersion: null };
  }
  return { consentAt: now.toISOString(), consentVersion: PHOTO_CONSENT_VERSION };
}
