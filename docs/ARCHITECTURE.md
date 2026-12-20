# SENOVA Gym — Master Architecture & Build Roadmap

**Version 1.0 · Audience: AI coding agents (Kiro / Claude Code) and the owner (Naveen)**
**Status: SOURCE OF TRUTH.** If the code and this file disagree, STOP and ask the owner. Nothing here may be "improved" silently.

Repo: `NaveenChavan/SENOVA-GYM-SYSTEM` · Base branch for all work: `fix/production-hardening` (merge to `main` only after Stage C passes).

---

## 0. Rules for the AI (read before every task)

1. **This file is law.** Items labelled `D-xx` (§3) are MANDATORY DECISIONS. You may not replace them with "better" alternatives. If you think one is wrong, write the objection in your report and keep following it.
2. **One phase at a time.** The owner will say "do phase A1". Do only that phase. Do not start the next one, do not refactor unrelated code, do not redesign the UI.
3. **Workflow per task:** (a) read every file you will touch; (b) write a 5-line plan; (c) implement; (d) add/adjust tests; (e) run `npm run lint`, `npm test`, `npm run build` (and cloud tests in Stage B); (f) commit (one commit per task, message `phase-task: summary`); (g) report using the template in §11.
4. **Never claim "verified" for something you did not run.** Say "not verified" and why (e.g. needs Windows, real phone, real WhatsApp, real Google login).
5. **STOP and ask** (do not guess) when: a schema change is not described here; you need a new dependency not in §4; you would delete or rewrite user data; a decision `D-xx` conflicts with the task; you need a secret/credential; a network call would leave the cloud client module.
6. **No deployment work in Stage A, B or C.** Cloud code is written and tested LOCALLY (`wrangler dev`, local D1/R2 via Miniflare). Nothing requires a Cloudflare account until Stage D, and Stage D starts only when the owner says so.
7. **Data safety first.** Every migration is preceded by a snapshot. Tests use temp DB files, never `%APPDATA%`. Never log phone numbers, photos or face data in clear text.
8. **Language of code/comments:** English. UI text: simple English now (Hindi/Kannada message templates in A7).

---

## 1. Product, users, and why this architecture

**Who:** small and mid-size gyms in India (tier-2/3 cities), one Windows front-desk PC, patchy internet, one owner + 1–3 staff, many members still tracked in registers or Excel.

**What the owner pays for (in this order):** (1) collect dues and stop revenue leakage, (2) renewals and fewer drop-outs, (3) attendance without hardware, (4) data that is never lost, (5) simplicity.

**Competitive position:** cloud gym software is crowded and cheap. Our edge is: *works fully offline, data stays on the gym's own PC, whole-database encryption with OS-backed key custody, face-scan attendance using a camera, verified backups, and an append-only payments ledger.* Every decision below protects that edge.

### Principles (P1–P9)
- **P1 Offline-first.** The PC is the source of truth. Internet is optional plumbing.
- **P2 Money is append-only.** Rupees are rows in a ledger; nothing is overwritten or deleted.
- **P3 Everything sensitive leaves a trail.** Adjustments, deletes, restores, license changes write to `audit_log`.
- **P4 No silent failure.** The UI always shows the real outcome (queued / sent / failed / saved / refused).
- **P5 Fail safe, never fail destructive.** On errors or an expired license the app becomes read-only; it never deletes or hides data.
- **P6 Least privilege.** Renderer has no Node. Roles are enforced in the main process, not only in the UI.
- **P7 Pure logic, thin handlers.** Business rules live in pure, unit-tested functions. IPC handlers only validate, authorize, call, and reply.
- **P8 Contract-first cloud.** The HTTP API is defined in `cloud/openapi.yaml` before either side is coded.
- **P9 Member data never leaves the PC** except inside passphrase-encrypted backups the owner chose to make.

---

## 2. System overview

```
┌──────────────────────────── GYM PC (Windows) ─────────────────────────────┐
│ Renderer (React, Zustand)                                                  │
│    │  contextBridge, channel allow-list (preload.js)                       │
│ Main process (Electron)                                                    │
│    ├─ IPC handlers (thin): validate → authorize(role, license) → call      │
│    ├─ backend/*  domain modules: ledger, members, attendance, reminders,   │
│    │             import, reports, audit, backup, license, validation       │
│    ├─ shared/*   pure functions (dates, phone, plans, license verify, …)   │
│    ├─ providers/ MessagingProvider: whatsapp-web (v1) | whatsapp-cloud     │
│    ├─ cloud/     ONLY place that talks to the internet:                    │
│    │             auth(Google) · license · backup · updater · telemetry     │
│    └─ SQLCipher DB (gym.db, OS credential store, D-32 fallback)            │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      │ HTTPS, JSON, /v1  (optional, opt-in features)
┌─────────────────────────────────────▼──────────────────────────────────────┐
│ CLOUDFLARE (Stage B code, Stage D deploy)                                   │
│  Worker API (Hono, TypeScript)                                              │
│    ├─ D1  : accounts, sessions, licenses, activations, backups, telemetry   │
│    ├─ R2  : backups bucket (private) · releases bucket (public, custom dom.)│
│    ├─ Cron: backup retention, license expiry sweep                          │
│    ├─ Queues (later): WhatsApp Cloud API sending                            │
│    ├─ Access: protects /admin        · Turnstile: protects public forms     │
│    └─ Static assets: website, pricing, download, privacy, terms             │
└─────────────────────────────────────────────────────────────────────────────┘
```

**Trust boundaries:** (1) Renderer ↔ Main (preload allow-list). (2) Main ↔ Internet (only `backend/cloud/*`). (3) Gym PC ↔ Cloud (HTTPS, session token + signed leases). (4) Owner passphrase ↔ backup file (cloud cannot read backups).

---

## 3. MANDATORY DECISIONS (ADR) — do not deviate

