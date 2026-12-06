const { indianMobileDigits } = require("../shared/phone.js");
const { clockMinutes } = require("../shared/quietHours.js");

const DEFAULT_CONFIG = { enabled: false, at: "18:00", phone: "" };

function normalizeOwnerSummaryConfig(config) {
  if (typeof config?.enabled !== "boolean" || clockMinutes(config.at) === null) {
    throw new Error("Choose a valid daily summary time.");
  }
  const phone = indianMobileDigits(config.phone);
  if (!phone && (config.enabled || config.phone)) throw new Error("Enter the Owner’s valid Indian mobile number for the daily summary.");
  return { enabled: config.enabled, at: config.at, phone: phone || "" };
}

function readOwnerSummaryConfig(db) {
  const stored = db.prepare("SELECT value FROM app_state WHERE key = 'ownerDailySummary'").pluck().get();
  if (!stored) return DEFAULT_CONFIG;
  try {
    return normalizeOwnerSummaryConfig(JSON.parse(stored));
  } catch {
    return DEFAULT_CONFIG;
  }
}

function saveOwnerSummaryConfig(db, config) {
  const value = JSON.stringify(normalizeOwnerSummaryConfig(config));
  db.prepare(`INSERT INTO app_state (key, value) VALUES ('ownerDailySummary', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE app_state.value IS NOT excluded.value`).run(value);
}

module.exports = { readOwnerSummaryConfig, saveOwnerSummaryConfig };
