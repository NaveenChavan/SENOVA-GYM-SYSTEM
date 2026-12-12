# CODEX MASTER TASK — SENOVA Gym: build ALL inside work in one run (Stage A + B + C). NO deployment.

You are the lead engineer for this repo. The owner (Naveen) authorises ONE long autonomous run through every remaining milestone below. Work like a careful senior engineer: small verified steps inside, big continuous progress outside.

## 0. Authority and overrides
- This file overrides these rules of `AGENTS.md` for THIS run only: rule 1 (one phase per session), rule 8 (branch naming) and the "pause and wait for approval" steps. Every other AGENTS.md rule and every mandatory decision `D-xx` in `docs/ARCHITECTURE.md` stays in force.
- If this file and `docs/ARCHITECTURE.md` disagree, THIS FILE wins; update ARCHITECTURE.md in the same commit.
- Read first, fully: `AGENTS.md`, `docs/ARCHITECTURE.md`, `PARTNER-TODO.md`, `docs/SMOKE-TEST.md`, `docs/PACKAGING.md`, `package.json`, `main.js`, `preload.js`, `crypto.js`, `db.js`, everything in `backend/`, `shared/`, `scripts/`, `tests/`, and every component in `src/components/`. Do not guess what a file contains.

## 1. Known state (do not re-derive; verify with git)
- Base branch: `fix/production-hardening`. Phase A0 (foundations, guards, logger, ErrorBoundary, config, CI, app-data pinning) is DONE and merged there, except branch `phase/a0-t7-app-data-identity` (one commit, A0-T7) which may not be merged yet.
- Last known quality gates: `npm run lint` (1 known warning in AttendancePage.jsx), `npm test` (179 pass), `npm run build`, `npm run check:guards` (42 handlers).
- App data identity is PINNED to `senova-gym` (never change it). Never touch the real `~/.config` or `%APPDATA%` folders; tests use temp dirs.
- `main` must never be touched. No pushes unless the owner asks. Commit locally.
- The owner develops on Linux. Windows-only things (installer, SmartScreen, real WhatsApp, webcam, safeStorage on Windows) cannot be verified by you: mark them `NOT VERIFIED` and list them in `docs/OWNER-TODO.md`.

## 2. Run protocol (follow exactly)
1. **Setup (M0):** verify `git status` is clean. Confirm `phase/a0-t7-app-data-identity` contains exactly one commit on top of `fix/production-hardening`, run all gates on it, then merge it into `fix/production-hardening` with `--no-ff`. Create branch `integration/full-build` from there and do ALL further work on it.
2. **Resumable progress:** create `docs/BUILD-PROGRESS.md` and update it after EVERY task: milestone, task, commit hash, gates result, what is next. When you start (or resume after interruption/compaction) read it first and continue from the first unfinished task.
3. **One commit per task:** `<milestone>-T<n>: summary`. After each milestone: run ALL gates (`npm run lint`, `npm test`, `npm run build`, `npm run check:guards`, plus `cloud/` tests from B0 on), run the AGENTS.md self-check greps, write `docs/reports/<milestone>.md` in the AGENTS.md report format, then `git tag m-<milestone>`.
4. **Adversarial self-review per milestone (mandatory):** re-read your own `git diff m-<previous>..HEAD` as a hostile reviewer. Write down 5 concrete ways it can lose data, leak money, or break on old databases; add tests for the 3 most likely; fix what you find. Put the list in the milestone report.
5. **Tests are sacred:** test-first for pure logic; never delete, skip or weaken a test to make it pass; if a test fails twice, find the root cause. Do not claim anything is verified unless you ran it and saw the output.
6. **Decision log instead of questions:** when something is genuinely unspecified, choose the most conservative option (least data risk, least privilege, most reversible), record it in `docs/DECISIONS-LOG.md` (date, context, options, choice, why) and continue.
7. **Real-data safety (A1 and any migration):** every migration is preceded by a snapshot; test it on (a) a fresh DB, (b) a DB built with the `fd13560` schema plus rows, (c) an A0-era DB with members, payments, attendance. Assert invariants: row counts equal, total revenue equal before/after, `user_version` correct, second run is a no-op, a failing migration rolls back.
8. **Dependencies:** only those in ARCHITECTURE.md §4. Anything else = decision log + prefer not adding.
9. **Secrets and keys:** never invent, hard-code or commit any secret, Google client id, API token or production key. Read them from env / `.dev.vars` (git-ignored). For local dev you MAY generate a throw-away Ed25519 dev keypair into `.dev.vars`. Missing owner inputs become placeholders marked `TODO_OWNER` and a line in `docs/OWNER-TODO.md`.

## 3. HARD STOPS (stop the whole run, write `docs/BLOCKED.md`, do not continue)
- Any step would delete, overwrite or rewrite user data or a real app-data folder.
- A gate still fails after two honest fix attempts and you cannot isolate the cause.
- A mandatory decision `D-xx` would have to be violated.
- You would need to deploy, push to `main`, rewrite git history, or use a production secret.
- You discover a security problem that exposes member data or money (write it up first).

