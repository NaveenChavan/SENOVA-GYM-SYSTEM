# Packaged-build smoke test (clean Windows VM)

Use a fresh Windows 10/11 VM with no Node, no dev tools. Tick each line and write down what you saw. Second VM (or second Windows user) is needed for step 9.

1. [ ] Copy the installer over. Note any SmartScreen / Smart App Control prompt (see `docs/PACKAGING.md`).
2. [ ] Install and start from a normal Windows user account with working OS credential storage. On a disposable profile without credential storage, verify that packaged startup shows the key-storage message and leaves both `gym.db` and `enc.key` absent.
3. [ ] Onboarding: enter gym details, choose "Start 30-Day Free Trial". Dashboard opens. Settings > License shows about 30 days left.
4. [ ] Add a member with a built-in or USB camera photo after recording consent. If the Android phone has USB Webcam mode, select it and verify that it appears in the camera list. Choose Pair with phone and test the QR and four-digit code on a private staff network or phone hotspot. Cancel a fresh session and check its link stops working. Bill toast says "queued" or "not sent: WhatsApp disconnected".
5. [ ] Attendance > Face Scan: models load, the member is recognised, attendance is marked. Phone-number check-in works too. A member whose expiry is today is still allowed in.
6. [ ] WhatsApp tab: QR appears (Chrome/Edge found) or the "Chrome or Edge not found" message. Scan with a spare phone: status CONNECTED. Add a member: the message appears in the history as sent, about 20 to 45 seconds apart if several are queued.
7. [ ] Renew a member twice and collect dues once. Reports > Revenue shows the sum of all payments. Delete a member: revenue does not change.
8. [ ] Settings > Backup: create a backup with a passphrase. Close the app, start it again: data is still there. Turn on automatic backup; a `senova-auto-*.senovabackup` file appears.
9. [ ] On a second PC (or Windows user): install, finish onboarding, Settings > Restore From Backup, pick the file, enter the passphrase. App restarts with the first PC's members and payments. A wrong passphrase gives a plain error and changes nothing.
10. [ ] Start a second copy of the app: the first window comes to the front, no second window opens.
11. [ ] Export a report as PDF and CSV; open both.
12. [ ] Uninstall from Windows Settings. Check the pinned data folder still exists: `%APPDATA%\senova-gym` on Windows, `~/.config/senova-gym` on Linux. Hari must verify the real folder on the first installed build (UNVERIFIED until then). Reinstall: members are still there.
13. [ ] License: with a key made by `tools/make-license.js`, paste it in Settings; status shows Licensed. Change the PC date forward past the expiry: the app shows the "view and export only" banner and refuses new members.
