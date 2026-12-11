# SENOVA Gym Management System

SENOVA is a desktop gym management application for gym owners and front-desk
staff. It runs as an offline-first [Electron](https://www.electronjs.org/)
desktop app with a [React](https://react.dev/) + [Vite](https://vitejs.dev/)
interface and a local [SQLite](https://www.sqlite.org/) database, so member
member records live on the gym’s computer. The Owner can opt into encrypted cloud backups and crash reporting when those services are enabled. The optional WhatsApp integration sends bills and membership reminders according to saved member preferences.

---

## Table of contents

- [Feature overview](#feature-overview)
- [Technology stack](#technology-stack)
- [Developer setup](#developer-setup)
  - [Prerequisites](#prerequisites)
  - [Install](#install)
  - [Run in development](#run-in-development)
  - [Build for production](#build-for-production)
  - [Lint](#lint)
  - [Project structure](#project-structure)
  - [Where data is stored](#where-data-is-stored)
- [User guide](#user-guide)
  - [First-time setup (Onboarding)](#first-time-setup-onboarding)
  - [Registering a member](#registering-a-member)
  - [Capturing a member photo](#capturing-a-member-photo)
  - [Managing members](#managing-members)
  - [Trainers](#trainers)
  - [Attendance](#attendance)
  - [Reports and exports](#reports-and-exports)
  - [Settings](#settings)
  - [WhatsApp messaging](#whatsapp-messaging)
- [Camera capture troubleshooting](#camera-capture-troubleshooting)
- [Security and data notes](#security-and-data-notes)
  - [Renderer security (context isolation)](#renderer-security-context-isolation)

---

## Feature overview

- **Member registration** — Register members with plan, trainer assignment,
  payment details, join/expiry dates, and a profile photo.
- **Camera capture (USB + Mobile QR)** — Capture the member photo from a USB
  webcam, or hand off to a phone by scanning a QR code. See
  [Capturing a member photo](#capturing-a-member-photo).
- **Member list and management** — Search, edit, renew, and delete members.
- **Trainers** — Add trainers with specializations and see their assigned
  client load.
- **Attendance** — Mark daily member check-ins by mobile number or by
  **face scan** (matches the live camera against the member's registered photo),
  and review attendance history.
- **Reports** — Revenue, member growth, attendance, pending payments, expiring
  members, and trainer-load reports, each exportable to PDF and CSV.
- **Dashboard/overview** — At-a-glance summary cards.
- **Payments ledger** — Every payment is recorded; revenue reports add up all
  payments (renewals and deleted members do not change past revenue). Collect
  pending dues from the members list or profile.
- **WhatsApp integration** — Bills and expiry reminders go through a paced queue
  (see [WhatsApp messaging](#whatsapp-messaging)). Unofficial: read the risk note.
- **Backup/restore** and **licensing** — see [Backup and restore](#backup-and-restore)
  and [Licensing](#licensing).

> Note: photos are stored as base64 JPEG text inside the SQLite `members.photo`
> column. This is unchanged by the camera feature and is intentional for this
> release.

---

## Technology stack

| Layer | Technology |
| --- | --- |
| Desktop shell | Electron (isolated renderer — see [Renderer security](#renderer-security-context-isolation)) |
| UI | React 19 + Vite 8 |
| Styling | Tailwind CSS |
| State | Zustand (`src/store/gymStore.js`) |
| Database | SQLite with SQLCipher. At-rest protection depends on the OS credential store. |
| QR generation | `qrcode.react` (`QRCodeSVG`) |
| Face recognition | `@vladmandic/face-api` (TensorFlow.js), vendored in `public/vendor/`, models in `public/models` |
| Messaging | `whatsapp-web.js` |
| Linting | Oxlint |

---

## Developer setup

### Prerequisites

- **Node.js 20.19+ on the 20.x line, or 22.12+** and npm (required by Vite).
- Windows, macOS, or Linux desktop (the app is developed and tested on Windows).

### Install

```bash
npm install
```

### Run in development

```bash
npm run dev
```

This starts Vite on `http://127.0.0.1:5173`, then opens the SENOVA Gym desktop
window in Electron. Keep the terminal open while using the app. Close the
window or press Ctrl+C to stop the development session. `npm start` also
starts both processes.

For browser-only renderer work, use:

```bash
npm run dev:renderer
```

Electron-only features are unavailable in the browser. Stop an existing
renderer-only session before using `npm run dev` because both commands use
port 5173.

### Linux sandbox setup

On Ubuntu with AppArmor user namespace restrictions enabled, Electron may exit
with a `SUID sandbox helper` error. An administrator can allow user namespaces
for this checkout’s Electron executable using an
[application-specific AppArmor profile](https://discourse.ubuntu.com/t/mantic-minotaur-release-notes/35534).
This keeps Chromium’s process sandbox enabled. Run from the repository folder:

```bash
electron_path=$(node -p 'require("electron")')
sudo tee /etc/apparmor.d/senova-electron-dev >/dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>

profile senova-electron-dev "$electron_path" flags=(unconfined) {
  userns,
}
EOF
sudo apparmor_parser -r /etc/apparmor.d/senova-electron-dev
npm run dev
```

### Build for production

```bash
npm run build     # frontend bundle in dist/
npm run dist      # Windows installer (see docs/PACKAGING.md)
npm test          # unit tests
```

### Lint

```bash
npm run lint
```

### Project structure

```
.
├── main.js                     # Electron main process: DB, IPC, WhatsApp, camera-session relay
├── preload.js                  # contextBridge: exposes an allow-listed IPC API to the renderer
├── scripts/
│   └── sync-face-api-vendor.js # Copies face-api's prebuilt ESM bundle into public/vendor/ (postinstall)
├── src/
│   ├── App.jsx                 # Tab router + onboarding gate
│   ├── main.jsx                # React entry
│   ├── store/gymStore.js       # Zustand store (members/trainers/settings via IPC)
│   ├── context/UIContext.jsx   # Toasts / shared UI helpers
│   ├── services/
│   │   ├── cameraServer.js     # Local HTTP capture server + session/token lifecycle
│   │   └── faceRecognition.js  # face-api wrapper: models, descriptors, matching
│   └── components/
│       ├── MembersPage.jsx     # Member registration form (opens CameraCapture)
│       ├── CameraCapture.jsx   # Reusable USB + Mobile-QR camera modal
│       ├── MembersList.jsx     # Member directory (search/filter, renew, freeze, delete)
│       ├── MemberProfilePage.jsx # Full-page member profile — view & edit all details
│       ├── TrainerDashboard.jsx
│       ├── AttendancePage.jsx  # Phone-number + Face Scan attendance
│       ├── ReportsPage.jsx + reports/*
│       ├── OverviewGrid.jsx
│       ├── SettingsPage.jsx
│       ├── WhatsAppHistory.jsx
│       └── OnboardingWizard.jsx
└── README.md
```

The renderer runs with `nodeIntegration: false` and `contextIsolation: true`; it
talks to the main process exclusively through `window.electron.ipcRenderer`, a
minimal API exposed by `preload.js` via `contextBridge` (see
[Renderer security](#renderer-security-context-isolation)). The Zustand store
registers the IPC response listeners once and broadcasts data to all pages.

### Where data is stored

The SQLite database lives in Electron's per-user data directory
(`app.getPath("userData")`) as `gym.db`. On Windows this is typically:

```
C:\Users\<you>\AppData\Roaming\<app-name>\gym.db
```

`gym.db` uses whole-file SQLCipher. At-rest protection depends on a random key
protected by the OS credential store through Electron `safeStorage`. The
protected key is stored alongside the database as `enc.key`. Development and
compatible older databases may run with a reproducible fallback key, which
provides no reliable at-rest protection. The app shows a warning in fallback
mode. See [Security and data notes](#security-and-data-notes).

Tables: `members`, `trainers`, `attendance`, `settings`, `reminder_log`, `payments`, `message_log`, `app_state` (and `auth_session`, no longer used).

---

## User guide

### First-time setup (Onboarding)

On first launch, set the Owner PIN and enter the gym details. Onboarding shows
the time remaining or the activation options available for this PC. Choose
**Open backup settings** to restore an existing backup before finishing setup.
The Owner can save the backup recovery sheet from onboarding or Settings.

### Registering a member

1. Open the **Members** tab (the onboarding terminal).
2. Fill in the member's full name and 10-digit mobile number (both required).
   Name must contain only letters, spaces, dots, or hyphens.
3. Choose the plan, optional trainer, joining date, payment mode, and amounts.
   The expiry date is calculated automatically from the plan.
4. Optionally capture a photo — see below.
5. Save the member. A WhatsApp bill can be queued when the member permits
   messages and the linked provider is ready. Check the WhatsApp tab for the
   delivery result.

### Capturing a member photo

Click **Click Photo** on the registration screen to open the camera window.
The registration form stays open behind it — you never lose your entry. The
window has two tabs; it opens on **Mobile Camera** by default. Saved photos are
normalized to a 480 × 480 JPEG in both modes.

**Mobile Camera (phone via QR):**

1. The Owner enables phone capture in Settings. Scan the QR code from a phone
   connected to the same private staff network or hotspot, then enter the
   four-digit code shown in the desktop app.
2. The phone opens a simple capture page — take or choose a photo and tap
   **Upload Photo**.
3. The desktop status moves through **Waiting for phone → Photo received →
   Saved**.
4. Review the preview, then **Save Photo** (or **Retake** to start a fresh,
   new QR session).

Notes:
- The phone and the gym computer must be on the **same network**.
- Each QR is single-use and expires after **3 minutes**. After expiry the
  desktop shows **Expired** and offers **Generate New QR Code**.
- If the computer has more than one network address, a dropdown lets you pick
  which one the phone should connect to.

**USB Camera:**

1. Switch to the **USB Camera** tab.
2. If more than one camera is connected, pick one from the device dropdown.
3. A live preview appears — click **Capture**.
4. Review the square preview, then **Save Photo** (or **Retake**).

### Managing members

Open the **Members List** tab to search, renew, freeze/unfreeze, or delete
members. Click a member's name/photo (or the **Info** button) to open their
full **Member Profile** page — a dedicated view with the photo and identity
on the left and all membership/ledger details on the right. Click **Edit
Profile** there to make every field editable in place (name, phone, age,
sex, plan, trainer, join date/time, payment mode, status, amounts, and photo
retake), then **Save Changes** or **Cancel**. Changes broadcast back to
every page automatically.

### Trainers

The **Trainer** tab lets you add trainers (with a specialization and phone) and
shows how many active clients each trainer is assigned. Deleting a trainer
reassigns their clients to "General Training".

### Attendance

The **Attendance** tab marks a member's daily check-in (one per member per day)
and lets you review attendance for a chosen date. There are two ways to check a
member in:

**Name or Phone** (default) lets you search by member name or Indian mobile number.
Choose the intended member if several match. The app marks attendance for an
active member and shows their registered photo when available.

**Face Scan** — matches a live camera image against members' **registered
photos** (the ones captured during registration):

1. Switch to the **Face Scan** tab. The camera starts and
   the app loads the face models, then prepares each member's face data.
   Face descriptors are normally computed once, at registration/photo-save
   time, and cached — this step only needs to (re)compute them for members
   whose descriptor is still missing (e.g. photo added before this feature
   shipped).
2. Position the member's face in the frame — a bounding-box overlay shows
   when a face is detected, and turns red if more than one face is in frame
   (only a single person can be scanned at a time).
3. Click **Scan Face & Mark Attendance**. On a confident match, the member's
   card appears (with photo), the same active/expiry checks run, and
   attendance is marked automatically.
4. If no confident match is found, the app reports the closest distance so you
   can retry with better lighting/angle or fall back to phone-number entry.
5. After a successful match, the scanner enters a short cooldown (a few
   seconds) so a member lingering in front of the camera doesn't repeatedly
   retrigger a duplicate scan attempt.

A **Resync Faces** button force-recomputes and re-saves every member's face
descriptor from their stored photo, overwriting any cached ones — use it after
a bulk photo re-upload, or after changing the match threshold in Settings.

Notes and limitations:
- Face matching works only for members who registered **with a clear,
  front-facing photo**. Members without a detectable face in their photo are
  flagged with a "⚠ no face detected — retake photo" badge in the Members
  List, and can only be checked in by phone until the photo is retaken.
- The match threshold (how strict a face match must be) is configurable from
  **Settings → Face-Scan Attendance Tuning** and takes effect immediately —
  no restart required.
- Recognition runs fully **offline and on-device** (models bundled locally,
  nothing sent to the internet).
- Face check-in asks for two blinks or a head turn before recording attendance.
  Use the front desk when the challenge or match fails.

### Reports and exports

The **Reports** tab provides revenue, member-growth, attendance, pending-
payments, expiring-members, and trainer-load reports with filters. Each report
can be exported to **PDF** or **CSV** via the export bar.

### Settings

The **Settings** tab manages the gym details, membership plans (name, days, price), the WhatsApp daily limit, face-match threshold, backups and the license.

### WhatsApp messaging

The app uses `whatsapp-web.js`, an **unofficial** way to drive WhatsApp Web. It
is not the WhatsApp Business API. WhatsApp can restrict or ban a number that
sends automated messages, and nothing here can prevent that. Reduce the risk:

- Use a **dedicated SIM/number for the gym**, not a personal one.
- Messages are sent **one at a time, 20 to 45 seconds apart**, up to a **daily
  limit** (default 150, change it in Settings).
- Expiry reminders: 2 days before, on the day, then at most 3 overdue
  reminders (3+ days apart, none later than 30 days after expiry).
- Members added with reminders switched off (profile checkbox) get none.

Linking needs Google Chrome or Microsoft Edge on the PC. Scan the QR code in
the **WhatsApp** tab (Linked Devices). The tab lists the last 100 messages with
their real status (queued, sent, failed); failed ones have a **Retry** button.
When WhatsApp is disconnected, a bill is logged as failed ("WhatsApp
disconnected") instead of silently dropped.

### Backup and restore

To move databases between PCs or Windows accounts, use **Settings > Backup & Restore**.
The database normally uses a key protected by the original OS credential store.

- **Create Backup Now** saves a passphrase-encrypted v2 archive after verifying
  database integrity, member and payment counts, and the ledger total.
  Keep the passphrase safely. A lost backup passphrase cannot be recovered.
- **Restore From Backup** (works on another PC) asks for the passphrase,
  replaces all current data and restarts the app. The previous database is
  kept next to it as `gym.db.bak-<time>`.
- **Automatic daily backup** writes to a folder you choose and keeps the
  newest 7.
- Before any upgrade that changes the database, the app also saves a snapshot in
  `<data folder>\backups`.

### Licensing

In the offline default configuration, a 30-day local trial begins on first run.
With cloud licensing enabled, an unactivated installation has up to seven
days to activate. Google activation receives a signed, machine-bound license
and a server-managed trial starts at activation. The Owner can also enter
a signed offline license issued for this PC.

When a license limits writes, the app still allows the gym to view, export,
back up and restore data and record attendance. The Owner PIN can be recovered
with a supported, signed one-time code, or with fresh sign-in to the linked
Google account when enabled. The release signing and recovery drills are
tracked in [Owner verification](docs/OWNER-TODO.md).

---

## Camera capture troubleshooting

- **Phone can't reach the page after scanning:** the phone and computer must be
  on the same Wi-Fi/LAN. If the computer has multiple networks (e.g. a VPN or
  virtual adapter), use the network-address dropdown to select the correct one,
  which reissues the QR.
- **Windows Firewall prompt:** the capture server listens on a local port
  (default `47521`, or the next free port). Allow access on private networks so
  the phone can connect.
- **"Expired" status:** QR codes expire after 3 minutes and are single-use.
  Click **Generate New QR Code** (or **Retake**) to start a fresh session.
- **USB camera permission denied:** allow camera access when prompted and click
  **Retry Camera**.
- **USB camera unplugged mid-use:** the window shows an error and falls back to
  another available camera; reconnect the device and click **Retry Camera**.

---

## Security and data notes

- **At-rest protection depends on the OS credential store.** New packaged
  installations require protected key storage. The app can open compatible
  existing fallback databases and development databases with a persistent
  warning. The fallback key is reproducible without OS credentials and offers
  no reliable protection for stored data. When OS key storage becomes
  available, the app attempts a snapshot-backed upgrade and verifies the new
  key before continuing.
- Phone photo capture is off by default. The Owner can enable it in Settings.
  Each session uses the first phone IP, a single-use token, and a four-digit
  code shown on the desktop. It expires after three minutes or five wrong codes.
  Phone capture uses unencrypted HTTP. Use only on a private staff network or
  phone hotspot, not on member Wi-Fi.
- Member photos are stored as base64 JPEG text in SQLite. This is intentional
  for this release; migrating photo storage to files is a possible future
  change.
- Face recognition runs entirely **on-device and offline** — the model weights
  are bundled in `public/models`. Matching happens on the PC. Photos and descriptors can be included in encrypted backups the Owner chooses to make. Each
  member's face embedding (a 128-number descriptor derived from their registered
  photo) is cached in the `members.faceDescriptor` column so it isn't recomputed
  every scan. Attendance checks a short movement challenge with local face
  landmarks (see the Attendance section).

### Renderer security (context isolation)

The Electron renderer runs with `nodeIntegration: false` and
`contextIsolation: true`. It has no access to Node.js globals (`require`,
`process`, `Buffer`, `module`) or the raw Electron `ipcRenderer` — the only
bridge into the main process is the explicit, allow-listed API that
`preload.js` exposes via `contextBridge.exposeInMainWorld("electron", ...)`.
Every IPC channel the renderer is allowed to use is named in `preload.js`'s
channel allow-lists; a channel not on that list is rejected rather than
silently passed through. This is the standard, currently-recommended Electron
security posture and replaces an earlier `nodeIntegration: true` /
`contextIsolation: false` configuration.

> Implementation note: `@vladmandic/face-api`'s bundled TensorFlow.js internals
> define a class method literally named `import`, which some bundler dev/build
> transforms can mis-rewrite as a dynamic `import()` call and corrupt. To avoid
> that, the package's prebuilt browser bundle is vendored as a static asset in
> `public/vendor/` (kept in sync automatically via the `postinstall` script —
> see `scripts/sync-face-api-vendor.js`) and loaded at runtime by URL instead of
> as a normal module import.