| ID | Decision (MUST) | Why | Forbidden |
|---|---|---|---|
| **D-01** | Local SQLCipher DB is the only store of members, attendance, payments, photos, face descriptors. | Offline-first, privacy, speed. | Putting member rows/photos in D1, Firebase, Supabase, or any cloud DB. |
| **D-02** | Schema changes only via versioned migration files `backend/migrations/NNN_name.js` run in order, each inside a transaction, tracked with `PRAGMA user_version`. A snapshot (`VACUUM INTO`) is taken first. | Today's `CREATE IF NOT EXISTS` sprinkling does not scale. | Ad-hoc `ALTER TABLE` at startup. |
| **D-03** | `payments` and `audit_log` are append-only, enforced by SQLite triggers (`BEFORE UPDATE/DELETE → RAISE(ABORT)`). Corrections are new rows of type `adjustment` (may be negative) with a reason. `members.amountPaid/amountPending` change only through `backend/ledger.js` functions. | Trust, anti-fraud, correct reports. | UPDATE/DELETE on payments; editing money fields from the profile form. |
| **D-04** | Dates are `YYYY-MM-DD` strings in the gym's local time via `shared/dates.js`; timestamps are ISO-8601 UTC. A member is valid THROUGH `expiryDate`. | Fixes the IST/UTC bugs permanently. | `new Date("YYYY-MM-DD")`, `toISOString().split("T")[0]` for local dates. |
| **D-05** | Phones are stored as 10 digits. All lookups and WhatsApp ids go through `normalizeIndianPhone()`. | "+91…", spaces, and "91xxxxxxxx" numbers broke matching. | Raw string equality on phone input. |
| **D-06** | Every IPC channel is on the preload allow-list. Handlers are thin. Every handler that changes member/money/settings/session state calls `guardWrite(action)` (license now; role in A2). Read-only mode still allows view, export, backup, license entry, restore (data recovery), attendance check-in and saving a face descriptor; every other write is refused. A static check fails the build if a guarded handler lacks the call or a channel is unclassified. | Read-only mode and roles must not leak. | Writes that skip `guardWrite`. |
| **D-07** | Roles: **Owner** and **Staff**. Owner PIN (scrypt, per-install salt) is set during onboarding. Role state lives in the main process. Owner-only: delete member, adjustments, settings, restore/backup config, license, relink WhatsApp, export, import, user management. Staff may use receipt.export only to save a payment receipt. Member privacy exports require member.export (Owner only, including read-only mode). Diet client PDFs use diet.export (Owner by default, including read-only). The Owner can explicitly enable Staff diet PDF export in writable mode only. Staff can review/approve diet revisions, withdraw nutrition consent in writable mode, and access only the dedicated Advanced food catalog. Individual trainer PINs authenticate Staff identity; the shared Staff PIN remains supported. | Staff must not erase dues. | UI-only role checks. |
| **D-08** | **Identity = Google OAuth 2.0, Authorization Code + PKCE (S256), system browser, loopback redirect `http://127.0.0.1:<random port>/callback`, OAuth client type "Desktop app", scopes `openid email profile` only.** The ID token is verified ONLY by the Worker (JWKS, `iss`, `aud`, `exp`, `email_verified`, `nonce`). The app keeps just an opaque Worker session token, encrypted with Electron `safeStorage`. Google tokens are discarded after the exchange. | Google's own guidance for desktop apps; no passwords to manage. | Embedded webview login, custom URI schemes, storing Google refresh tokens, verifying ID tokens in the renderer, requesting Drive/Gmail scopes. |
| **D-09** | **The app is fully usable offline.** Internet is needed only for: first activation, lease refresh, cloud backup, updates, opt-in telemetry. Before activation the app works for **7 days** (local clock-guarded). | Gyms have bad internet. | Blocking daily operations on connectivity. |
| **D-10** | **Licensing = server-issued signed lease.** Ed25519 signature; payload `{v, accountId, email, plan, status, issuedAt, leaseUntil, licenseExpiresAt, machineHash, features}`; app verifies offline with an embedded public key; private key exists only as a Worker secret (and an offline copy held by the owner). Lease length **35 days**, refreshed daily when online. After `leaseUntil` the app gets a **10-day offline grace**, then goes read-only. Trial = **30 days** from server activation. Max **2 machines** per license. An **offline, machine-bound license key** (issued by the owner tool) remains as a fallback for gyms with no internet. | Stops key sharing and trial resets; works offline. | Unbound keys; license logic in the renderer; sending the private key anywhere. |
| **D-11** | `machineHash = SHA-256(Windows MachineGuid + app salt)`, read with `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid` on win32 (dev fallback: hostname+username). Raw GUID never leaves the PC. | Binding without a new dependency. | Sending raw hardware ids. |
| **D-12** | Messaging goes through `MessagingProvider` (`send`, `status`, `capabilities`). Providers: `whatsapp-web` (existing queue, default) and `whatsapp-cloud` (stub until Stage D+). All messages pass through the `message_log` queue with pacing, daily cap, quiet hours, opt-out. Templates live in a registry with `en`, `hi`, `kn` variants. | Removes lock-in to an unofficial library; Cloud API is a later swap. | Calling `whatsapp-web.js` directly from handlers. |
| **D-13** | Backup = 3 layers (§9). Backups are passphrase-encrypted, versioned, **verified after writing**, and (cloud layer) uploaded with a presigned PUT. Retention is Grandfather-Father-Son by a Cron Worker. | Never lose a gym's data. | Unverified backups; unencrypted uploads; cloud holding the passphrase. |
| **D-14** | Updates: `electron-updater` with the `generic` provider pointing at an R2 bucket behind a custom domain; channels `stable` and `beta`. Stable requires a signed installer. | Cheap, simple, Cloudflare-native. | Third-party update services. |
| **D-15** | Telemetry is **opt-in** (off by default). Payload: app version, OS version, error message + stack, anonymous install id. Never names, phones, photos, amounts. | Trust + legal safety. | Analytics SDKs, session replay, any PII. |
| **D-16** | Cloud stack: **Cloudflare Workers (TypeScript, Hono) + D1 + R2 + Cron Triggers (+ Queues later) + Turnstile + Access + static-assets site.** Local dev with `wrangler dev` (Miniflare local D1/R2). | The owner already uses Cloudflare. | Other clouds/BaaS. |
| **D-17** | API: JSON over HTTPS, versioned `/v1`, `cloud/openapi.yaml` written first, typed client generated from it. Errors: `{ "error": { "code", "message" } }`. POSTs that create things accept `Idempotency-Key`. Timeouts + retry with backoff in the client. | Prevents "built something else" drift. | Undocumented endpoints. |
| **D-18** | D1 holds only account/license/backup-index/telemetry/audit data and the account subscription records covered by D-34 and D-35. Migrations via `wrangler d1 migrations`. No member PII. | Privacy, free-tier safety. | Member data in D1. |
| **D-19** | Secrets (Ed25519 private key, R2 API token, admin token) exist only as Worker secrets / local `.dev.vars` (git-ignored). A secret scanner runs in CI. | Basic hygiene. | Secrets in the repo, in logs, or in the app bundle. |
| **D-20** | Tests: `node:test` for the app, Vitest for `cloud/`. Every pure function has tests. Integration tests run the app's cloud client against `wrangler dev`. A fake clock is mandatory for license/lease tests. | Regressions kill trust. | Features without tests. |
| **D-21** | UI: only Toast/ConfirmDialog (no `alert/confirm`); human-readable errors; no fake or aspirational labels (no "biometric", "sensor", "fingerprint" unless true). | Honesty. | Marketing wording in the UI. |
| **D-22** | Logging: rotating file logger in `userData/logs` (5 files × 1 MB), phones masked (`98****21`). | Support without leaking data. | `console.log` of personal data. |
| **D-23** | Releases: SemVer, changelog, GitHub Actions on `windows-latest` builds, tests, uploads artifacts. | Reproducible builds. | Hand-built release installers. |
| **D-24** | Face scan stays on face-api. Add **liveness** = random challenge (blink ×2 or turn head left/right) using landmark-based eye-aspect-ratio / yaw; kiosk mode auto-scans. Only descriptors are stored for matching. | Photo-spoof risk. | Claiming "secure/biometric" without liveness. |
| **D-25** | Import: one new dependency `exceljs` (reads XLSX and CSV). Wizard: choose file → map columns → validate → preview → commit in ONE transaction after a snapshot. Imported members get `remindersEnabled = 0`. | Switching cost is the #1 adoption barrier. | Direct DB writes without preview; auto-enabling reminders. |
| **D-26** | UPI: generate `upi://pay?pa=<vpa>&pn=<gym>&am=<amount>&cu=INR&tn=<note>` and render with the existing `qrcode.react`. Payment is marked received by a human; the app never claims it verified a UPI payment. | No payment-gateway dependency. | Pretending to confirm payments. |
| **D-27** | Receipts: gap-free sequential numbers per gym (`receipts` table), PDF via Electron `printToPDF`. | Accounting sanity. | Random/duplicate receipt numbers. |
| **D-28** | Privacy: registration records consent (`consentAt`, `consentVersion`) for photo/face data; owner can export a member's data and erase it (photo + descriptor + row; ledger rows are kept with the name anonymised on erase). | India's DPDP Act obligations (owner to confirm wording with a lawyer). | Collecting face data without notice/consent. |
| **D-29** | Performance budget: smooth with 2,000 members, 200k attendance rows, 100k payments. Indexes: `attendance(date)`, `attendance(memberId,date)`, `payments(paidOn)`, `payments(memberId)`, `members(expiryDate)`, non-unique `members(phone)`. Shared member numbers are contact details. Member IDs identify check-ins and message recipients. Lists never ship photos. | Gyms grow. | Full-table scans in hot paths. |
| **D-30** | Quiet hours: no automatic WhatsApp between 21:00 and 08:00 (configurable). Max 3 overdue reminders per cycle, none after 30 days overdue. Pacing 20–45 s. | Ban risk and member annoyance. | Bursty sending. |
| **D-31** | Phone QR pairing uses local, unencrypted HTTP over private Wi-Fi, a hotspot, or a compatible USB tether. An unlocked Owner or Staff operator can start pairing after recording the member’s consent and choosing Pair with phone. No Settings toggle is required. The listener runs only for an active capture session. Each session binds to the first phone IP that opens the capture page, uses a random four-digit pairing code and single-use token, and ends on the fifth wrong code or after five minutes. Keep the image signature check, upload cap, and CSP. Use a private staff network or phone hotspot. Built-in cameras, USB webcams and phones exposed by the OS as webcams use local video capture. No Android debugging is required. | Keep phone capture available with the owner's accepted transport risk and explicit consent. | Starting a listener automatically or without consent, accepting uploads from a different IP, or claiming the transfer is encrypted. |
| **D-32** | Database key custody is decided after Electron is ready. New packaged databases require OS-backed `safeStorage`. Development builds and compatible existing databases may use the legacy fallback with a persistent warning and `app_state.keyMode = 'fallback'`. When protected storage becomes available, upgrade a fallback database to a random key using a snapshot, verify that it reopens, and restore the snapshot on failure. | Protect stored data while preserving access to existing installations. A reproducible fallback key does not provide reliable at-rest protection. | Creating a new packaged database without OS-backed key storage, leaving the key unverified after an upgrade, or claiming that fallback mode protects stored data. |
| **D-33** | Main resolves message recipients and billing details from saved rows. Message IPC accepts IDs and a permitted message purpose. Save the recipient snapshot in `message_log` and verify it against the current record at send and retry. Block and audit missing, opted-out, changed, and unverified legacy recipients. Financial handlers validate new inputs and derive existing balances and ledger details from the database. | Prevent bills from reaching the wrong person and preserve the authority of the ledger. | Sending to renderer-supplied destinations, retrying an unverified snapshot, or accepting renderer claims about existing balances. |
| **D-34** | LiftRoster subscriptions use direct UPI at ₹500 for one calendar month or ₹5,000 for twelve calendar months. The Worker fixes the price and recipient, and the customer supplies a 12-digit UPI reference. An authorized operator checks the exact amount, UPI reference and order note in the receiving bank before approval. Credits without a matching bank-side order note stay pending. D1 applies the approval, audit entry and licence change in one transaction. One reference can settle one order. A paid renewal preserves features and activations and starts from the later of current expiry or approval. A paid licence starts at approval for accounts on trial and preserves their active PC bindings. | Real paid activation without a payment gateway. | Treating QR scans, screenshots or customer-entered references as proof of payment. |
| **D-35** | PayU Hosted Checkout is the launch target for LiftRoster subscriptions. Test checkout and verification use only PayU sandbox endpoints and isolated local D1. The Worker fixes the order amount in paise, authenticates callbacks, and independently verifies the transaction ID, exact amount and captured status with PayU. Unique order and provider payment IDs prevent duplicate fulfilment. The verified payment, audit event and licence update commit together and use D-34 renewal rules. No customer phone is stored for checkout. The Owner desktop test screen requires an unpackaged local build and an explicit sandbox licence public key. Main keeps the account-scoped order ID and retry key in app state and opens a one-use loopback handoff to the PayU sandbox in the system browser. The desktop updates licence state only after verifying the Worker-signed lease. Production enablement requires an explicit release after sandbox and merchant verification. | Avoid manual reconciliation against a bank feed without order notes. | Accepting a browser status as proof, trusting a customer amount, or using sandbox transactions to grant production licences. |

