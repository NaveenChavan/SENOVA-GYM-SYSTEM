# Packaging the Windows installer

## Build

Build on a **Windows x64** machine (the native SQLite module must be built for Windows).

```powershell
npm ci
npm run dist
```

Output: `release/SENOVA Gym Setup 1.0.0-beta.1.exe` (NSIS, x64, per-user, lets the user pick the folder).

- `npm run dist` stops early if `backend/licensePublicKey.js` has no public key (a build without it can never activate a license).
- The committed public key is used to verify owner-issued offline licences and Owner PIN reset codes. The Windows tester does not need private signing material.
- `npm run pack` makes an unpacked app folder in `release/` for quick checks.
- The app version comes from `package.json` (`1.0.0-beta.1`).
- What is packaged: `main.js`, `preload.js`, `db.js`, `crypto.js`, `backend/`, `shared/`, `src/services/cameraServer.js` and `dist/` (which already contains `models/` and `vendor/` copied from `public/`). The native `better_sqlite3.node` is unpacked from the asar (`asarUnpack`).
- Uninstall keeps the customer's data (`deleteAppDataOnUninstall: false`). A0-T7 pins the data folder to `%APPDATA%\senova-gym` on Windows and `~/.config/senova-gym` on Linux. Hari must verify the real folder on the first installed build (UNVERIFIED until then).
- At-rest database protection depends on the OS credential store. A new packaged installation cannot create a database without protected key storage. A compatible existing fallback database can still open with a persistent warning. Its reproducible key does not provide reliable at-rest protection.
- `build/icon.ico` is a multi-size placeholder made from the current SENOVA logo. Verify the icon in Windows Explorer and the installed shortcut.

## Code signing

Nothing is signed by default and no certificate is created here. electron-builder signs automatically when these environment variables are set before `npm run dist`:

| Variable | Meaning |
|---|---|
| `CSC_LINK` | path or base64 of the `.pfx` certificate |
| `CSC_KEY_PASSWORD` | the certificate password |

## Unsigned builds on customer PCs (Smart App Control / SmartScreen)

Microsoft Defender SmartScreen can warn about an unsigned or unfamiliar installer. Windows 11 Smart App Control can block installers it cannot trust. Confirm the result on a clean Windows test profile and use a signed installer for stable distribution. [Microsoft Smart App Control FAQ](https://support.microsoft.com/en-gb/windows/security/threat-malware-protection/smart-app-control-frequently-asked-questions)

## Windows verification

Linux checks validate the installed electron-builder schema and the ICO file. Windows x64 installer generation, signing, first run, native SQLite loading, and uninstall/reinstall remain **UNVERIFIED**. Use a disposable Windows profile. Create a verified sample backup, uninstall and reinstall, and confirm the sample database remains in the pinned data folder. Test Owner PIN recovery and restore into a separate disposable profile.

Start with the [Windows test handoff for Hari and Codex](HARI-WINDOWS-TEST.md). The manual **Windows test installer** GitHub Actions workflow can produce a short-lived unsigned test artifact with a SHA-256 checksum. Run it only within the account's available Actions allowance.

## Chrome / Edge

WhatsApp linking uses the PC's Chrome or Edge (the app does not download a browser). Edge is installed on Windows 10/11 by default. If neither is found, the WhatsApp tab says so.
