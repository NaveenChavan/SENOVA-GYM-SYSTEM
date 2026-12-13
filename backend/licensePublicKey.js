/**
 * Ed25519 PUBLIC key used to verify license keys (PEM, SPKI).
 *
 * null means "not configured yet": licenses cannot be activated and `npm run
 * dist` refuses to build (scripts/check-license-key.js). Generate the key pair
 * with `node tools/make-license.js --init-keypair <secure folder>`, paste the
 * printed PUBLIC key here, and keep private.pem OUTSIDE this repository.
 */
const LICENSE_PUBLIC_KEY_PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAdGvedFprEDMzkGFvJXImcRTz5y3eHCRuxMYsAraGAK8=\n-----END PUBLIC KEY-----\n";

module.exports = { LICENSE_PUBLIC_KEY_PEM };
