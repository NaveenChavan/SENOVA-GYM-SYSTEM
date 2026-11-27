/** `npm run dist` runs this first: a build without a license public key cannot activate any license. */
const { LICENSE_PUBLIC_KEY_PEM } = require("../backend/licensePublicKey.js");

if (!LICENSE_PUBLIC_KEY_PEM) {
  console.error(
    "\nBuild stopped: backend/licensePublicKey.js has no public key.\n" +
      "Run `node tools/make-license.js --init-keypair <secure folder outside the repo>`,\n" +
      "paste the printed PUBLIC key into backend/licensePublicKey.js, then build again.\n",
  );
  process.exit(1);
}