---

## 4. Allowed technology (anything else needs owner approval)

| Area | Allowed |
|---|---|
| App runtime | Electron, React 19, Vite, Tailwind 3, Zustand, `better-sqlite3-multiple-ciphers`, `@vladmandic/face-api`, `qrcode.react`, `whatsapp-web.js` (v1 provider only) |
| New for app | `electron-updater`, `exceljs` |
| App tooling | `oxlint`, `node:test`, `electron-builder`, `@electron/rebuild` |
| Cloud (Stage B) | TypeScript, `hono`, `wrangler`, `vitest` (+ `@cloudflare/vitest-pool-workers` if it works), `aws4fetch` (R2 presigned URLs), `openapi-typescript` (dev), `jose` only if `node:crypto` is not enough |
| CI | GitHub Actions (`windows-latest`, `ubuntu-latest`), `gitleaks` |

---

## 5. Target repository layout

```
/ main.js  preload.js  db.js  crypto.js
backend/            domain modules (ledger, audit, auth, roles, import, reports, …)
  migrations/       001_baseline.js, 002_audit_log.js, …   (D-02)
  cloud/            client.js, auth.js, license.js, backup.js, updater.js, telemetry.js
  providers/        messaging/{whatsappWeb.js, whatsappCloud.js, index.js}
shared/             pure code used by app AND cloud tests (dates, phone, plans, lease verify)
src/                renderer (React)
cloud/              STAGE B (TypeScript monorepo, local only until Stage D)
  api/              Hono app, routes, D1 migrations, wrangler.jsonc, test/
  openapi.yaml      the contract (written first)
  site/             static website
  tools/            owner-only: issue offline key, make keypair
tests/  scripts/  docs/ARCHITECTURE.md (this file)  .github/workflows/
```

---

## 6. Local data model (new/changed items only; existing tables stay)

