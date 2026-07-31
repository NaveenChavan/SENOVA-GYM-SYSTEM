# Sprint 7A — Local Data Encryption & WhatsApp Relink Fix

**Scope:** Encrypt the local `gym.db` so a normal user opening the app's data
folder cannot read member data in plain text, and fix the bug where editing
the WhatsApp number in Settings did not actually relink WhatsApp to a new
account.

**Status:** Implemented and verified against the real, live `gym.db`, with
backups taken before every destructive step.

**Files touched:** `main.js`, `preload.js`, `crypto.js` (new, then
reworked), `db.js` (new), `src/components/SettingsPage.jsx`, `package.json`,
`README.md`.

**Dependencies:** removed `sqlite3`, added `better-sqlite3-multiple-ciphers@12.11.1`.

---

## Part 1 — Local data encryption

The encryption work went through two implementations this sprint: an
initial field-level approach (built, tested, then superseded), and a final
whole-database approach (the one shipped).

### 1.1 First attempt — field-level encryption (superseded)

Kept the existing `sqlite3` driver untouched. Encrypted only the sensitive
columns before writing them.

**What it did:**

- New `crypto.js` — `getOrCreateKey()` generated a random 32-byte AES key
  once per install, protected by Electron's `safeStorage` (DPAPI on
  Windows), stored as `enc.key` next to `gym.db`.
- `encryptField()` / `decryptField()` used AES-256-GCM, format
  `iv:authTag:ciphertext` (hex). Empty values passed through as `null`;
  decryption failed soft (returns the raw value instead of throwing) so a
  legacy plaintext row never crashes the app.
- Encrypted columns: `members.phone`, `members.notes`, and the `gymPhone` /
  `whatsappLinkedNumber` values in the `settings` table.
- Left unencrypted on purpose: `name`, `plan`, dates, amounts, `photo`,
  `faceDescriptor` (the last one to avoid a decrypt-on-every-scan cost).
- A one-time migration (`runEncryptionMigration()`) encrypted existing
  plaintext rows on first startup, guarded by a `settings.encryptionMigrated`
  flag so it never re-ran.

**Bug found and fixed within this same implementation:**

AES-GCM uses a random IV every time, so encrypting the same phone number
twice produces different ciphertext. That means `WHERE phone = ?`
duplicate-checks would stop matching once `phone` was encrypted.

Fix: added a `members.phone_hash` column (deterministic HMAC-SHA256 of the
plaintext phone), and pointed all duplicate-lookup queries at `phone_hash`
instead of the ciphertext column.

**Verified against the real, live `gym.db`:** confirmed plaintext before
migration, ran the migration, confirmed ciphertext after, confirmed a
second run correctly did nothing, and confirmed `decryptField()` reproduced
every real member's original phone number exactly.

**Why it was replaced:** this left everything *other* than the flagged
columns — names, plans, payment amounts, dates, trainer assignments — fully
readable in a generic SQLite viewer.

### 1.2 Requirement change — whole-database encryption

Asked directly whether the whole database was encrypted, the honest answer
was no. Given the choice, whole-file encryption (SQLCipher) was chosen, and
the field-level layer was removed afterward — one layer, no double
encryption.

This was flagged as a materially bigger, riskier change before starting: a
new native dependency, a full driver rewrite, and an in-place data
migration.

### 1.3 Final implementation — whole-database SQLCipher encryption

**Driver swap.** Replaced `sqlite3` (async, callback-based) with
`better-sqlite3-multiple-ciphers@12.11.1` (synchronous, SQLCipher-capable).

- Installed as an exact-pinned version.
- Its native install script (`prebuild-install || node-gyp rebuild`) was
  blocked by npm's install-scripts policy by default — approved
  individually for just this one package, recorded in `package.json`'s
  `allowScripts`. `sqlite3`'s and `puppeteer`'s scripts remain blocked,
  untouched by this change.
- Verified the prebuilt binary loads correctly under the real installed
  Electron version (42.7.0), with no ABI mismatch.
- Separately confirmed a database opened with the wrong key throws, rather
  than silently succeeding.

**`crypto.js` reworked.** Removed the field-level helpers
(`encryptField`/`decryptField`/`hashField`) entirely. It now does one
thing: `getOrCreateKey()` produces/persists/retrieves the same kind of
`safeStorage`-protected 32-byte key as before (same `enc.key` file), now
used as the SQLCipher database passphrase instead of an application-level
cipher key.

**New `db.js`.** `openEncryptedDatabase(dbPath)`:

1. Detects whether the file is still plaintext (tries a keyless open +
   schema read).
