export const PHOTO_CONSENT_VERSION = "draft-2026-12-06";
export const PHOTO_CONSENT_NOTICE = "The gym uses a photo and face-matching measurements for attendance. The app stores them on the gym’s computer. You can check in by name or phone instead and ask the gym to export or erase your data.";

export function photoConsentRecord(granted, hasFaceData, now = new Date()) {
  if (granted !== true) {
    if (hasFaceData) throw new Error("Record the member’s consent before saving a photo or face data.");
    return { consentAt: null, consentVersion: null };
  }
  return { consentAt: now.toISOString(), consentVersion: PHOTO_CONSENT_VERSION };
}