```sql
-- 002 audit_log (protected by 004, D-03)
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,                -- ISO UTC
  actorRole TEXT NOT NULL,         -- 'unassigned' in A1; real roles from A2
  action TEXT NOT NULL,            -- 'payment.adjust' | 'member.delete' | 'backup.restore' | ...
  entityType TEXT, entityId TEXT,
  beforeJson TEXT, afterJson TEXT, reason TEXT
);

-- 003 member lifecycle and audited freeze backfill
ALTER TABLE members ADD COLUMN memberSince TEXT;      -- original join date, never overwritten
ALTER TABLE members ADD COLUMN cycleStart TEXT;       -- start of current paid cycle
ALTER TABLE members ADD COLUMN frozenOn TEXT;         -- date freeze began (NULL when active)
ALTER TABLE members ADD COLUMN consentAt TEXT;
ALTER TABLE members ADD COLUMN consentVersion TEXT;
-- backfill: memberSince = MIN(payments.paidOn, joinDate); cycleStart = joinDate (current behaviour)
-- Earlier renewals overwrote joinDate, so memberSince is best-effort. Missing dates stay null.
-- Frozen members with an unknown freeze date use the migration date, with a freeze.backfill audit row.

-- 004 protect audit_log and payments after the backfills. Protect row IDs against OR REPLACE too.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE TRIGGER pay_no_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'payments are append-only'); END;
CREATE TRIGGER pay_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'payments are append-only'); END;
-- D-28 permits one dedicated transaction to anonymise memberName during erasure.
-- It restores the same payment trigger before commit and changes no payment values.

-- 005 users / roles (D-07)
CREATE TABLE app_users (role TEXT PRIMARY KEY, pinHash TEXT NOT NULL, salt TEXT NOT NULL, updatedAt TEXT NOT NULL);

-- 006 receipts (D-27)
CREATE TABLE receipts (no INTEGER PRIMARY KEY AUTOINCREMENT, paymentId INTEGER UNIQUE NOT NULL, issuedOn TEXT NOT NULL);

-- 007 message recipient snapshot provenance (D-33)
ALTER TABLE message_log ADD COLUMN recipientVerified INTEGER NOT NULL DEFAULT 0;

-- 008 leads (A5)
CREATE TABLE enquiries (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, phone TEXT, source TEXT,
  status TEXT NOT NULL DEFAULT 'new', nextFollowUp TEXT, notes TEXT, createdAt TEXT NOT NULL, convertedMemberId INTEGER);

-- 009 progress (A5)
CREATE TABLE measurements (id INTEGER PRIMARY KEY AUTOINCREMENT, memberId INTEGER NOT NULL, takenOn TEXT NOT NULL,
  weightKg REAL, bodyFatPct REAL, chestCm REAL, waistCm REAL, hipsCm REAL, notes TEXT);

-- 010 account (cloud identity cache; secrets are NOT here — D-08)
CREATE TABLE cloud_account (id INTEGER PRIMARY KEY CHECK (id=1), accountId TEXT, email TEXT, lastLeaseJson TEXT, lastRefreshAt TEXT);

-- 011 indexes (D-29)
CREATE INDEX idx_att_date ON attendance(date);
CREATE INDEX idx_att_member_date ON attendance(memberId, date);
CREATE INDEX idx_members_expiry ON members(expiryDate);

-- 012 shared member contact numbers (D-29)
CREATE INDEX idx_members_phone ON members(phone);

-- 013 complimentary trainer memberships
ALTER TABLE members ADD COLUMN member_type TEXT NOT NULL DEFAULT 'member' CHECK (member_type IN ('member', 'trainer'));
ALTER TABLE members ADD COLUMN trainerId INTEGER REFERENCES trainers(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX idx_members_trainer ON members(trainerId) WHERE trainerId IS NOT NULL;

-- 014 current membership charge
ALTER TABLE members ADD COLUMN cycleCharge REAL CHECK (cycleCharge >= 0);
```

Only the Owner can create a trainer membership. It uses the existing member ID and attendance records, with a start date and optional end date. Database triggers reject nonzero balances and payments for trainer memberships. Removing a trainer clears the link and preserves membership and attendance history.

A new membership or renewal stores the newly entered cycle charge separately from the plan price and cash received. Existing rows have an unknown cycle charge. Main calculates the new outstanding balance from the charge and payment. Collect applies to the recorded balance.

Renewal rule: `amountPending(new) = amountPending(old) + newUnpaid`. The renewal modal MUST show the old pending and require the owner to see it.
Freeze rule: on freeze set `frozenOn = today`; on unfreeze `expiryDate += daysBetween(frozenOn, today)` and clear `frozenOn`; both write `audit_log`.
Status shown everywhere = `Frozen` if frozen, else `Expired` if `isExpired(expiryDate, today)`, else `Scheduled` for a trainer membership whose start date has not arrived, else `Active` (one shared helper, used by list, profile, attendance, reports).

---

## 7. Core flows

### 7.1 Money
1. Registration → insert member + `payments(type='registration')` in one transaction.
2. Renewal → ledger insert `type='renewal'`; update cycle fields; carry-over pending; set `cycleStart`; never touch `memberSince`.
3. Collect dues → ledger `type='dues'`; reduce pending (not below 0); issue receipt number.
4. Correction → Owner only → modal asks amount (±) and reason → ledger `type='adjustment'` + `audit_log`. Staff cannot.
5. Profile edit → money fields are read-only text. Everything else editable.

### 7.2 Attendance
Phone/name search (normalized) or face. Result card uses the shared status helper. Face mode: kiosk (auto-scan every 700 ms when one face is stable for 1 s) → liveness challenge → match → mark → 6 s cooldown. Mark is idempotent per (member, date).

### 7.3 Reminder pipeline
Scheduler (on WhatsApp ready + every 6 h) → `planReminderBatch` (oldest first, capped by daily capacity) → `message_log(queued)` → provider worker (quiet hours, pacing, retry/fail states) → UI log with Retry. Reminders for imported members stay off until the owner enables them.

### 7.4 License state machine (client)