### Known accepted risks (NOT hard stops)

- Plain HTTP for phone photo capture. D-31 documents the risk and requires an explicit capture request after member consent, pairing, and private-network use.
- The unofficial WhatsApp library can lead to account restrictions or a ban.
- Unsigned Windows installers can trigger warnings or be blocked by Windows security controls.
- Face matching lacks liveness checks until A6.
- D-32 allows the reproducible database key on development builds. Existing fallback databases may run with a persistent warning until they upgrade to an OS-held key.

Log issues already covered by an accepted risk or an owner decision and continue. Stop for new data-loss or member or money exposure risks, and keep the other hard stops above.

## 4. Cloudflare policy (the owner may connect Cloudflare tools to you)
- DEFAULT = LOCAL ONLY: use `wrangler dev` (local D1/R2 simulation). Do not call remote Cloudflare at all unless this section explicitly allows it.
- If Cloudflare tools/MCP/API token are available: you may only READ account info to confirm names. You may create or modify ONLY resources whose names start with `senova-gym-dev-` (D1 database, R2 buckets, Worker). NEVER delete anything. NEVER modify, list-and-edit, or reuse any other existing D1/R2/Worker/KV/DNS/Access/Turnstile resource (the account hosts other projects). No custom domains, routes or DNS records. No production secrets. No `wrangler deploy` to a production or unprefixed name.
- Every remote action (even a read that changes nothing) is logged in `docs/CLOUDFLARE-ACTIONS.md` with the exact command and result. If you are unsure whether an action is allowed, do not do it.

## 5. Milestones (execute in order; details and acceptance criteria are in ARCHITECTURE.md §6–§10 unless refined here)

### A1 — Money integrity and audit trail
A1-T0 implements D-32 key custody before A1-T1. Test packaged startup without OS key storage, fallback warnings and compatibility, and snapshot-backed upgrade to OS key storage.

1. Roles arrive in A2, so in A1 `audit_log.actorRole='unassigned'`. The Adjust UI is visible to everyone until A2 gates it; comment it and report it. Do not fake roles.
2. Two separate owner actions, both with a mandatory reason and an `audit_log` row (before/after): (a) *Correct collected amount* = ledger row `type='adjustment'` with signed amount, `amountPaid` cache changes by the same amount, `amountPending` unchanged; (b) *Waive/correct pending* = `amountPending` changes, NO ledger row, audit only.
3. `update-member` MUST refuse or strip `amountPaid/amountPending` server-side (not only in the UI). Profile form shows them read-only. Tests.
4. Audit also: member.update when expiryDate/plan/joinDate/status change (before/after), member.delete (before-state WITHOUT photo/faceDescriptor), member.freeze, member.unfreeze, backup.restore.
5. Renewal: `pending(new) = pending(old) + newUnpaid`; the renewal modal shows the old pending.
6. Migrations (snapshot first): `audit_log`; `memberSince = MIN(earliest payment paidOn, joinDate)`, `cycleStart = joinDate` (document that old renewals overwrote joinDate so memberSince is best-effort; never invent dates); `frozenOn`; members already Frozen get `frozenOn = migration date` + audit row `freeze.backfill`. Create the append-only triggers on `payments` and `audit_log` AFTER backfills, inside the migration. Revenue total must be identical before/after (test).
7. Freeze/unfreeze: unfreeze extends `expiryDate` by the frozen days. One shared `memberStatus()` (Frozen/Expired/Active) used by list, profile, attendance, reports (fixes expired members showing ACTIVE in the directory).
8. Restore must stop scheduler, outbound queue and auto-backup BEFORE `db.close` (pure function + fake-timer test). Restore must preserve license rows (A0 comment) — implement it.
9. New handlers (adjust, waive, freeze, unfreeze…) go into `writeChannels.js` + the handler-count test, all guarded.
10. Unit tests for `backend/ledger.js`, `reminders`, `outboundQueue`, `phoneRules`, `validation`, `membersQuery`, `messageLog`, `license`, `snapshot`, `chromePath` (the A0 review flagged these as untested).

### A2 — Roles and PIN
Per D-07: Owner/Staff, scrypt PIN, idle lock, lockout/backoff, owner-only actions enforced in main (extend `guardWrite` with a role argument; test through the IPC harness that Staff cannot call owner-only channels). Read-only license policy stays: allowed in read-only = mark-attendance, save-face-descriptor, create-backup, activate-license, restore-backup. PIN reset path: placeholder using the offline reset code described in ARCHITECTURE.md (Google re-auth wired in A8).

### A3 — Registration, search and privacy hygiene
Normalized phone lookup everywhere (attendance, search, import), name search in attendance, consent checkbox + notice recorded, member data export and erase (D-28), age range, remove ALL fake/aspirational wording ("Trigger Scanner Sensor Pulse", "Scan Card / Mobile Sequence", "scanner terminal", "biometric", "fingerprint"), UPI VPA setting. Consent text: write a plain draft in English, Hindi, Kannada marked `DRAFT — owner/lawyer review` (also in OWNER-TODO).

