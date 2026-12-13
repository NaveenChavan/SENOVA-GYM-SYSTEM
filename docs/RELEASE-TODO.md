# SENOVA release checklist

Status as of 13 December 2026. Use this list to decide whether the next build is suitable for Hari, a pilot gym, or general release.

## 1. Source and Windows release candidate

- [x] Validate the desktop build and its automated IPC, ledger, backup and login checks on Linux.
- [ ] Confirm that the intended source and Windows testing guide are on GitHub `main`. Record the exact commit and CI result.
- [ ] Build the Windows x64 NSIS installer on Windows. Use the manual GitHub artifact job within the account's available Actions allowance, or build locally with `npm run dist`. Record the commit, file hash and signature status.
- [ ] Hari completes the [Windows test guide](HARI-WINDOWS-TEST.md) on a disposable standard Windows profile and restores into a second test profile. Record Windows version, installer hash, sample counts and results.
- [ ] Verify the release privacy notice, software licence and consent wording before customer use. Include backup expiry and what happens when restoring a backup made before member erasure. Review translations used in the pilot.

## 2. Offline pilot

- [x] Verified local backup and recovery drill in Linux Electron. A separate synthetic R2 drill verified an encrypted backup, restore and isolation against the live private bucket through a local Worker.
- [x] Owner tools issue machine-bound offline licences and 24-hour Owner PIN reset codes. The Windows redemption and signed-release checks are still open.
- [ ] Verify the packaged app runs offline, preserves data on uninstall/reinstall, enforces Owner and Staff permissions, and recovers a forgotten Owner PIN. Run with the production public verification key and owner-issued test grants.
- [ ] Verify the money and member workflows with dummy data. Cover registration with and without a photo, renewal, partial payment, collection, correction and receipt export. Compare the ledger to Reports. Confirm that a failed form submission preserves the draft.
- [ ] Verify the on-site hardware. Test built-in and USB cameras, phone pairing over a private network and the attendance kiosk. Exercise liveness with a printed photo and a phone screen. Record results for each tested device.
- [ ] If WhatsApp is included, use a spare account and controlled test recipient. Verify opt-out, recipient changes, pacing, retry and reconnect. Keep real messaging off while collecting the Windows baseline.
- [ ] Before a customer pilot, resolve any reproducible money, member-data or recovery issue. Confirm who handles support, offline licence issuance, backups and restores. Start with one gym and expand to two or three after review.

## 3. Hosted accounts and cloud backups

- [x] The production Worker, D1 and private Standard R2 bucket are provisioned. Synthetic compressed backup storage and recovery on live R2 passed.
- [x] The Firebase browser login page builds and previews locally. Google and email/password are enabled in Firebase.
- [ ] Review Cloudflare usage and approve the production rollout within the current spending constraint. R2's included allowance has no R2-specific hard spending cap. Customer upload is currently off. A separate hosted Worker rollout must keep the bucket private and admin routes closed unless authorized separately.
- [ ] Verify the hosted desktop Google OAuth code exchange, license activation and fresh re-authentication for PIN recovery. Browser Firebase sign-in has its own flow.
- [x] Deploy the separate account page to its HTTPS hostname. Authorize that hostname in Firebase, require a 15-character minimum password, verify email enumeration protection and reduce the Identity Toolkit per-user request quota.
- [x] Verify live Email and Google sign-in, email verification, account linking, sign-out and reset email delivery with the owner's test account. A synthetic invalid sign-in returned a generic error.
- [ ] Complete the password-reset link once with a separate test account and sign in with the replacement password.
- [ ] Use two synthetic accounts to verify signed production upload/download, cross-account refusal, interrupted transfers, checksum enforcement, quota limits and restore on a second profile. Compare member count, payment count and payment sum. Enable retention only after recovery passes.
- [ ] Configure monitoring, usage alerts, expiry cleanup, R2 credential rotation, D1 recovery/export and an incident rollback procedure. See the [deployment checklist](DEPLOYMENT-TODO.md).

## 4. Wider release and paid service

- [ ] Complete the clean Windows install/restore matrix, sign the installer and verify its publisher. Publish signed stable and beta feeds, then test rejection of an unsigned or mismatched update and rollback.
- [ ] Complete the Cloudflare release website, downloads, pricing, privacy, terms and support. Keep marketing sign-in separate from local gym roles and desktop activation.
- [ ] Complete billing and subscription lifecycle handling before automated paid onboarding. Test activation, renewal, failed payment, expiry, cancellation and operator recovery. Review any paid service with the owner before enabling it.
- [ ] Review the portable release candidate on the exact commit, including dependency audit, credential scan, access controls, backup recovery and migration rollback. Record the owner sign-off before customer distribution.

See [Build Progress](BUILD-PROGRESS.md) for executed checks and [Owner verification](OWNER-TODO.md) for approvals and device-specific tests.
