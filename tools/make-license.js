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
 *       Prints a legacy license key.
 *
 *   node tools/make-license.js --owner-pin-reset <PC ID>
 *   node tools/make-license.js --offline-license <PC ID> --account <ID> --email <email> --plan <plan> --days <n>
 *       Prints a machine-bound grant using SENOVA_LICENSE_PRIVATE_KEY_PATH.
 *
 * The private key is only ever read from the path in the environment variable.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { signLicense } = require("../backend/license.js");
const { LICENSE_PUBLIC_KEY_PEM } = require("../backend/licensePublicKey.js");
const { localDateStr, isDateStr } = require("../shared/dates.js");
const { issueOwnerPinReset, issueOfflineLicense } = require("./offline-grants.js");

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

function readGrantKey() {
  const keyPath = process.env.SENOVA_LICENSE_PRIVATE_KEY_PATH;
  if (!keyPath) throw new Error("Set SENOVA_LICENSE_PRIVATE_KEY_PATH to the owner's signing key file.");
  const key = crypto.createPrivateKey(fs.readFileSync(keyPath));
  const format = { type: "spki", format: "der" };
  if (key.asymmetricKeyType !== "ed25519" || !LICENSE_PUBLIC_KEY_PEM ||
      !crypto.createPublicKey(key).export(format).equals(crypto.createPublicKey(LICENSE_PUBLIC_KEY_PEM).export(format))) {
    throw new Error("This signing key does not match the public key embedded in SENOVA.");
  }
  return key;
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
const modes = ["init-keypair", "owner-pin-reset", "offline-license"].filter((mode) => process.argv.includes(`--${mode}`));
try {
  if (modes.length > 1) throw new Error("Choose one grant or key-generation mode.");
  if (modes[0] === "owner-pin-reset") {
    console.log(issueOwnerPinReset({ machineHash: arg("owner-pin-reset"), privateKey: readGrantKey() }));
  } else if (modes[0] === "offline-license") {
    console.log(issueOfflineLicense({
      machineHash: arg("offline-license"),
      accountId: arg("account"),
      email: arg("email"),
      plan: arg("plan"),
      days: Number(arg("days")),
      privateKey: readGrantKey(),
    }));
  } else if (modes[0] === "init-keypair") {
    if (!initFolder) throw new Error("Provide a directory for the new keypair.");
    initKeypair(initFolder);
  } else {
    makeLicense();
  }
} catch (error) {
  fail(error.message);
}
