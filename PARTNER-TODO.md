# Partner TODO: testing and release steps

Branch: `fix/production-hardening` (version 1.0.0-beta.1). Code is written and unit-tested on Linux (`npm test`: 124 pass). **Nothing has been tested on Windows, with a real phone, or with real WhatsApp yet.** That is your job. Write down every failure with the exact error text or a screenshot.

## 0. What you need

- A Windows 10/11 PC to build the installer.
- A second, clean Windows VM or PC (no Node, no dev tools) to test the installed app.
- A third PC or Windows user for the restore test (step 9 in the checklist).
- A spare phone with a spare WhatsApp number (NOT a personal number) and a USB webcam.

## 1. Build on Windows

1. Install Node 22+, Git, and (only if `npm install` fails on the native module) Visual Studio Build Tools with the "Desktop development with C++" workload.
2. `git clone https://github.com/NaveenChavan/SENOVA-GYM-SYSTEM` then `git checkout fix/production-hardening`.
3. `npm install`
4. Create the license key pair ONCE (keep the folder outside the repo, never commit it):
   `node tools/make-license.js --init-keypair C:\senova-keys`
   Paste the printed PUBLIC key into `backend/licensePublicKey.js` (do not commit the private key). Give `private.pem` only to Naveen.
5. `npm run lint`, `npm test`, `npm run build`: all must pass.
6. `npm run dist`. The installer is in `release\SENOVA Gym Setup 1.0.0-beta.1.exe`.
   If it fails, send the full error text.

## 2. Smoke test on the clean VM

Follow `docs/SMOKE-TEST.md` (13 steps). Tick each one. For each step write: passed / failed / what you saw.

Extra things to note:
- Which prompt appears when you run the installer: SmartScreen ("Windows protected your PC") or Smart App Control (blocked, no "Run anyway")? Send a screenshot. Details in `docs/PACKAGING.md`.
- Does WhatsApp linking work with Chrome? With only Edge installed?
- Where exactly is the data folder? The pinned folder is `%APPDATA%\senova-gym` on Windows and `~/.config/senova-gym` on Linux. Hari must verify the real folder on the first installed build (UNVERIFIED until then) and write down what he saw.

## 3. Things to try to break

- Add 5 members quickly, then check the WhatsApp tab: messages must go one at a time, about 20 to 45 seconds apart.
- Turn off the internet while WhatsApp is connected, then add a member: the toast must say the bill was not sent, and the WhatsApp tab must show it as failed with a Retry button. Turn the internet back on and press Retry.
- Renew a member twice, collect dues, delete the member. Reports > Revenue must still show all the money.
- Add a plan called "Gold 1500" with 45 days and a price. Register a member on it: expiry must be join date + 45 days.
- On a member's expiry day (set the PC date), face scan and phone check-in must still let them in. The day after, they must be denied.
- Try a wrong passphrase on restore: plain error, nothing changes.
- Start the app a second time: the first window comes to the front.
- Let the trial run out (move the PC date 31 days ahead): banner "view and export only", adding a member is refused, reports and exports still work, nothing is deleted. Then paste a license key made with `tools/make-license.js` and confirm it unlocks.
- Unplug the webcam, open Face Scan: the error must be readable.

Make a test license key:
```
set SENOVA_LICENSE_PRIVATE_KEY_PATH=C:\senova-keys\private.pem
node tools\make-license.js --gym "Test Gym" --plan ANNUAL --expires 2026-12-31
```

## 4. Small jobs that are still open

- Add an app icon: put a 256x256 `build/icon.ico` in the repo (none exists yet).
- Decide whether to buy a code-signing certificate. Unsigned installers show warnings; Smart App Control may block them completely. Signing uses env vars `CSC_LINK` and `CSC_KEY_PASSWORD`.
- `AttendancePage.jsx` has one old lint warning (unused `refreshMembers`). Remove that line.
- If Windows testers hit the "Could not unlock the local database encryption key" dialog after moving data between PCs, that is expected: use Backup and Restore.

## 5. Reporting

Create a GitHub issue per failure (or one list in a file) with: step number, what you did, what happened, what you expected, screenshot or error text, Windows version. Send it to Naveen. Fixes go on this branch, not on `main`.

## 6. Not for now (planned later)

Freeze extends expiry, staff PIN and roles, CSV import, dues dashboard, UPI QR and receipts, churn list, owner's night summary, enquiry list, kiosk mode with liveness, plan generator, WhatsApp Cloud API. Do not start these before the smoke test is clean.
