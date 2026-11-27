#!/usr/bin/env node
/**
 * Vendor-side license tool. NOT shipped inside the app.
 *
 *   node tools/make-license.js --init-keypair <folder>
 *       Creates <folder>/private.pem (keep secret, never commit) and prints
 *       the PUBLIC key to paste into backend/licensePublicKey.js.
 *
 *   SENOVA_LICENSE_PRIVATE_KEY_PATH=/secure/private.pem \
 *   node tools/make-license.js --gym "Fit Zone" --plan ANNUAL --expires 2026-12-31 [--issued 2026-01-01]
 *       Prints a license key for the customer to paste into the app.
 *
 * The private key is only ever read from the path in the environment variable.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { signLicense } = require("../backend/license.js");
const { localDateStr, isDateStr } = require("../shared/dates.js");

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function initKeypair(folder) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  fs.mkdirSync(folder, { recursive: true });
  const privatePath = path.join(folder, "private.pem");
  if (fs.existsSync(privatePath)) fail(`${privatePath} already exists. Refusing to overwrite it.`);
  fs.writeFileSync(privatePath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  console.log(`Private key written to ${privatePath}. Keep it secret and OUT of the repository.\n`);
  console.log("Paste this PUBLIC key into backend/licensePublicKey.js:\n");
  console.log(publicKey.export({ type: "spki", format: "pem" }));
}

function makeLicense() {
  const keyPath = process.env.SENOVA_LICENSE_PRIVATE_KEY_PATH;
  if (!keyPath) fail("Set SENOVA_LICENSE_PRIVATE_KEY_PATH to the path of your private.pem.");
  const gymName = arg("gym");
  const plan = arg("plan");
  const expiresAt = arg("expires");
  const issuedAt = arg("issued") || localDateStr();
  if (!gymName || !plan) fail("--gym and --plan are required.");
  if (!isDateStr(expiresAt) || !isDateStr(issuedAt)) fail("--expires (and --issued) must be YYYY-MM-DD.");
  if (expiresAt < issuedAt) fail("--expires is before the issue date.");
  const privateKeyPem = fs.readFileSync(keyPath, "utf8");
  console.log(signLicense({ gymName, plan, issuedAt, expiresAt }, privateKeyPem));
}

const initFolder = arg("init-keypair");
if (initFolder) initKeypair(initFolder);
else makeLicense();
