# Owner verification and inputs

- Review the English, Hindi, and Kannada [member photo consent drafts](PRIVACY-DRAFT.md) with a lawyer and native-language reviewers. Confirm the handling of legacy photos, retention, and the export and erasure policy before a pilot.
- Verify PIN setup, idle lock, explicit lock, Staff restrictions, and restore using a disposable Windows account. Before pilot, configure the release verification public key and use the B2 owner tool to issue a signed offline reset code for that PC. Verify successful recovery while offline, refusal on a second PC, and refusal after reuse or expiry. Test Google PIN recovery with a real linked account once the Worker is available. Confirm account selection alone cannot reset the PIN, and that a fresh sign-in can.
- On the test PC, open a member’s JSON and PDF exports. Confirm the JSON includes the photo and matching measurements when present, and check that the PDF is readable across page breaks.
- Review backup and export retention with the gym. An erased member’s data can remain in existing backups until they expire. Confirm the handling of erasure requests when restoring those backups.
- Ask native Hindi and Kannada speakers to review the WhatsApp billing, reminder, outreach, and summary drafts before selecting either language for a pilot.
- Test phone capture on a private staff network or phone hotspot. It uses unencrypted HTTP. Check that choosing Pair with phone in the capture dialog opens pairing after member consent. Confirm the listener closes when the dialog is cancelled or the session reaches five incorrect codes or five minutes. Confirm front/back capture and the native photo picker on a real phone. On a supported Android phone, connect a data cable, choose Webcam under USB preferences, then check that it appears in Use a webcam. Also test pairing with the same phone hosting the hotspot and over Android USB tethering on Windows or Linux, including with mobile data off if supported. Encryption is deferred because WebCrypto is unavailable over ordinary HTTP and self-signed HTTPS interrupts phone capture. Revisit with an approved JavaScript cryptography library.
- On Windows with a disposable test member, repeat the face check until you see both the blink and turn prompts. Test deliberate blinks and both turns, then try a printed photo, a still phone screen, a second person in frame, and leaving mid-challenge. Check the attendance log after each attempt and record which presentations were rejected. Repeat in typical lighting and with glasses.

- On a Windows test PC, open the attendance kiosk, check the camera and the green, amber, and red results, and confirm closing it or using keyboard shortcuts cannot reveal an unlocked staff screen.

- On a disposable Windows profile with a test Google account, enable cloud backup and test the daily health indicator. Restore a verified v2 backup into a second disposable profile and compare member and payment counts and the ledger sum. Also test the wrong passphrase, a dropped connection, and a download from an account without access.

- Before enabling production auto-updates, supply the Windows signing certificate and bake its SHA-256 certificate fingerprint into `SENOVA_UPDATE_SIGNER_SHA256` in the app defaults. On a disposable Windows PC, verify stable and beta feeds with signed test installers, reject an unsigned or mismatched installer, and confirm that a normal app quit never installs an update.

- Review the in-app privacy draft and supply the final software license agreement before pilot use. Approve the installer icon and complete the clean Windows install/uninstall and recovery-sheet checks in [Packaging](PACKAGING.md).
- Authorize final stable signing materials separately. The assembly here has no production credential or signing certificate.

## Offline recovery and pilot licences

Use the owner's existing Ed25519 private key on the owner workstation. Set `SENOVA_LICENSE_PRIVATE_KEY_PATH` to its local path. Use the PC ID displayed by the app and deliver the output privately to the verified gym owner. The PC ID is a hash. You do not need the Windows MachineGuid. Keep the private key, issued grants, PINs, and passphrases out of Git and test reports.

```text
node tools/make-license.js --owner-pin-reset "<PC ID>"
node tools/make-license.js --offline-license "<PC ID>" --account "<account ID>" --email "<owner email>" --plan pilot --days 7
```

Reset codes are valid for 24 hours and can be used once on that installation. The offline licence excludes cloud backup. Do not issue either grant to someone whose ownership you have not verified.

Use the [release checklist](RELEASE-TODO.md) and [Hari's Windows test guide](HARI-WINDOWS-TEST.md) for the release handoff.

## GitHub push

On 7 December 2026, both authorized pushes to the verified `NaveenChavan/SENOVA-GYM-SYSTEM` origin exited 128. Run these in an authenticated Git session when ready:

```text
git push origin fix/production-hardening integration/full-build
fatal: could not read Username for 'https://github.com': terminal prompts disabled

git push origin --tags
fatal: could not read Username for 'https://github.com': terminal prompts disabled
```

On 13 December 2026, the owner authorized publishing the release handoff to `main`. GitHub confirmed the destination repository and its existing `main`. The terminal push exited 128 without changing the remote branch.

```text
GIT_TERMINAL_PROMPT=0 git push origin HEAD:refs/heads/main
fatal: could not read Username for 'https://github.com': terminal prompts disabled
```

From an authenticated Git session in this checkout, run `git push origin phase/release-t1-windows-handoff:refs/heads/main`. Verify the remote commit before asking Hari to pull. If Git rejects the update as non-fast-forward, inspect the changed remote history before proceeding.
