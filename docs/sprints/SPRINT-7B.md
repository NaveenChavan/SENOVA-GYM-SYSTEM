# Sprint 7B — Professional WhatsApp Bills, Automatic Expiry Reminders & Edit-Profile Expiry Bug

**Scope:** Replace the generic WhatsApp bill/reminder text with a
gym-branded, professional bill-style message; add a fully automatic
membership-expiry reminder sequence (before/on/after expiry, with a
repeating overdue nudge) so staff no longer have to remember to click "Send
Reminder"; and fix a bug where editing a member's Joining Date or Plan from
the Member Profile page silently left Expiry Date unchanged.

**Status:** Implemented and verified — lint, syntax checks, production
build, and targeted logic/SQL tests all passing. Not yet verified against a
live WhatsApp send with a real phone (see each part's "Not verified" note).

**Files touched:** `main.js`, `src/components/MembersList.jsx`,
`src/components/MembersPage.jsx`, `src/components/MemberProfilePage.jsx`.

**Dependencies:** none added or changed.

---

## Part 1 — Professional, gym-branded WhatsApp bill messages

### 1.1 Problem

The WhatsApp message sent on registration ("welcome bill") and on manual
"Send Reminder" clicks was a single-line, emoji-only message with no real
bill structure, and fell back to a hardcoded brand-like placeholder
(`"SENOVA GYM"` in `main.js`, `"MF FITNESS CLUB"` in `MembersPage.jsx`) when
the owner's actual gym name wasn't available — i.e. on a misconfigured
install, members would receive a message branded with a name that isn't
their gym at all.

### 1.2 Fix

- `main.js`'s `send-whatsapp-bill` handler now builds a structured,
  bill-style message for both `type: "reminder"` (pending dues) and the
  default welcome/registration case: a header with the gym's name, a
  labelled "Bill Summary" section (plan, amounts, dates), a gym contact
  line, and a closing line — instead of one plain sentence.
- Fixed the placeholder fallback in both `main.js` and
  `MembersPage.jsx`/`MembersList.jsx` from the hardcoded `"SENOVA GYM"` /
  `"MF FITNESS CLUB"` strings to a neutral `"Your Gym"`, since the gym name
  must always come from what the owner entered during onboarding/Settings,
  never a hardcoded brand name.
- Added `gymPhone` (already collected in Settings/Onboarding) to the
  message payload, both for the manual reminder (`MembersList.jsx`) and the
  registration welcome bill (`MembersPage.jsx`), so the bill includes a
  real contact line. In `MembersPage.jsx` this required adding `gymPhone`
  to the existing `gymConfig`/`gymConfigRef` pattern (rather than reading
  `settings.gymPhone` directly inside the response-handler effect), to
  avoid a stale-closure `react-hooks(exhaustive-deps)` lint warning — the
  effect's dependency array intentionally stays `[refreshAll]`, matching
  the existing pattern already used for `gymName`.

### 1.3 Verified

- [x] `npm run lint` (oxlint) — 0 warnings, 0 errors.
- [x] `node --check main.js` — valid syntax.
- [x] `npm run build` — production build succeeds.

### 1.4 Not verified

An actual WhatsApp send to a real phone was not performed in this pass —
verification was limited to code review and static checks. The message
text was reviewed by eye against the intended bill-style format.

---

## Part 2 — Automatic membership-expiry reminder sequence

### 2.1 Problem

The only way a pending-dues or expiry reminder ever reached a member was a
staff member manually clicking "Send Reminder" in the Members List — there
was no automatic notification tied to a membership actually approaching or
passing its expiry date.

### 2.2 Fix — three-stage automatic reminder, tracked per expiry cycle

Added a new `reminder_log` table (`memberId`, `reminderType`, `expiryDate`,
`sentAt`, unique on the first three columns) and a scheduler
(`checkExpiryReminders` / `startExpiryReminderScheduler`) in `main.js`:

- **"upcoming"** — sent once, when a member's `expiryDate` is exactly 2
  days away.
- **"due_today"** — sent once, on the expiry date itself.
- **"overdue"** — sent once the membership has lapsed, then **automatically
  repeated every 3 days** (`OVERDUE_REPEAT_DAYS`) for as long as the member
  stays unrenewed, instead of firing only once and going silent forever.

All three stages use new, clean message templates (no box-drawing borders,
no "this is an automated message" footer), each including the member's
first name, plan, expiry date, and the gym's name/contact from Settings.

Deduplication is keyed on `(memberId, reminderType, expiryDate)`:
`upcoming`/`due_today` use a plain `INSERT OR IGNORE` (fire once, ever, per
cycle); `overdue` uses a real SQL upsert
(`INSERT ... ON CONFLICT(...) DO UPDATE SET sentAt = excluded.sentAt`) so
its single row's `sentAt` timestamp is checked against
`OVERDUE_REPEAT_DAYS` on every scheduler tick to decide whether it's due to
resend. A renewal changes `expiryDate`, which naturally re-arms the whole
sequence for the member's next cycle.

The scheduler runs once as soon as the WhatsApp client reaches `"ready"`,
then every 6 hours for as long as the app stays open
(`EXPIRY_REMINDER_INTERVAL_MS`). It is guarded so multiple `ready` events in
one process (e.g. a reconnect) never start a second interval
(`if (expiryReminderTimer) return;`), and `checkExpiryReminders` itself
no-ops safely if `whatsappClient` is null or not connected — so a
disconnect/reconnect cycle never crashes or duplicates sends, it simply
resumes checking once reconnected.

### 2.3 Known limitation (by design, not a bug)

This only runs while the desktop app is open and WhatsApp is connected —
there is no OS-level background service. If the app is closed on the exact
day a stage falls due, that member simply receives it the next time the
app is reopened and WhatsApp reconnects (still exactly once per stage, or
once per 3-day window for "overdue", never duplicated).

### 2.4 Verified

- [x] `npm run lint` (oxlint) — 0 warnings, 0 errors.
- [x] `node --check main.js` — valid syntax.
- [x] `npm run build` — production build succeeds.
- [x] Date-diff and stage-selection logic (which of upcoming/due_today/
      overdue/none applies for a given today-vs-expiry gap) checked with a
      standalone assertion script — correct for 2-days-before, exactly-on,
      and past-expiry cases, and correctly returns "none" otherwise.
- [x] Message templates checked to confirm they contain the gym name and
      phone, greet the member by first name, and do **not** contain
      box-drawing borders or an "automated message" footer line.
- [x] The real `ON CONFLICT ... DO UPDATE` upsert SQL and the 3-day overdue
      repeat cadence were tested against actual SQLite (Node's built-in
      `node:sqlite`, same SQL as `main.js` uses) — confirmed the upsert
      does not throw a `UNIQUE` constraint error, confirmed only one row
      ever exists per member/cycle, and confirmed the repeat correctly
      waits the full 3 days before firing again.
- [x] Live end-to-end run: after resolving the Windows Application Control
      block described in Part 4, `npm run start` was run for real —
      confirmed in the terminal log that the encrypted database opened,
      the BrowserWindow loaded, and WhatsApp reached `"✓ Connected and
      ready."`, which is the exact point that triggers
      `startExpiryReminderScheduler()`.

### 2.5 Not verified

An actual WhatsApp message being received on a real phone for each of the
three stages was not performed in this pass — that requires letting real
member data reach a real expiry/near-expiry date with WhatsApp connected,
which is outside what could be exercised here without waiting for or
fabricating real calendar time against production member data.

---

## Part 3 — Edit Profile: Joining Date / Plan changes not updating Expiry Date

### 3.1 Problem

From a member's full Profile page (Members List → Info → Edit Profile),
changing **Joining Date** or **Plan** had no effect on **Expiry Date** —
the field was never recalculated in the UI, was not included in the save
request at all, and the `update-member` database handler didn't touch the
`expiryDate` column even if it had been sent. The member's real expiry date
silently stayed frozen at whatever it was before the edit, regardless of
what the staff member changed it to.

This only affected the Profile page's edit form — registration
(`MembersPage.jsx`) and the Renew flow (`MembersList.jsx`) already
recalculated expiry correctly; they just wrote to different IPC
channels/handlers (`add-member`, `renew-member`) than the one this bug was
in (`update-member`).

### 3.2 Fix

- `MemberProfilePage.jsx`: added the same plan → duration mapping already
  used by `MembersPage.jsx`/`MembersList.jsx` (Monthly → 30 days, 3 Months →
  90, 6 Months → 180, 1 Year/"year" → 365) and a `calculateExpiry(plan,
  joinDate)` helper. The **Joining Date** and **Plan** fields' `onChange`
  handlers now recompute `editForm.expiryDate` immediately whenever either
  changes. A new read-only **"Expiry Date (auto-calculated)"** field was
  added to the edit form so the recalculated value is visible before
  saving. `handleSave` now includes `expiryDate` in the `update-member`
  payload (falling back to a fresh `calculateExpiry` call if it's somehow
  unset).
- `main.js`'s `update-member` handler now accepts `expiryDate` from the
  payload and persists it via `expiryDate = COALESCE(?, expiryDate)` —
  updates it when a value is sent, and safely leaves it untouched for any
  other existing caller of this same channel that doesn't send one (e.g.
  freeze/unfreeze from `MembersList.jsx`, which spreads the full member
  object and so still sends the correct current value regardless).

