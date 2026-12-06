# SENOVA Gym: rules for AI coding agents (auto-loaded every session)

Project: Electron + React desktop gym-management app (Windows target, developed on Linux). Owner: Naveen.
Source of truth: `docs/ARCHITECTURE.md`. At the start of every task read sections 0 and 3 and the phase you were given. If code and that file disagree, STOP and ask.

## How you must work
1. Do exactly ONE phase/task per session. Never start another one.
2. First message of every task (before any edit): restate the goal in your own words, list the "Done when" criteria as a numbered checklist, list files you will read/change, and list unknowns/risks. Then proceed.
3. Pure logic is test-first: write a failing test, see it fail, implement, see it pass.
4. Never invent APIs, packages, flags or file paths. Before using a library function, check the installed version in `node_modules` (typings/source) or existing usage in this repo. If unsure, say so and ask.
5. Run the commands yourself and paste the real output tails: `npm run lint`, `npm test`, `npm run build`. Never write "verified" or "passes" for anything you did not run in this session. What you cannot run (Windows, phone, real WhatsApp, real Google login, second PC) is `NOT VERIFIED`.
6. Small diffs. No unrelated refactors, no reformatting, no renames, no UI redesign.
7. If a test fails twice: stop, explain the root cause, do not weaken the test just to pass.
8. Git: work only on branch `phase/<id>-<slug>` created from `fix/production-hardening`. One commit per task: `<id>-T<n>: summary`. Never touch `main`. Never force-push, `reset --hard`, `clean -fd`, or delete branches. Never commit secrets, `.env`, `.dev.vars`, `*.pem`, `gym.db`, `release/`.
9. Data safety: tests use temp DB files only. Never open the real userData database. Never log phones, photos or face data in clear text.

## STOP and ask the owner (do not guess) when
- a schema change is needed that is not described in `docs/ARCHITECTURE.md`
- you want a dependency that is not in section 4 of that file
- anything would delete or rewrite user data
- a mandatory decision D-xx looks wrong or conflicts with the task
- you need a secret/credential, or a network call would leave `backend/cloud/*`
- two attempts at the same fix failed

## Mandatory decisions (summary; full text in ARCHITECTURE.md section 3)
- Member data lives only in the local SQLCipher DB. The cloud never holds member rows, photos or face data.
- Money: `payments` and `audit_log` are append-only (SQLite triggers). Corrections are `adjustment` rows with a reason. `amountPaid/amountPending` change only through `backend/ledger.js`.
- D-33: Message IPC accepts IDs and an allow-listed message purpose. Main reads the destination and message details from the database and validates the queued recipient before send and retry. Financial mutations validate newly entered amounts and derive existing balances and ledger details from database rows.
- Dates: `YYYY-MM-DD` local strings via `shared/dates.js`. FORBIDDEN: `new Date("YYYY-MM-DD")`, `toISOString().split("T")[0]`.
- Phones: `normalizeIndianPhone()` everywhere.
- IPC: channel allow-list in `preload.js`; thin handlers; every write handler calls `guardWrite()`.
- Schema changes only through `backend/migrations/NNN_name.js`, snapshot first.
- UI: no `alert()` / `confirm()`; use Toast / ConfirmDialog; no fake labels ("biometric", "fingerprint", "sensor").
- Internet only inside `backend/cloud/*`. Google login = OAuth code + PKCE in the system browser; the ID token is verified only by the Worker.
- NO deployment work until the owner says "start Stage D".

## Self-check before you report (run these, fix what they find)
```
git diff --stat
grep -rnE 'toISOString\(\)\.split|new Date\("[0-9]|alert\(|confirm\(' src backend main.js
grep -rnE 'UPDATE payments|DELETE FROM payments|UPDATE audit_log|DELETE FROM audit_log' backend main.js
git status
```
Expected: only files the phase needs; the greps empty for code you touched (explain any match); no untracked junk or secrets.

## Final report (always, exactly this format)
```
PHASE/TASK:
CHANGED FILES:
TESTS ADDED:
COMMANDS RUN + RESULT: (paste real output tails)
VERIFIED: (only what you ran)
NOT VERIFIED:
DECISIONS TAKEN (owner to review):
RISKS / FOLLOW-UPS:
```