2. If plaintext, encrypts it **in place**.
3. Opens it with the key, and validates the key immediately via
   `db.pragma("schema_version")` so a wrong key fails loudly at startup
   instead of surfacing as a confusing error later.

> **Migration method — a wrong turn, then the fix.** The initial plan
> (based on generic SQLCipher guides) was to `ATTACH` a new encrypted
> database and call `sqlcipher_export()`. Tested directly — failed with
> `no such function: sqlcipher_export`. This specific package doesn't
> expose that function. Switched to `db.rekey(Buffer)` (this package's own
> documented method, wraps `sqlite3_rekey()`), tested, and confirmed
> working: encrypts a plaintext file in place, all data survives, result is
> genuinely unreadable without the key.

**`main.js` rewritten.** Every one of the ~40+ callback-style `db.run` /
`db.all` / `db.get` calls (members, trainers, attendance, settings, auth
session, all report queries) was converted to synchronous
`db.prepare(sql).run()/.get()/.all()` with `try/catch`, preserving the same
IPC response shapes and error messages as before.

Removed entirely: the old `runEncryptionMigration()`, every
`encryptField`/`decryptField`/`hashField` call, and the `phone_hash` column
usage. `members.phone` and the `settings` table are plain text again at the
application layer — now protected by the encrypted file underneath instead.

### 1.4 Startup bug found and fixed during verification

**Symptom:** a first end-to-end startup test ran with no error, but
returned an **empty** members list instead of the real data. Treated that
as a red flag rather than a pass, and investigated.

**Step 1 — ruled out a test-harness artifact.** Launching a single `.js`
file via `npx electron` (instead of `electron .`) makes Electron default
`app.getName()` to `"Electron"` instead of reading `package.json`'s real
`"name": "frontend"`. That resolves `app.getPath("userData")` to a
different, empty folder — a stray empty `gym.db` got created there during
testing and was deleted afterward. The real `gym.db` was never touched by
this.

**Step 2 — found the real bug.** After fixing the test harness
(`app.setName("frontend")` to match the real app), the same startup
sequence instead failed loudly with `"file is not a database"` against the
real encrypted file. Narrowed it down precisely:

- `safeStorage.isEncryptionAvailable()` returns `false` when checked
  *before* `app.whenReady()` resolves, and `true` after — in the same
  process. Confirmed directly by logging both.
- `crypto.js`'s `getOrCreateKey()` treats `isEncryptionAvailable() === false`
  as "OS credential store unavailable, fall back to a weaker
  machine-derived key."
- `main.js` originally opened the database at module load time — **before**
  `app.whenReady()`. So on every real launch, it would silently derive the
  wrong key and fail to open its own already-encrypted database.

**Fix:** moved database initialization into a new `initializeDatabase()`
function, called as the first line inside `app.whenReady().then(...)`,
before `BrowserWindow` creation. All `ipcMain` handlers still safely
reference the same `db` variable (changed from `const` to `let`), since
they only ever fire after the renderer has loaded — always after
`app.whenReady()` has resolved.

**Re-tested after the fix:** no fallback-key warning, correct real key
used, all real member data intact and correctly readable.

### 1.5 One-off cleanup for this specific install

The live `gym.db` already had leftover field-level AES-GCM ciphertext in
`members.phone`/`notes` and `settings.gymPhone` from the superseded 1.1
implementation. Before running the SQLCipher migration, a one-time cleanup
pass decrypted those specific values back to plaintext (using the old
field-decrypt logic and the same `enc.key`), so the data displays correctly
under the new scheme.

**Gap found after shipping:** this first cleanup pass missed
`attendance.phone`. The Attendance History page kept showing raw ciphertext
(`70cf51a8e34088b498fd13cf:d4dd5f3e9b804b0d62121f7e3f282bce:...`) next to
member names, because 8 of the 9 existing attendance rows still held the
old field-level ciphertext — only rows written after the SQLCipher
migration were plaintext. Caught from a screenshot of the running app, not
from the original verification pass. Fixed with the same decrypt-and-write
approach as the other columns; confirmed all 8 affected rows now show the
correct real phone number for their member.

This was specific to this database's history — a fresh install with no
prior field-encryption never hits this code path at all.

### 1.6 Verification against the real, live `gym.db`

- [x] Confirmed plaintext state before migration.
- [x] Ran the real `rekey()` migration against it.
- [x] Confirmed all real member records (name + phone) read back correctly
      afterward.
