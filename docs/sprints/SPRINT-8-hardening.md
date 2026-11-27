# Sprint 8 — Production hardening (branch `fix/production-hardening`)

**Status:** Implemented. Unit-tested and built on Linux. **Not tested on Windows, with a real phone, or with real WhatsApp.**

## Fixed

| Area | Problem | Fix |
|---|---|---|
| Money | Renewal overwrote paid amounts; revenue summed `members.amountPaid`; deleting a member erased revenue | `payments` ledger; revenue = `SUM(payments)`; delete keeps payments; Collect Dues |
| WhatsApp | `startsWith("91")` broke valid numbers; endless overdue messages in a tight loop; bills fire-and-forget; no history | `normalizeIndianPhone`; paced queue, daily cap, overdue limits; real outcome replies; message log + Retry |
| Dates | UTC parse denied members on the last day after 05:30 IST; `toISOString` "today"; plan days guessed from digits | string-date helpers; plans `{name, days, price}` |
| Stability | second instance, silent DB failure, session in app folder, no backup path | single-instance lock, error dialog, `userData/wa-session`, passphrase backup/restore |
| Performance | photos and descriptors in every list broadcast | `hasPhoto`, lazy `get-member-photo`, `get-face-data` |
| Validation | renderer-only rules | server-side rules, phone cross-check, unique indexes when safe |
| Honesty | fake Google login, thumb scanner, "biometric", real-looking placeholders | removed; accurate face-scan warning |
| Licensing | any tier accepted from the renderer | Ed25519 signed keys, 30-day trial, view-and-export mode |

## Verified (commands actually run)

```
npm test            # 124 tests, 0 failures (node:test under Electron-as-node, temp databases only)
npm run lint        # 0 errors, 1 old warning (unused refreshMembers in AttendancePage)
npm run build       # passes
npx electron-builder --linux dir --x64 --publish never   # unpacked build OK: native .node unpacked, dist + models + vendor included
electron . --user-data-dir=<temp> (headless, old plaintext DB seeded):
  pre-encryption backup written, encrypted in place, pre-migration snapshot written,
  ledger migrated (2 rows), duplicate phone detected and unique index skipped
packaged linux-unpacked app, empty temp data dir: database opens, schema and ledger migration run (so require() of shared/*.js works inside the asar)
```

Test coverage: phone table (incl. `9123456789`), reminder stage selection and 3-reminder / 30-day limits, backlog capped to the daily cap oldest-first, queue never faster than 20 s (fake timers) and pauses when disconnected, ledger (renew twice, delete member, dues, idempotent migration), plans migration and custom names, IST boundary at 05:29 and 05:31, backup/restore with a different "machine" key, swap keeps `.bak`, prune keeps 7, browser path detection, validation, duplicate-phone handling, lean list query, face data, HTML escaping, license sign/verify/tamper, trial and expiry, rollback guard, `tools/make-license.js`.

## NOT verified

- Anything on Windows: installer, SmartScreen / Smart App Control behaviour (documented from general knowledge only), DPAPI key, Windows paths for Chrome/Edge, uninstall keeping data.
- The Electron window and the whole renderer UI at runtime. Window creation crashes (SIGSEGV) in the headless Linux container, in dev and packaged. UI changes are checked only by lint and build.
- Real WhatsApp: QR link, `getNumberId`, sending, real pacing, ban behaviour, using Edge instead of Chrome with whatsapp-web.js.
- Backup and restore through the UI, auto-backup scheduling, app relaunch after restore (the file functions are tested).
- Single-instance focus, startup-failure dialog text, face scan with the new data flow, camera capture.
- Real owner database upgrade (only a seeded sample).

## Decisions to review

1. `payments` has an extra `plan` column (snapshot) so revenue-by-plan survives renewals.
2. `db.backup()` fails on the encrypted database, so snapshots use `VACUUM INTO` (same key, WAL-safe).
3. Bills while WhatsApp is disconnected are logged as failed (with Retry), not queued for later.
4. Reminders are marked as sent when queued (no duplicates); a failed one needs Retry.
5. Read-only mode blocks new members and messages only. Renewals, dues, attendance and edits still work.
6. Existing installs get a fresh 30-day trial from the first run of this version.
7. Member and trainer phone numbers must differ from each other.
8. Profile edit still lets the owner change `amountPaid`; it does not touch the ledger.
9. `backend/licensePublicKey.js` is empty on purpose; `npm run dist` refuses to build until you generate your key pair.
10. Git identity on this branch is the repo-local `Kiro (hardening)`. The first commit snapshots your earlier uncommitted work.

## New dependency

`electron-builder` (devDependency): builds the Windows NSIS installer. `electron`, `concurrently`, `wait-on` were moved to devDependencies (required by electron-builder).
