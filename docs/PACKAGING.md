# Packaging the Windows installer

## Build

Build on a **Windows x64** machine (the native SQLite module must be built for Windows).

```
npm install
node tools/make-license.js --init-keypair <folder OUTSIDE this repo>   # once; paste the PUBLIC key into backend/licensePublicKey.js
npm run dist
```

Output: `release/SENOVA Gym Setup 1.0.0-beta.1.exe` (NSIS, x64, per-user, lets the user pick the folder).

- `npm run dist` stops early if `backend/licensePublicKey.js` has no public key (a build without it can never activate a license).
- `npm run pack` makes an unpacked app folder in `release/` for quick checks.
- The app version comes from `package.json` (`1.0.0-beta.1`).
- What is packaged: `main.js`, `preload.js`, `db.js`, `crypto.js`, `backend/`, `shared/`, `src/services/cameraServer.js` and `dist/` (which already contains `models/` and `vendor/` copied from `public/`). The native `better_sqlite3.node` is unpacked from the asar (`asarUnpack`).
- Uninstall keeps the customer's data (`deleteAppDataOnUninstall: false`). A0-T7 pins the data folder to `%APPDATA%\senova-gym` on Windows and `~/.config/senova-gym` on Linux. Hari must verify the real folder on the first installed build (UNVERIFIED until then).
- At-rest database protection depends on the OS credential store. A new packaged installation cannot create a database without protected key storage. A compatible existing fallback database can still open with a persistent warning. Its reproducible key does not provide reliable at-rest protection.
- No app icon is configured yet (there is no `.ico` in the repo). Add `build/icon.ico` (256x256) to get one.

## Code signing

Nothing is signed by default and no certificate is created here. electron-builder signs automatically when these environment variables are set before `npm run dist`:

| Variable | Meaning |
|---|---|
| `CSC_LINK` | path or base64 of the `.pfx` certificate |
| `CSC_KEY_PASSWORD` | the certificate password |

## Unsigned builds on customer PCs (Smart App Control / SmartScreen)

This is from general knowledge of Windows behaviour, not tested here. Confirm against Microsoft's documentation before promising anything to customers.

- **SmartScreen** (Windows 10/11): an unsigned installer shows "Windows protected your PC". The user clicks *More info*, then *Run anyway*. A signed build with a good reputation avoids this.
- **Smart App Control** (Windows 11, only on some fresh installs): when it is on, it can block unsigned apps with no *Run anyway* option. The customer would have to turn Smart App Control off in Windows Security, and Windows does not let them turn it back on later. A trusted code-signing certificate is the real fix.
- For the beta: test on a clean Windows 11 VM, record which of the two you see, and tell testers to expect it.

## Chrome / Edge

WhatsApp linking uses the PC's Chrome or Edge (the app does not download a browser). Edge is installed on Windows 10/11 by default. If neither is found, the WhatsApp tab says so.