- [x] Confirmed the file is genuinely unreadable without the key — opening
      it raw throws `"file is not a database"`. No table names, schema, or
      data visible in a generic SQLite viewer or text editor.
- [x] Confirmed idempotency — a second open does not re-attempt migration.
- [x] After the `app.whenReady()` fix, re-verified full startup end-to-end.
- [x] `npm run lint` (oxlint) — 0 warnings/errors.
- [x] `node --check` passed on `main.js`, `db.js`, `crypto.js`, `preload.js`.

**Not verified in this pass:** a full packaged production build, and
multi-day/multi-restart durability beyond what was tested here.

### 1.7 Docs updated

`README.md`:
- Technology stack table now lists the encrypted driver.
- New "Where data is stored" paragraph explains the encryption,
  `safeStorage`/`enc.key` mechanism, and automatic one-time migration.
- New bullet in "Security and data notes" states plainly that the whole
  file — not just individual columns — is unreadable without the key.

---

## Part 2 — WhatsApp number not relinking when changed in Settings

### 2.1 Root cause

The `gymPhone` field in Settings ("WhatsApp Gateway Phone Number") is
purely a display label used inside outgoing bill/reminder message text —
it has no connection to which `whatsapp-web.js` session is actually active.

The actual linked account is determined entirely by whichever phone scanned
the QR code when `LocalAuth()`'s session was first created and persisted to
`.wwebjs_auth/session` on disk. Editing the Settings field only ever
changed the label; nothing in the code told `whatsappClient` to drop the
existing session and start a new one.

### 2.2 Fix

- Added `relinkWhatsApp()` in `main.js`:
  1. Logs out and destroys the current `whatsappClient` (so WhatsApp's
     servers see the session end, not just an abandoned local session).
  2. Deletes the persisted `.wwebjs_auth` folder.
  3. Runs the existing `cleanStaleLocks()`.
  4. Resets status to `INITIALIZING` and calls `initWhatsApp(0)` — reusing
     the same retry/watchdog/QR machinery as normal startup, producing a
     fresh QR code to scan.
- Exposed via a new `relink-whatsapp` IPC channel (`ipcMain.handle`), added
  to `preload.js`'s `INVOKE_CHANNELS` allow-list.
- On a successful `ready` event, the actually-connected number
  (`whatsappClient.info.wid.user`) is now persisted separately as
  `settings.whatsappLinkedNumber`, distinct from the typed `gymPhone` label.
- `SettingsPage.jsx`: added a visually distinct "Reconnect WhatsApp" button
  (separate from "Save Configuration"), gated behind a confirmation dialog,
  disabled while WhatsApp status is `INITIALIZING`/`RETRYING`/`QR_READY`. A
  new panel shows the currently-linked number read-only, with a warning if
  it differs from the typed label.
- Confirmed the existing `send-whatsapp-bill` handler's
  `whatsappClient && whatsappStatus === "CONNECTED"` guard already protects
  against sending mid-relink — no change needed there.

### 2.3 Not verified

An actual live end-to-end relink with two real WhatsApp accounts and
physical phones was not performed (needs hardware/accounts outside this
environment). The code path was verified by reading the existing,
already-working `initWhatsApp` retry/QR/status flow being correctly reused,
plus lint and syntax checks.

---

## Verification summary (this sprint)

| Check | Result |
| --- | --- |
| `npm run lint` (oxlint) | 0 warnings, 0 errors |
| `node --check` | Passed on `main.js`, `db.js`, `crypto.js`, `preload.js` |
| Real `gym.db` migration | Verified — all real member records intact |
| Whole-file encryption | Verified genuine — unreadable without key |
| Idempotency | Verified — no re-migration on second run |
| Packaged production build | Not covered |
| Live WhatsApp relink (real accounts) | Not covered |
| Multi-machine key portability | Not covered |

