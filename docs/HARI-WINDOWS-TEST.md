# SENOVA Windows test handoff for Hari and Codex

## Goal and test boundary

Build and install the SENOVA Gym desktop application on Windows x64. Verify offline operation and recovery using synthetic data, then report the exact build and results to Naveen. Test the installer inside a disposable Windows VM or a dedicated standard Windows user. Use a second disposable user or VM for restore. SENOVA uses a fixed per-user data folder, so a second checkout under the same Windows account does not isolate the database.

- Use sample names, numbers, payments, photos and PINs. Do not open, import, restore over, export or delete a real gym's data.
- Keep production Cloudflare, Firebase, WhatsApp and telemetry disconnected during the baseline. Do not push, deploy, change security settings, or request signing keys. Never publish or paste a reset code, backup passphrase, real customer information or credentials into a report.
- If Git authentication, device access, a signing policy or a destructive step blocks a check, record it and continue the remaining independent work. Keep Windows Defender and Smart App Control protections in place. [Microsoft Smart App Control](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/smart-app-control)

## 1. Get the exact source and check the tools

Use the repository's `main` only after Naveen confirms that the handoff commit is visible. In an existing checkout with a clean working tree, use PowerShell:

```powershell
git status --short
git remote -v
git switch main
git pull --ff-only origin main
git rev-parse HEAD
node --version
npm --version
node -p "process.platform + ' ' + process.arch"
```

For a first checkout, run `git clone https://github.com/NaveenChavan/SENOVA-GYM-SYSTEM.git` in your workspace, then `cd SENOVA-GYM-SYSTEM`. Use Git and Node.js 22.12 or later in the Node 22 line, x64. The private repo requires your existing GitHub access. Preserve any unrelated work if your checkout is dirty. If the required commit has not reached GitHub, mark the source check **BLOCKED**.

## 2. Build or download the installer

From the repository root on Windows, run the commands in order. Stop packaging if a command fails and capture its error.

```powershell
npm ci
npm run lint
npm run check:guards
npm test
npm run dist
Get-ChildItem .\release\*Setup*.exe | Get-FileHash -Algorithm SHA256
Get-ChildItem .\release\*Setup*.exe | Get-AuthenticodeSignature | Select-Object Path, Status
```

Expected output is a Windows x64 NSIS `.exe` in `release\`. Build from a clean Windows environment. If native SQLite compilation needs missing tools, report the actual compiler or node-gyp error. The build already includes the SENOVA public verification key. Leave that key in place and keep all private signing material with Naveen.

If Naveen supplies a **Windows test installer** Actions artifact for the intended commit, extract it and compare the downloaded installer SHA-256 against `SHA256SUMS.txt` in the artifact. Retain the run link. The clean install and restore machines need no Node.js or build tools. An unsigned local test installer can show warnings or be blocked. If policy blocks it, record the Windows message and request a signed artifact.

## 3. Clean install and offline workflows

- [ ] In the disposable standard user, install and launch via the Start menu. Check the app name and shortcut icon. Verify that the app created its own `%APPDATA%\senova-gym\gym.db` and `enc.key` in this test account and opened normally.
- [ ] Set a test Owner PIN and enter synthetic gym details. At activation, choose **Continue offline** when offered. If activation blocks the test, have Naveen privately issue a machine-bound test licence for the displayed PC ID. Keep local backup and daily workflows testable without a network.
- [ ] Create an optional test Staff PIN as Owner. Verify lock/unlock, Owner and Staff separation and lockout after repeated wrong PINs. Staff should be unable to use Owner settings, backup restore, exports or money adjustments.
- [ ] Create one dummy member without a photo. On a ₹1,000 membership enter ₹750 collected and ₹250 due. Collect the ₹250. The verification fixture should end with **1 member, 2 payments and a ₹1,000 ledger sum**. If using different fixture data, record actual counts and sum before backup.
- [ ] Try an incomplete registration and confirm the draft remains. Search the saved member, check in by name/number, reopen the app, and verify that the member and attendance remain. Use a second launch to check that only one instance owns the data.
- [ ] Test renewals, corrections and PDF/CSV exports after completing the baseline recovery checks or on a separate fixture. Check expiry-day attendance, duplicate check-in prevention, payment totals and readability of exported files.

## 4. Backup, recovery and uninstall

- [ ] In the source profile use **Settings → Backup & Restore → Create Backup Now**. Save to a dedicated local test folder and use a disposable passphrase. USB is optional. Enable automatic daily backup in a separate test folder and check its health indicator.
- [ ] Run **Test backup recovery**. The source profile should remain usable. Record the member count, payment count and sum. A wrong passphrase must fail without changing data.
- [ ] Open the installer in the second test user/VM and finish onboarding with a different test Owner PIN. Transfer the encrypted backup through an approved local route. Try a wrong passphrase first. Then select **Restore From Backup** and use the correct one. The app should restart with the source member and ledger totals, and the destination Owner PIN should still work.
- [ ] In the source test profile, uninstall through Windows Settings. Verify its `%APPDATA%\senova-gym` test data remains. Reinstall the same build and check that the fixture still opens. Keep the verified backup until the report is accepted.
- [ ] In a disposable test profile, lock the app and open **Forgot Owner PIN**. Share only the displayed PC ID with Naveen privately for a code. Disconnect networking, redeem the code once, confirm the old PIN fails and the new PIN works, then confirm the same code is refused. Test the code on a second disposable profile or PC only if it reports a different PC ID. Two users on one PC can share a PC ID. Record expiry as **NOT VERIFIED** unless you actually test expiry using a separate disposable environment.

## 5. Hardware cases when available

- [ ] Built-in or USB webcam capture after synthetic consent. Use a non-person fixture for registration photos. For liveness testing, use a consenting test volunteer and protect all resulting data.
- [ ] Phone pairing on a private staff network or hotspot. Verify wrong-code limits, cancellation and expiry. Test supported USB Webcam mode without Android debugging. Observe any Windows firewall or camera permission prompt. Limit permissions to the test environment.
- [ ] Attendance kiosk. Verify successful, duplicate and expired cases. Exit the kiosk and confirm that it returns to a locked app. If no camera is available, mark physical camera and liveness checks **NOT VERIFIED**.
- [ ] Hosted Google activation, Firebase account sign-in and live customer backup are separate deployment checks. Record them **NOT VERIFIED** for the offline run.

## 6. Return a report to Naveen

Return the following in your private handoff. Avoid screenshots that contain member details or secrets.

| Field | Record |
| --- | --- |
| Source | Full Git commit SHA and branch |
| Windows | Edition, version, x64, build/test VM or standard user |
| Installer | File, SHA-256, signature status, artifact/run URL if used |
| Gates | Exit code and output tail for each command run |
| Results | PASS, FAIL, BLOCKED or NOT VERIFIED per checklist item |
| Restore | Source and restored member/payment counts, ledger sum, restart and PIN outcome |
| Problems | Exact steps, expected vs observed, scrubbed error and severity |

A Windows build is ready for owner review only after installation, offline operation, backup recovery and second-profile restore pass. Escalate a newly found data-loss, member exposure or money-integrity issue before further customer testing.