### 3.3 Verified

- [x] `npm run lint` (oxlint) — 0 warnings, 0 errors.
- [x] `node --check main.js` — valid syntax.
- [x] `npm run build` — production build succeeds.
- [x] `calculateExpiry` was checked with a standalone script across all
      four plan durations, specifically including a **past** join date
      (the exact case originally reported as broken), and against a
      leap-year-spanning date — all produced the correct expiry date.
- [x] Traced the full round-trip by reading code: `startEdit` seeds the
      edit form's `expiryDate` from the member's real current value;
      changing Plan or Joining Date recalculates it client-side;
      `handleSave` sends it; `main.js` persists it with a safe fallback for
      other callers; `MembersList.jsx`'s freeze/unfreeze action (the other
      caller of `update-member`) was confirmed to still send a valid
      `expiryDate` via its existing `...member` spread, so it is unaffected
      by this change.

### 3.4 Not verified

No live click-through test in the running app (edit a real member's join
date, save, and confirm the new expiry date persists after a refresh) —
verification was code-level (tracing the data flow) plus the standalone
date-math script, not an interactive UI test.

---

## Part 4 — Environment blocker: app would not start at all (Windows Application Control)

Not a code change, but recorded here because it blocked verifying every
other part of this sprint until resolved.

### 4.1 Symptom