Backups from this sprint remain in `%APPDATA%\<app-name>\` (not deleted):

- `gym.db.backup-before-encryption`
- `gym.db.backup-before-sqlcipher-20260730-123802`
- `gym.db.backup-before-sqlcipher-test-20260730-164703`
- `enc.key.backup-before-sqlcipher-20260730-123802`

---

## Part 3 — Follow-up: WhatsApp still not connecting (found after Part 2 shipped)

Reported the next day: WhatsApp would not connect at all, on a machine
where it had worked before. Two separate, unrelated bugs were found and
fixed — neither caused by the encryption or relink work in Parts 1–2.

### 3.1 Corrupted Chrome binary (blocked every WhatsApp connection attempt)

**Symptom:** WhatsApp's status never got past `INITIALIZING`/`RETRYING`,
retrying with backoff and eventually failing, every time.

**Investigation:**

- `.wwebjs_auth/session` existed but was empty — no saved session, as
  expected after a reset, so first suspicion was "just needs a fresh QR
  scan." Not the actual problem.
- Checked `whatsapp-web.js`'s dependency chain: it launches Chrome via
  `puppeteer.launch(...)` with no `executablePath` override, so it needs
  puppeteer's own downloaded Chrome binary.
- Found `puppeteer@24.38.0`'s install script (`postinstall: node
  install.mjs` — the step that downloads and extracts Chrome) had been
  sitting **blocked** in npm's install-scripts policy the whole time
  (`npm install-scripts ls` showed it undone) — pre-existing, unrelated to
  anything changed in this sprint.
- `C:\Users\<you>\.cache\puppeteer\chrome\` had only a **truncated 115MB
  zip** (real size ~191MB) and no extracted `chrome.exe` — a previously
  interrupted/corrupted download.

**First fix attempt — approved the script, retried the download.** Ran
`npm install-scripts approve puppeteer`, then `npx puppeteer browsers
install chrome` directly. The zip now downloaded at the correct full size
(191MB), but **extraction consistently stopped after only 3 small files**
(a manifest, an `ABOUT` file, one small DLL) — never reaching the large
`chrome.exe`/`chrome.dll`. Reproduced this exact truncation 3 times in a
row with a fully clean cache each time.

**Root cause:** Windows Defender's real-time protection
(`RealTimeProtectionEnabled: True`, confirmed via `Get-MpComputerStatus`)
was intercepting/locking the large executable files mid-extraction at
puppeteer's specific cache path — a well-known category of AV interference
with npm packages that unzip a browser binary.

**Actual fix:** extracted the same zip manually with PowerShell's
`Expand-Archive` into a temp folder (which completed cleanly, all 32 files
including `chrome.exe`), then copied that complete result into puppeteer's
expected cache location (`~/.cache/puppeteer/chrome/win64-<version>/chrome-win64/`).
Verified `npx puppeteer browsers install chrome` now reports the
executable found and correct, and confirmed with a standalone script that
Chrome actually launches headlessly and can load a real page (not just
that the file exists).

### 3.2 Vite dev server crashing when WhatsApp's Chromium session writes files

**Symptom:** with Chrome now working, the next `npm run start` crashed the
whole dev server outright:

```
Error: EBUSY: resource busy or locked, watch
'...\.wwebjs_auth\session\Default\Network\Cookies'
```

**Root cause:** `.wwebjs_auth/` (WhatsApp's live Chromium profile —
cookies, LevelDB, cache) lives at the project root, and Vite's dev-server
file watcher watches the whole project root for hot-reload by default.
Chromium locking/rewriting a file inside that folder mid-session threw an
unhandled `EBUSY` from Vite's watcher and killed the entire process — with
no relation to any actual source file needing a reload.

**Fix:** added `server.watch.ignored: ["**/.wwebjs_auth/**"]` to
`vite.config.js`, excluding it from the watcher entirely. (`.wwebjs_auth/`
was already correctly gitignored — this was purely a dev-server-crash bug,
not a version-control issue.)

**Verified:** ran a fresh `npm run start` for 45 seconds — WhatsApp reached
its Chromium-launch phase (past the point that crashed Vite before) with
no `EBUSY` error and Vite still serving.

### 3.3 Separately confirmed (no bug)

- Network connectivity was fine throughout (`Resolve-DnsName` and
  `Test-NetConnection` to `web.whatsapp.com` both succeeded) — the
  in-app `[WhatsApp] Network check failed after 10 attempts` message seen
  once is non-fatal by design (the code proceeds anyway) and not
  investigated further as a blocking issue.
- A ciphertext string reported as still visible in the Attendance History
  UI (`70cf51a8e34088b498fd13cf:...`) was re-checked directly against the
  database and found to already be correct plaintext (fixed in §1.5) — the
  screenshot was stale renderer state from before that fix, not a data
  regression.

### 3.4 Files touched

`vite.config.js` (new `server.watch.ignored` setting). No application code
(`main.js`, `db.js`, `crypto.js`) changed in this part — both root causes
were environment/tooling issues (a corrupted local Chrome cache, and a
missing watcher exclusion), not application bugs.

### 3.5 Not verified

An actual successful QR scan and `CONNECTED` status was not confirmed
end-to-end in this pass — verification stopped at "Chrome launches
correctly" and "Vite no longer crashes." The next real-world run (with a
phone scanning the QR code) is the remaining open item.
