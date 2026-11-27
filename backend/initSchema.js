/** Applies every additive schema step. The caller snapshots an existing database first. */
const { ensureBaseSchema } = require("./schema.js");
const { ensureLedgerSchema } = require("./ledger.js");
const { ensureMessageLogSchema } = require("./messageLog.js");
const { ensureLicenseSchema } = require("./license.js");

function applyAllSchemas(db) {
  ensureBaseSchema(db);
  ensureLedgerSchema(db);
  ensureMessageLogSchema(db);
  ensureLicenseSchema(db);
}

module.exports = { applyAllSchemas };