A3-T6 implements D-31. Phone photo capture is available in the capture dialog to unlocked Owner and Staff users. The listener starts only after consent and a request to pair over a private local network, including compatible USB tethering. A phone with USB Webcam mode uses the ordinary webcam path. Require a random four-digit pairing code, end the session after five wrong attempts, and bind the capture and upload to the first phone IP. Preserve the single-use token, five-minute expiry, image signature validation, upload size cap, and CSP. Document private network use and deferred encryption in the consent and privacy draft, OWNER-TODO, and the decision log.

### A4 — Import, dues, receipts
Import wizard (exceljs) per D-25; dues dashboard (aging buckets, collect, remind); UPI QR + gap-free receipts + PDF (D-26/27); daily closing report. Performance: 1,000-row import under 10 s.

### A5 — Retention and growth
Churn radar (pure, tested), owner daily summary (queued through the messaging layer, quiet hours, cap), enquiries/leads, member progress + monthly progress card.

### A6 — Attendance v2
Kiosk mode, liveness (blink x2 / head turn, landmark-based), peak-hours report. Do not claim spoof-proof; document test method for the owner.

### A7 — Messaging abstraction and templates
Provider interface, `whatsappWeb` wrapping the existing queue, `whatsappCloud` stub (`NotConfigured`), template registry en/hi/kn (hi/kn are DRAFTS needing native review), quiet hours defer (not drop), opt-out.

### A8 — Cloud clients (mock | local | live switch)
A8-T0 precedes all cloud upload work. Write backup format v2 with `backup_meta`, and verify each file after writing with an integrity check, member and payment counts, and the payment sum. Delete a file that fails verification and show a red Backup health banner. Follow ARCHITECTURE.md §9.

Per ARCHITECTURE.md §7.4–7.6 and D-08..D-15: Google loopback+PKCE login, session in safeStorage, machineHash, lease verify + state machine with a fake clock, license banner, cloud backup upload/list/restore UI, updater wiring (`generic`), opt-in telemetry. Behind `features.cloud` flag (default OFF). The Google client id comes from config; never hard-code.

Owner PIN recovery is required before pilot. Implement Google re-authentication in A8. The app must verify signed, machine-bound offline reset codes with a 24-hour validity period. Generate these codes in the B2 owner tool.

### A9 — Hardening, performance, packaging
`scripts/seed.js` (2,000 members / 200k attendance / 100k payments) and measured timings in `docs/PERF.md` (state that they are Linux numbers); indexes; pagination; electron-builder/NSIS config final, icon placeholder + OWNER-TODO; privacy policy + EULA placeholder screens; docs refreshed (README claims must be true). You cannot build the Windows installer here: validate the config statically and mark the build UNVERIFIED.

### B0–B5 — Cloud (`cloud/`, TypeScript, Hono, local only)
Exactly as ARCHITECTURE.md §8 and §10: B0 scaffold + `openapi.yaml` FIRST + generated types; B1 Google ID-token verification (JWKS cache) and sessions; B2 licensing with Ed25519 leases (dev key from `.dev.vars`), trial/machine rules, admin endpoints, offline-key tool; B3 backups (`UPLOAD_MODE=proxy|presigned`, quotas, hash check, GFS retention cron); B4 updates + telemetry; B5 static website. Vitest tests with a fake clock for every license/lease rule and every auth failure mode.

### C1–C2 — Integration and security (automated parts)
C1: scripted end-to-end tests of the app's cloud client against `wrangler dev` (activate trial, 40 fake days offline → grace → read-only, renewal, machine limit #3 refused, revoked, clock rollback, cloud backup round trip into a second temp profile). C2: IPC allow-list diff, SQL-parameter audit, secret scan, `npm audit` triage, Worker auth/rate-limit tests, backups downloadable only by the owning account, no PII in logs. Real Google login is manual: list it in OWNER-TODO.

Cross-check D-33 on every message-sending or monetary mutation handler in C2.

## 6. Final deliverables
- All work committed on `integration/full-build` with tags `m-A1 … m-C2`.
- `docs/BUILD-REPORT.md`: table of milestone | gates | tests added | tag | UNVERIFIED items.
- `docs/OWNER-TODO.md`: only-a-human items (Windows smoke test with Hari, real Google login, real WhatsApp, webcam liveness trials, ErrorBoundary/UI checks, installer + SmartScreen, translations review, consent/legal text, Google client id, code signing, production keypair, cross-model review of every tag).
- `docs/DECISIONS-LOG.md`, `docs/CLOUDFLARE-ACTIONS.md` (empty if none).
- Last message to the owner: gates output tails, the milestone table, the 10 riskiest places in the diff, and everything NOT VERIFIED. Then STOP. Do not start Stage D.