`npm run start` failed immediately with:

```
Error: An Application Control policy has blocked this file.
...\node_modules\better-sqlite3-multiple-ciphers\build\Release\better_sqlite3.node
```

### 4.2 Root cause

Windows **Smart App Control** was enabled and enforcing on the machine.
Despite the generic "Application Control policy" wording (and a Code
Integrity event log entry that looked like a custom enterprise WDAC
policy), `citool.exe -lp` identified the actual blocking policy as
`VerifiedAndReputableDesktop` — Smart App Control's own underlying,
Microsoft-signed policy. Confirmed it is not a corporate/IT-managed policy:
this is the user's personal machine, and the "signed by Microsoft" property
of that specific policy means no allow-rule can be added to it even with
local administrator rights — the only supported control is the on/off
toggle in Windows Security.

### 4.3 Fix

With the user's explicit, informed confirmation (this is their personal
machine, and Smart App Control cannot be re-enabled after being turned off
without a full Windows reset — this trade-off was stated plainly before
acting), Smart App Control was turned off via Windows Security → App &
browser control. Confirmed via the registry
(`HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy!VerifiedAndReputablePolicyState`)
that the state changed from `1` (enforced) to `0` (off).

### 4.4 Verified

- [x] `npm run start` after the toggle: the encrypted database opened
      successfully, the BrowserWindow loaded, and WhatsApp connected
      (`[WhatsApp] ✓ Connected and ready.`) — confirming the app is fully
      functional end-to-end, not just passing static checks.

---

## Verification summary (this sprint)

| Check | Result |
| --- | --- |
| `npm run lint` (oxlint) | 0 warnings, 0 errors |
| `node --check` | Passed on `main.js` |
| `npm run build` | Production build succeeds |
| Expiry-reminder date/stage-selection logic | Verified via standalone script |
| Expiry-reminder message templates (content/tone) | Verified via standalone script |
| Overdue repeat-cadence + SQL upsert | Verified against real SQLite (`node:sqlite`) |
| Edit Profile expiry recalculation (`calculateExpiry`) | Verified via standalone script, incl. past dates |
| IPC wiring (renderer → preload allow-list → main.js) | Verified by code trace — no new channels needed |
| Live app startup end-to-end (DB + WhatsApp) | Verified — see Part 4.4 |
| Live WhatsApp message delivery to a real phone | Not covered |
| Live click-through of the Edit Profile expiry fix in the running UI | Not covered |
| Live observation of an automatic reminder actually firing on a real expiry date | Not covered |