```
UNACTIVATED ──(Google sign-in + /license/activate ok)──▶ TRIAL ──(paid)──▶ ACTIVE
   │ 7 days, no activation                               │ 30 days over      │ licenseExpiresAt passed
   ▼                                                     ▼                   ▼
READ_ONLY ◀──────────────────────────────────────── EXPIRED(read-only) ◀────┘
ACTIVE/TRIAL ──(now > leaseUntil, offline)──▶ OFFLINE_GRACE (10 days, banner) ──▶ READ_ONLY
any state ──(server says revoked)──▶ REVOKED (read-only, shows reason)
```
Rules: clock never trusted backwards (store `lastSeen`, use `max(now, lastSeen)`); READ_ONLY allows view, export, backup, license entry, attendance check-in (`mark-attendance`), saving a face descriptor, and restore (the gym's own data must always be recoverable); `guardWrite` blocks every other write — add/update/renew/delete member, record payment, trainers, settings, outbound WhatsApp (send/retry/relink), and auto-backup configuration (D-06).

### 7.5 Google login sequence (D-08)
1. Main generates `state`, `nonce`, PKCE `code_verifier` → `code_challenge` (S256); starts a loopback HTTP listener on a random port (bound to `127.0.0.1` only, closes after one request or 3 minutes).
2. `shell.openExternal(authUrl)` opens the system browser (never an embedded webview).
3. User signs in; Google redirects to `http://127.0.0.1:<port>/callback?code&state`. Main verifies `state`, shows a plain "You can close this tab" page.
4. Main sends `{code, codeVerifier, redirectUri, nonce, machineHash}` to `POST /v1/auth/google`. The Worker exchanges the code with Google using the OAuth client credential stored as a Worker secret.
5. The Worker verifies the Google ID token, discards all Google tokens, upserts `accounts` and returns `{sessionToken, account}`.
6. Main stores `sessionToken` with `safeStorage` (file `userData/session.bin`), caches `accountId/email` in `cloud_account`.
7. Main calls `POST /v1/license/activate` → receives the signed lease → stores it; UI shows state.
Failure UX: every step has a plain-language error (no internet, user closed browser, state mismatch, Google error). The app stays usable (D-09).

For Owner PIN recovery, request the Google ID token’s `auth_time` claim. The Worker may return `account.authTime` as epoch seconds only after verifying the signed ID token. Main requires the already linked account ID and a fresh authentication time from the current attempt. Account selection alone cannot authorize a reset. The PIN recovery session is discarded instead of replacing the protected app session.

Offline recovery uses the Ed25519 envelope `{v:1, kind:"owner-pin-reset", jti, machineHash, issuedAt, expiresAt}`. The ID is a random UUID v4 and the canonical UTC timestamps must be exactly 24 hours apart. Main checks the machine and current time, then redeems the ID in the same transaction that changes the Owner PIN, clears lockout, and writes the audit entry. A database restore preserves local PIN records and the local redemption history.

### 7.6 Update flow
On start and every 24 hours, an eligible packaged Windows app checks `/updates/{stable|beta}/latest.yml` on its configured HTTPS origin and downloads in the background while the app is idle. The downloader checks the manifest’s file hash. The app then requires a valid embedded Authenticode signature, the certificate SHA-256 fingerprint baked into the build, and a Windows product version matching the manifest. It checks these again before installation. Only the Owner can confirm "Restart to update" from Settings. Leaving Settings, opening a conflicting operation, or locking the app cancels installation authorization. Unsigned beta installers can still be distributed manually. Automatic updates require signed installers on both channels.

---

## 8. Cloud architecture (Stage B, runs locally first)

### 8.1 Endpoints (the contract; `cloud/openapi.yaml` must match exactly)

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /v1/auth/google` | none | Verify Google ID token → session |
| `POST /v1/auth/logout` | session | Revoke session |
| `POST /v1/license/activate` | session | Bind machine, issue trial/paid lease |
| `POST /v1/license/refresh` | session | New lease (daily) |
| `GET  /v1/license/status` | session | Plan, expiry, machines |
| `POST /v1/license/deactivate` | session | Free a machine slot |
| `POST /v1/backups/upload-url` | session + active license | `{size, sha256, appVersion, schemaVersion}` → `{objectKey, url, method, headers, expiresAt}` |
| `POST /v1/backups/complete` | session | Verify object (size/hash) and index it using `{objectKey}` |
| `GET  /v1/backups` | session | List this account's backups as `{backups:[{id,sizeBytes,createdAt}]}` |
| `POST /v1/backups/download-url` | session | `{id}` → short-lived `{url,method,headers,size,sha256}` |
| `DELETE /v1/backups/{id}` | session (owner) | Delete one |
| `POST /v1/telemetry/crash` | anonymous install id | Opt-in crash report (rate-limited) |
| `GET  /updates/{channel}/latest.yml` (+ files) | none | Served from R2 releases bucket |
| `POST /admin/licenses`, `PATCH /admin/licenses/{id}`, `GET /admin/accounts` | Access / admin token | Issue/extend/revoke |
| `POST /webhooks/razorpay` | HMAC signature | Payment → extend license (Stage D+) |
| `POST /v1/subscriptions/orders` | session | Create or replay a server-priced order |
| `GET /v1/subscriptions/orders/{id}` | session | Read account-owned order status |
| `PUT /v1/subscriptions/orders/{id}/reference` | session | Submit UPI reference for review |
| `GET /admin/subscriptions/orders` | Access / local admin token | List pending bank-credit reviews |
| `PUT /admin/subscriptions/orders/{id}/approve` | Access / local admin token | Record confirmed bank credit and apply the licence |
| `POST /v1/subscriptions/payu/orders` | session, local only | Create an idempotent sandbox checkout form |
| `GET /v1/subscriptions/payu/orders/{id}` | session, local only | Read the account-owned checkout state |
| `POST /v1/subscriptions/payu/orders/{id}/verify` | session, local only | Reconcile the owned order against PayU |
| `POST /webhooks/payu` | PayU response hash, local only | Reconcile a signed notification using the Verify Payment API |
| `PUT  /v1/backups/dev-upload/{key}` | session, **dev only** | Proxy upload to local R2 when presigned URLs cannot work locally |
| `GET  /v1/backups/dev-download/{id}` | session, **dev only** | Retrieve the account’s indexed object from local R2 |

### 8.2 D1 schema (cloud)
```sql
accounts(id TEXT PK, googleSub TEXT UNIQUE, email TEXT, name TEXT, createdAt TEXT, status TEXT)
sessions(id TEXT PK, accountId TEXT, tokenHash TEXT UNIQUE, createdAt TEXT, expiresAt TEXT, revokedAt TEXT)
google_nonces(nonceHash TEXT PK, expiresAt INT)  -- signed token expiry, epoch seconds
request_limits(scopeHash TEXT, bucket INT, attempts INT, PRIMARY KEY(scopeHash,bucket))
licenses(id TEXT PK, accountId TEXT, plan TEXT, status TEXT, startsAt TEXT, expiresAt TEXT, maxMachines INT, features TEXT)
activations(id TEXT PK, licenseId TEXT, machineHash TEXT, firstSeen TEXT, lastSeen TEXT, appVersion TEXT, UNIQUE(licenseId, machineHash))
backups(id TEXT PK, accountId TEXT, objectKey TEXT UNIQUE, sizeBytes INT, sha256 TEXT, appVersion TEXT, schemaVersion INT, createdAt TEXT, tier TEXT /*daily|weekly|monthly*/, deletedAt TEXT)
telemetry(id TEXT PK, installId TEXT, at TEXT, appVersion TEXT, os TEXT, message TEXT, stack TEXT)  -- sampled (D1 free write limits)
audit(id TEXT PK, at TEXT, actor TEXT, action TEXT, detail TEXT)
subscription_orders(id TEXT PK, accountId TEXT, requestKey TEXT, plan TEXT, amountPaise INT, recipientVpa TEXT, recipient TEXT, createdAt TEXT, claimedReference TEXT, submittedAt TEXT, UNIQUE(accountId, requestKey))
subscription_approvals(orderId TEXT PK, reference TEXT UNIQUE, approvedAt TEXT, licenseExpiresAt TEXT, auditId TEXT UNIQUE)
payu_test_orders(id TEXT PK, merchantTransactionId TEXT UNIQUE, accountId TEXT, requestKey TEXT, plan TEXT, amountPaise INT, createdAt TEXT, failedAt TEXT, UNIQUE(accountId, requestKey))
payu_test_payments(orderId TEXT PK, providerPaymentId TEXT UNIQUE, status TEXT, verifiedAt TEXT, licenseExpiresAt TEXT, auditId TEXT UNIQUE)
```

### 8.3 Lease format
`base64url(JSON payload) + "." + base64url(Ed25519 signature)` (same envelope as today's `shared/license`). Payload: `{ v:1, kind:"lease"|"offline", accountId, email, plan, status, issuedAt, leaseUntil, licenseExpiresAt, machineHash, features:{cloudBackup:boolean} }`. The Worker signs with `node:crypto` (`sign(null, data, privateKey)`); use a `compatibility_date` that enables Node compat (≥ 2026-08-04) or add the `nodejs_compat` flag. The app verifies with the embedded public key and checks `machineHash`. The Worker retains a deactivated machine record with `lastSeen = NULL` to release its slot while preserving trial history. Trial leases omit cloud backup access, consistent with the desktop entitlement check.

### 8.4 Backups in R2
- Object key: `backups/{accountId}/{yyyy}/{mm}/{yyyymmdd-HHmmss}-{sha256prefix}.senovabackup`.
- **Production:** Worker uses `aws4fetch` and Worker secrets to sign an S3-compatible PUT for up to 15 minutes and a GET for five minutes. The PUT signs the reserved size, content type, expected digest metadata and create-only condition. Max object size is 500 MB and the per-account quota is 2 GB.
- **Local dev:** presigned URLs do not work against Miniflare, so `UPLOAD_MODE=proxy` streams through `PUT /v1/backups/dev-upload/{key}` into the R2 binding. The app accepts and sends its Worker session only to the configured loopback origin for proxy transfers. The production R2 transfer carries only the presigned URL and allowed object headers. Cloud recovery verifies size, SHA-256, v2 metadata, and SQLCipher integrity before a local swap.
- Local upload reservations use the backup row with an unset tier. They expire after 15 minutes and count toward quota until Cron deletes the abandoned object. Cleanup waits until at least one hour after reservation to allow in-flight requests to settle. A completed row gets the daily tier only after successful object verification. Upload request keys are scoped to the account and determine the backup ID so retries reuse the same reservation. Object names include that ID to distinguish backups created in the same second.
- Integrity: the client sends `sha256`. Completion verifies the size and R2 full-object SHA-256 when available. For a production S3 upload without a full-object SHA-256, the Worker streams the object through SHA-256 before indexing. Signed metadata records the expected digest.
- Retention (Cron Worker, daily): keep one verified backup per UTC day for the last seven days, one per seven-day interval for the next four weeks, and one per UTC calendar month for six months beyond those windows. Keep the latest backup for each gym even if it is older. If its object is missing, skip pruning that gym. Delete obsolete objects before marking their rows as deleted so a failed storage operation can retry.

### 8.5 Security checklist for the Worker
Auth middleware on every `/v1` route except `/auth/google` and `/telemetry/crash`; rate limit by IP + account (Workers rate limiting binding or D1 counters); input validation on every body (schema-based); constant-time compare for HMAC/webhook; CORS closed (the app is not a browser); no stack traces in responses; every admin license mutation → `audit` in the same D1 batch. The hosted admin routes require an Access application JWT with the configured team issuer and application audience, plus an allow-listed administrator email. The local admin token applies only in local mode. Cloud backup access must be explicitly granted when issuing a license.

---

## 9. Backup architecture (D-13)

### 9.1 Three layers
| Layer | What | Where | When | Status |
|---|---|---|---|---|
| **L1 Safety snapshot** | `VACUUM INTO` copy before every migration/restore/import | `userData/backups/` | automatic | exists (`snapshot.js`) |
| **L2 Local encrypted backup** | DB re-keyed with the owner's passphrase → `.senovabackup` | folder/USB chosen by owner | daily auto + manual | v2 and verify-after-write implemented in A8-T0 |
| **L3 Cloud encrypted backup** | verified v2 snapshot, gzip-compressed inside a passphrase-encrypted container when smaller | Cloudflare R2 (private) | daily auto when online + licence active | A8 client, B3 server, D-T8 compression |

### 9.2 File format v2
A SQLCipher database re-keyed with the passphrase, plus a table `backup_meta(key,value)` holding `formatVersion=2, appVersion, schemaVersion, createdAt, memberCount, paymentCount, paymentSum`. Filename: `senova-backup-YYYYMMDD-HHMMSS.senovabackup`.

Cloud-only compression uses a versioned SQLCipher container for the gzip-compressed, verified v2 snapshot. Serialization and decompression happen in memory. The desktop keeps the original v2 SQLCipher file for snapshots above 32 MiB or when compression would not reduce the stored size. Before upload it reconstructs the encrypted recovery file, repeats the integrity and metadata checks and compares the results with the original. Cloud restore verifies the downloaded byte count and SHA-256 before opening the container, and verifies the reconstructed database before the normal v2 restore path. This desktop release can read older v2 cloud backups. Compressed cloud backups require a desktop release that supports the container.

The production pilot reserves up to 2 GB per account and 4 GB across SENOVA-indexed backups, including unfinished uploads. It issues at most 128 new upload tickets across the service per UTC calendar month. A retry with the same request ID can reuse its existing ticket. These are application limits. Cloudflare bills usage across the entire account. Automatic backups require an active cloud backup entitlement, an existing OS-protected automatic local backup passphrase, and explicit Owner opt-in on the desktop.

### 9.3 Verify-after-write (mandatory)
After creating any backup: open the copy with the passphrase, run `PRAGMA integrity_check` (must be `ok`), compare `memberCount/paymentCount/paymentSum` with the live DB. On mismatch: delete the file, mark the run FAILED, show a red banner, write `audit_log`. A backup that is not verified does not count as a backup.

### 9.4 Restore
1. Owner confirms from an authenticated Owner session. 2. Choose a local file or a cloud backup after Google sign-in. 3. Open the copy with the passphrase and validate its integrity, tables, metadata when present, and schema version. 4. Stop scheduler, queue, auto-backup, and WhatsApp. 5. Migrate the staged copy, preserve local credentials, and append `backup.restore`. 6. Snapshot the current database and swap the validated copy atomically, keeping the previous database as `.bak-<stamp>`. 7. Relaunch.

### 9.5 Key management (declared, no exceptions)
- The passphrase is chosen by the owner (min 8 chars; UI suggests a 4-word phrase) and **cannot be recovered by anyone**. The UI states this in plain words.
- Onboarding prints/saves a **Recovery Sheet PDF** (gym name, backup folder, how to restore, space to write the passphrase). The app never stores the passphrase in the cloud.
- Auto-backup passphrase is stored only in `safeStorage` (already implemented). If it cannot be read, the run fails loudly.

### 9.6 Operational policy shown to owners (in-app "Backup health" card)
Green = verified backup < 36 h old (local) and cloud < 36 h old if enabled. Amber = older. Red = none or failed. The owner is nudged to copy a backup to a USB drive weekly and to test a restore monthly (a guided "Test restore into a temp file" button that opens the backup read-only and shows counts — no swap).

### 9.7 Disaster matrix (every row must have a tested path)
| Event | Recovery |
|---|---|
| App crash / bad update | L1 snapshot + `.bak`; auto-updater keeps previous version installer |
| DB corrupt / won't open | Startup dialog → restore newest L2/L3 |
| Windows reinstalled / new PC | Install → Google sign-in → restore from cloud (or file) with passphrase |
| Disk dead | Same as above |
| Ransomware | Cloud L3 (immutable by retention), USB copy |
| Staff deletes members | Owner-only delete; restore from last backup; ledger kept |
| Forgot passphrase | Not recoverable — documented; this is why the Recovery Sheet exists |
| Lost Google account | Owner contacts vendor; vendor re-binds license (admin tool). Backups remain unreadable without passphrase regardless |

---

## 10. Roadmap

Legend: **Why** = reason for the task · **How (MUST)** = mandatory method · **Done when** = acceptance. Phases are executed in order. Each phase = one branch `phase/<id>-<slug>` + one PR.

### STAGE A — Desktop app (INSIDE; no cloud needed)

#### A0 · Foundations & guardrails
- **Why:** later phases rely on safe migrations, logs, and CI.
- **How (MUST):** (1) migration runner per D-02, port the current schema into `001_baseline.js` (idempotent on existing DBs); (2) `guardWrite(action)` helper and a static test that every `ipcMain.on/handle` write channel calls it (list of write channels in one file); (3) file logger (D-22); (4) React `ErrorBoundary` around the app with a "Something went wrong — your data is safe" screen + log path; (5) `backend/config.js` (`CLOUD_MODE=mock|local|live`, API base URL, Google client id); (6) GitHub Actions: lint + `npm test` + `npm run build` on `windows-latest`, `gitleaks`, `npm audit` report.
- **Done when:** existing DBs open unchanged; `user_version` set; CI green; guard test fails if a handler is unguarded.

#### A1 · Money integrity & audit trail
- **Why:** staff can currently rewrite money; renewals drop old dues; freeze loses days.
- **How (MUST):** migrations 002–004; `backend/audit.js`; triggers per D-03; remove money fields from profile edit (read-only); Owner-only "Adjust balance" modal → `payments(type='adjustment')` + audit; renewal carry-over per §6; `memberSince/cycleStart/frozenOn` with backfill; freeze/unfreeze rules; one shared `memberStatus()` used in list/profile/attendance/reports; guard read-only on **all** writes (renew, update, record-payment, trainers, import); stop scheduler/queue/auto-backup before DB close in restore.
- **Done when (tests):** renew with old pending 500 + new unpaid 200 → pending 700; adjustment −300 reduces revenue and appears in audit; direct `UPDATE payments` throws; freeze 10 days → expiry +10; expired member shows "Expired" in list; every write handler refuses in read-only.

#### A2 · Roles & PIN
- **Why:** owner-only actions need real enforcement (D-07).
- **How (MUST):** PIN via `crypto.scrypt` with per-install salt; main process holds `currentRole`; lock screen on start and after idle (default 10 min); Staff sees a reduced UI; owner-only handlers check role in main; 5 wrong PINs → 30 s lockout (doubling); PIN reset = Google re-auth or a signed offline reset code issued by the B2 owner tool (machine-bound, one use per installation, 24 h).
- **Done when:** staff cannot delete/adjust/restore even by calling IPC directly (test via IPC harness); PIN never stored in clear text; role resets on lock.

#### A3 · Registration, search & privacy hygiene
- **Why:** real-world input is messy; DPDP.
- **How (MUST):** `normalizeIndianPhone()` in attendance lookup, search boxes, import; attendance search by name too; consent checkbox + notice recorded (`consentAt/Version`); "Export member data" (JSON+PDF) and "Erase member" (D-28); age range 5–100; remove leftover fake wording ("Trigger Scanner Sensor Pulse", "Scan Card / Mobile Sequence", "scanner terminal"); UPI VPA setting.
- **Done when:** `+91 98765 43210`, `9876543210`, `919876543210` all find the same member; erase removes photo/descriptor and anonymises ledger names.

#### A4 · Adoption features I — import, dues, receipts
- **Why:** removes the switching barrier and shows money immediately.
- **How (MUST):** (1) **Import wizard** (D-25) with column mapping, validation report (bad phones, shared numbers, bad dates, unknown plans), dry-run counts, snapshot, single transaction, undo = restore snapshot; (2) **Dues dashboard**: today's collection (cash/UPI split), pending list with aging buckets (0–7, 8–30, 30+), one-click Collect and Remind; (3) **UPI QR + receipt** (D-26, D-27) on every payment and from the dues list; PDF via `printToPDF`; (4) **Daily closing report**.
- **Done when:** a 1,000-row Excel imports in < 10 s with a readable report; receipts numbers are gap-free under concurrent clicks; totals match the ledger.

#### A5 · Adoption features II — retention & growth
- **How (MUST):** (1) **Churn radar** (pure function, tested): at-risk if no visit ≥ 7 days, or visits/week fell ≥ 50% vs previous 4 weeks, or expiring ≤ 10 days with < 2 visits last 14 days → list + templated message; (2) **Owner daily summary** (check-ins, collection, expiring tomorrow, dues, backup health) sent to the owner's number at a configurable time; (3) **Enquiries** (follow-up date, status, convert-to-member prefilled); (4) **Progress**: weight/measurements and a simple chart + monthly progress card (PDF).
- **Done when:** unit tests for the churn rules with fixtures; summary respects quiet hours and daily cap.

#### A6 · Attendance v2 — kiosk + liveness
- **How (MUST):** D-24. Kiosk = full-screen, auto-scan, big greeting with days left, red/amber/green; liveness challenge (blink ×2 or head turn) before accepting a match; failure → "Ask the front desk"; peak-hours report from attendance.
- **Done when:** a printed photo and a phone screen of the member fail the challenge in manual tests (record results; do not claim spoof-proof); threshold configurable.

#### A7 · Messaging abstraction & templates
- **How (MUST):** D-12 + D-30. `providers/messaging/index.js` selects provider from settings; `whatsappWeb` wraps the existing queue; `whatsappCloud` throws `NotConfigured` with a clear UI message; template registry (`bill`, `reminder_upcoming`, `reminder_due`, `reminder_overdue`, `welcome`, `owner_summary`) × (`en`, `hi`, `kn`) with variables; per-type enable switches; quiet hours.
- **Done when:** swapping the provider needs no handler change; templates render correctly with Hindi/Kannada text; quiet hours defer (not drop) messages.

#### A8 · Cloud clients against a mock (feature-flagged)
- **Why:** finish the whole app before any server exists.
- **How (MUST):** `backend/cloud/*` implement D-08…D-15 against `CLOUD_MODE=mock` (in-process fake that follows `openapi.yaml`) and `local` (the real Worker via `wrangler dev`). Includes: Google loopback+PKCE login (§7.5, real Google, needs only the Client ID), session storage, machineHash, lease verify + state machine (§7.4) with fake clock, license banner/UI, cloud backup (L3) upload/list/restore UI, updater wiring (`generic` provider, URL from config), telemetry (off by default, consent toggle). All UI behind `features.cloud` flag, default OFF until C1 passes.
- **Done when:** with the mock: activate → trial → 40 fake days offline → grace → read-only → renew → active; machine-limit and revoked cases behave; Google login works end-to-end against real Google with the local Worker (manual test; record result).

#### A9 · Hardening, performance, packaging
- **How (MUST):** `scripts/seed.js` creates 2,000 members/200k attendance/100k payments; measure and meet D-29 (record numbers); add missing indexes; paginate lists; icon `build/icon.ico`; NSIS config final; signing via env vars; install/uninstall (data kept); privacy policy + EULA screens (static text provided by owner); update `README`, `CHANGELOG`, `PROJECT_PROGRESS`.
- **Done when:** performance numbers recorded in `docs/PERF.md`; packaged build passes the smoke checklist on a clean Windows VM (owner's partner runs it).

### STAGE B — Cloud services (INSIDE the repo; local only)

#### B0 · Scaffold & contract
`cloud/` TypeScript project; Hono app; `wrangler.jsonc` with D1 + R2 bindings; `.dev.vars.example`; Vitest; **write `openapi.yaml` first**, generate types; CI job for `cloud/`.
**Done when:** `wrangler dev` serves `/v1/health`; contract tests load the spec.

#### B1 · Auth
Google ID-token verification (fetch + cache JWKS; check `iss`, `aud`, `exp`, `email_verified`, `nonce`); `accounts` upsert by `googleSub`; session token = 32 random bytes, only SHA-256 stored, 90-day expiry, rotation on refresh; logout revokes.
**Done when:** tests with locally signed fake ID tokens cover valid/expired/wrong-aud/unverified/replayed-nonce.

#### B2 · Licensing
Tables + endpoints (§8). Trial rules: 1 trial per account and per `machineHash`; 30 days. Lease signing with Ed25519 (secret from `.dev.vars` locally); machine limit 2; deactivate frees a slot; admin issue/extend/revoke (admin token locally, Access in prod); `tools/make-offline-key` for the machine-bound offline fallback.
**Done when:** fake-clock tests for trial→active→expired, revoke, machine #3 refused, refresh extends lease but never beyond `licenseExpiresAt`.

#### B3 · Backups
Endpoints §8.1; `UPLOAD_MODE=proxy|presigned`; quota + max-size; `/complete` verifies size+hash; list/download-url/delete; Cron retention (7 daily / 4 weekly / 6 monthly).
**Done when:** upload→complete→list→download round-trip on local R2; quota overflow refused; retention test with synthetic dates keeps the right objects.

#### B4 · Updates & telemetry
`scripts/publish-release` uploads installer + `latest.yml` to the (local) releases bucket per channel; `/v1/telemetry/crash` with rate limit + sampling; simple query script for version adoption.
**Done when:** `electron-updater` in a dev build sees and downloads a fake release from `wrangler dev`.

#### B5 · Website (static assets)
Landing, pricing, download (links to R2 release), privacy, terms, support/contact (Turnstile). English first; Hindi/Kannada later.
**Done when:** builds as static assets; no server-side secrets in it.

The owner approved Firebase Authentication for the separate browser account page. The page accepts Google or email and password and verifies email before showing the signed-in view. Its Firebase session stays in browser memory. A browser account grants no gym roles, cloud backup access, licences, or desktop recovery. D-08 still governs desktop activation and PIN recovery. Cloudflare hosts the page. Member records remain in the local SQLCipher database.

### STAGE C — Integration (INSIDE)
- **C1 End-to-end:** app (`CLOUD_MODE=local`) ↔ `wrangler dev`: Google login, trial, lease refresh, offline 40 days (fake clock), grace, read-only, renewal, cloud backup + restore on a second user profile, machine limit, revoked license, clock rollback.
- **C2 Security review:** CSP of the renderer, IPC allow-list diff, SQL params audit, secret scan clean, `npm audit` triaged, Worker auth/rate-limit tests, backup downloads only for the owning account, no PII in logs.
- **C3 Release candidate:** `1.0.0-rc.1`, full Windows smoke test on the 3-PC matrix (build PC, clean VM, restore PC), pilot checklist signed by the owner.

### STAGE D — Deployment (LATER — do NOT start until the owner says "start Stage D")
Cloudflare account/domain; production D1 + migrations; R2 buckets (`backups` private, `releases` public via custom domain); secrets (`wrangler secret`); Worker deploy; Access on `/admin`; Google OAuth consent screen published + production client id; GitHub Actions release → R2; code-signing certificate; update-channel test; Razorpay webhook; monitoring; D1 Time Travel + weekly D1 export to R2; pilot with 3–5 gyms. (Details are in the owner's PDF.)

---

## 11. Definition of Done & report template

A task is done only when: code + tests merged on the phase branch; `lint`, `test`, `build` pass; docs touched only if behaviour changed (short); no new dependency outside §4; no TODOs left without an issue note.

**Report template (always):**
```
PHASE/TASK: A1-T3 ...
CHANGED FILES: ...
TESTS ADDED: ... (names)
COMMANDS RUN + RESULT: npm run lint ✔ / npm test ✔ (n pass) / npm run build ✔
VERIFIED: (what you actually ran)
NOT VERIFIED: (needs Windows / phone / WhatsApp / Google / second PC)
DECISIONS TAKEN (owner to review): ...
RISKS / FOLLOW-UPS: ...
```

---

## 12. Test matrix (minimum)

| Area | Must be tested |
|---|---|
| Money | renewal carry-over, adjustment, append-only triggers, revenue = ledger sum, delete member keeps ledger |
| Dates | expiry-day boundary at 05:29/05:31 IST and 23:59/00:01; freeze extension |
| Phone | all input shapes; WhatsApp id for numbers starting `91` |
| Messaging | pacing, cap, quiet-hours deferral, retry, disconnect pause, opt-out |
| Roles | IPC-level refusal for Staff; PIN lockout |
| License | fake-clock state machine, clock rollback, machine binding, revoked, offline key |
| Backup | create→verify→restore round trip on a second profile; wrong passphrase; corrupt file; retention |
| Import | bad rows, duplicates, rollback, reminders off |
| Cloud | auth variants, quota, rate limit, webhook signature (later) |
| Perf | seed 2k/200k/100k, record timings |

---

## 13. Risk register

| Risk | Mitigation |
|---|---|
| WhatsApp restricts the number (unofficial library) | dedicated number tip, pacing, caps, quiet hours, opt-out; Cloud API provider path (D-12) |
| Windows Smart App Control blocks unsigned installer | decide on code signing before pilot; document the SmartScreen path |
| Owner forgets passphrase | Recovery Sheet, in-app warning, monthly test-restore nudge |
| License piracy | deterrence only (machine-bound leases); never destroy data |
| Google OAuth consent/verification delays | start with Testing mode + test users; request only basic scopes |
| Free-tier limits (D1 writes, Workers requests) | sample telemetry; keep D1 small; watch dashboards; paid plan is cheap if needed |
| DPDP compliance | consent + export/erase + privacy policy reviewed by a lawyer |
| Support load | logs, crash reports (opt-in), Backup-health card, clear error text |

---

## 14. Glossary
**Lease** — short-lived signed permission to run, renewed online. **GFS** — daily/weekly/monthly retention. **Presigned URL** — time-limited upload/download link. **Loopback redirect** — Google redirects back to `127.0.0.1` on the user's PC. **Kiosk mode** — full-screen self check-in. **Miniflare** — local simulator of D1/R2/Workers used by `wrangler dev`.

## Diet Plans

Migration 015 introduces local consent receipts, plans and revisions with member-delete cascades. Migration 017 adds consent-scoped intake checkpoints, exact revision reviews, approval/export receipts, staff withdrawal receipts (preserving migration 015's Owner-only withdrawal constraint), and individually salted trainer PINs. Staff approval/export permissions follow D-07. See [Diet Plans specification](diet-plans-spec.md). The production entry point requires reviewed, hash-pinned nutrition policy and catalog assets. The Owner may record a general adult fitness guidance release using the research-informed regional candidate and source-reviewed catalog. This route records Owner identity, review date and both content digests, and never asserts dietitian approval. The release manifest is disabled until the Owner explicitly authorizes activation. On 2026-12-20 Naveen authorized the regional general-guidance release; its reviewed digests are now enabled on the activation branch. Consent, hard stops, plan approval and export gates remain in force.

Migration 016 (Owner approved) adds consent-scoped diet progress and local catalog/selection entries. Member deletion and privacy erasure cascade; backups and privacy exports preserve the records. Catalog labels and recipes are manual member-specific entries. The Owner's existing supplement-nutrient authority is retained; Staff can record a member-selected supplement's label name and dose separately. No runtime data import or automatic trend-based calorie adjustment.
