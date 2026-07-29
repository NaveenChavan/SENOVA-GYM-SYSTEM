# Sprint 6B — Post-6A Regression Fixes & Members Directory Profile UX

**Scope:** Two regressions surfaced after the Sprint 6A `contextIsolation` rework (duplicate/flickering toast notifications; missing profile photo in the Members Directory); an initial click-to-view UX improvement; and a follow-up full rewrite of member viewing/editing into a dedicated, full-page, directly editable Member Profile screen.

**Status:** Implemented. Not yet committed as a numbered git commit — changes are in the working tree on top of Sprint 6A (`b1fddc7`).

**Files touched (cumulative across this sprint):** `preload.js`, `main.js`, `src/App.jsx`, `src/context/UIContext.jsx`, `src/components/ui/ConfirmDialog.jsx`, `src/components/MembersPage.jsx`, `src/components/MembersList.jsx`. **Net-new file:** `src/components/MemberProfilePage.jsx`. Docs: `README.md`, `docs/sprints/CHANGELOG.md`.

---

## Part 1 — Regression fixes + first-pass click-to-view UX

### 1.1 Bug — Duplicate / flickering toast notifications

Reported symptom: a single action (add member, delete member, freeze/unfreeze, etc.) sometimes popped up the same success toast multiple times in the top-right corner (observed at various points as 4, 5, then 2 stacked identical toasts across iterations of the fix).

#### Root cause (found in three layers, fixed incrementally as each was uncovered)

**Layer 1 — `preload.js`'s IPC listener bridge (structural, affects every response channel).**
Sprint 6A's `contextIsolation` rework replaced direct `window.require("electron")` access with a `contextBridge`-wrapped `window.electron` from a new `preload.js`. That bridge's `on()`/`removeListener()` implementation tracked wrapped listeners **keyed by listener function reference** in a `Map`. If `on(channel, listener)` was ever called again for the same channel with a **different** closure before the previous registration's `removeListener` had run (e.g. a component's response-listener `useEffect` re-registering with a freshly created handler before its previous mount's cleanup fires — React StrictMode's dev-only double-invoke of effects being the most common trigger), the old and new listeners coexisted: both fired on the next event, each independently calling `showToast()`.
- **Fix:** `preload.js` now enforces **at most one live real `ipcRenderer` listener per channel, full stop** — a new `on()` call for a channel always detaches whatever listener (same reference or not) is currently registered for that channel before installing the new one. Every response channel in this app is owned by exactly one component, so this is a safe, permanent invariant rather than a per-case patch. Verified with a standalone Node simulation: two different closures registering back-to-back on the same channel with no cleanup in between now leave exactly one live listener.

**Layer 2 — Unguarded mutation sends in `MembersList.jsx` and `MembersPage.jsx`.**
Several actions sent their IPC mutation directly from a click handler with no protection against being invoked more than once before the first request's response arrived:
- `MembersPage.jsx`'s `handleSave` (add member) — no guard against a double-click/double-Enter submitting twice.
- `MembersList.jsx`'s `triggerDelete`, `handleSaveEdit`, `handleRenew`, and especially **`triggerFreeze`** (Freeze/Unfreeze), which had *no* in-flight guard at all — every click sent a fresh `update-member`, and since `main.js` correctly replies once per message, N clicks produced N genuinely distinct, legitimate responses, each toasted once.
- **Fix:** each of these now tracks its own in-flight state (`pendingRequestIdRef` in `MembersPage.jsx`; `pendingDeleteIdsRef`, `pendingUpdateRef`, `pendingRenewRef` in `MembersList.jsx`) and ignores a repeat send while a request for the same action is still outstanding. `triggerFreeze` was folded into the same `pendingUpdateRef` guard already used by the (then-inline) edit-details save flow, since both hit `update-member-response`.

**Layer 3 — `ConfirmDialog.jsx` / `UIContext.jsx`'s confirm flow.**
`ConfirmDialog`'s Confirm/Cancel buttons had no disabled state after being clicked, so a fast repeated click (or multiple click events landing before React removed the dialog from the DOM) could invoke `onConfirm` more than once, each triggering its own IPC send. Separately, `UIContext.jsx`'s `showConfirm()` overwrote `confirmResolveRef.current` on every call with no guard, silently orphaning any previous still-pending confirmation.
- **Fix:** `ConfirmDialog.jsx`'s buttons now disable themselves (`isResolved` state) on first click. `UIContext.jsx`'s `showConfirm()` now ignores a second call while one is already pending instead of overwriting the resolver.

#### Files changed
`preload.js`, `main.js` (temporary diagnostic logging added and removed during investigation), `src/context/UIContext.jsx`, `src/components/ui/ConfirmDialog.jsx`, `src/components/MembersPage.jsx`, `src/components/MembersList.jsx`.

#### Verification
`node --check` on `main.js`/`preload.js`, `npx oxlint` (0 warnings/errors across all touched files), `npm run build` (compiles clean) after each layer of the fix; a standalone Node script simulating the exact overlapping-listener scenario confirmed the `preload.js` fix holds.

---

### 1.2 Bug — Missing profile photo in Members Directory

Reported symptom: after Sprint 6A, the member profile still opened with all other data present, but the profile photo was empty.

#### Root cause
Sprint 6A's rework of `MembersList.jsx` (adding the face-descriptor warning badge, retake-photo button, etc.) never wired `member.photo` into an actual `<img>` anywhere in the component — the table-row avatar always rendered the initial-letter circle, and the "Info" details panel never referenced `member.photo` at all except as a truthiness check for the "⚠ no face detected" badge. This was **not** a data-flow bug: `main.js`'s `SELECT * FROM members`, the IPC response, and the Zustand store all carried `photo` through intact (confirmed by `AttendancePage.jsx`'s `MemberAvatar` rendering the same field correctly elsewhere) — the binding was simply missing in this one component's rendering.

#### Fix
Added a `MemberAvatar` component in `MembersList.jsx` that renders `member.photo` as a real `<img>` when present, falling back to the existing initial-letter circle otherwise. Wired into both the table-row avatar and the (then-inline) profile details panel. No database, IPC, or store changes were needed.

#### Files changed
`src/components/MembersList.jsx`.

---

### 1.3 First-pass UX — click name to open profile, edit from profile (superseded by Part 2)

Requested improvement: clicking a member's name/photo should open their full profile directly (previously only the separate "📋 Info" button or the "⋮" menu did this), and the profile view should offer a direct path into editing.

> **Superseded:** this iteration kept the profile as an inline `<tr>` expanding below the clicked row. It was replaced in Part 2 below by a dedicated full-page profile. Recorded here for history.

- The name/avatar cell in the Members Directory table became itself a button that toggled an inline profile details row (`detailsId` state), with a hover highlight.
- The inline details row gained an "🖊️ Edit Details" button next to the photo, which closed the panel and opened the existing inline edit row directly.
- The "⋮" menu's own "Edit Details" / "Info" / "Renew" entries were left unchanged as an additional, faster entry point.

#### Files changed
`src/components/MembersList.jsx`.

#### Verification
`npx oxlint` (0 warnings/errors), `npm run build` (compiles clean).

---

## Part 2 — Full-page, directly editable Member Profile (replaces Part 1.3)

### 2.1 Problem

The inline `<tr>` profile panel from Part 1.3 was cramped, pushed surrounding table rows around, and kept editing as a *separate* in-table state (`editingId`/`editForm`) reached only via the "⋮" menu's "Edit Details" — inconsistent with the "click name to view" entry point added in Part 1.3. This part replaces both the inline view panel and the inline edit row with one dedicated, full-page, directly editable profile screen.

### 2.2 New page (`src/components/MemberProfilePage.jsx`)

A new top-level page component is now the sole destination for viewing *and* editing a member's full record.

**Navigation (`App.jsx`):**
- `App.jsx` holds a `profileMemberId` state. When set, the `"membersList"` tab renders `<MemberProfilePage memberId={...} onBack={...} />` instead of `<MembersList />`.
- `MembersList` receives an `onViewProfile(id)` callback (replacing the Part 1.3 `detailsId` toggle); clicking a member's name/avatar or the "📋 Info" button calls it.
- Switching sidebar tabs clears `profileMemberId`, so navigating away and back to the Members Directory always lands on the list, not a stale profile.
- Still tab-based state, matching the rest of the app's existing router-less `activeTab` pattern (`App.jsx`/`Sidebar.jsx`) — no new routing library introduced.

**Layout — two-column, left photo / right details:**
- **Left column:** the member's photo (or initial-letter avatar fallback), name, phone, active/expired/frozen status pill, and the "⚠ no face detected" badge when applicable. In edit mode, this column also shows a **Retake Photo** button and face-descriptor computation status (`computing` / `no-face` / `ready`).
- **Right column:** all membership/ledger fields — Plan, Assigned Trainer, Age/Sex, Payment Mode, Joining Date/Time, Expiry Date, Days Remaining, Amount Paid, Amount Pending.
- A `← Back to Members Directory` link and an `🖊️ Edit Profile` button sit above the card.

**In-place editing (replaces the Part 1.3 inline table edit row):**
- Clicking **Edit Profile** flips the right column (and the photo/retake control on the left) into editable form fields for every attribute: name, phone, age, sex, plan, assigned trainer, join date, join time, payment mode, status (Active/Frozen), amount paid, amount pending. **Save Changes** / **Cancel** buttons replace the Edit button while editing.
- Validation on save mirrors the old inline-edit validation exactly: name required and letters/spaces/dots/hyphens only, phone required and exactly 10 digits.
- Save sends the same `update-member` IPC message shape the old `MembersList.handleSaveEdit` used (`id`, `name`, `phone`, `age`, `sex`, `plan`, `paymentMode`, `amountPaid`, `amountPending`, `status`, `assignedTrainerId`, `joinDate`, `joinTime`, `photo`/`photoChanged`, `faceDescriptor`) — no `main.js`/IPC schema changes were needed.
- Retaking the photo reuses the same `CameraCapture.jsx` modal and recomputes the face descriptor immediately via `faceRecognition.js` (`loadModels` → `warmup` → `computeDescriptorFromDataUrl`), matching the descriptor-freshness behavior the old inline edit row had — a stale descriptor from the previous photo is never left behind.
- The page owns its own `update-member-response` listener (guarded by a local `pendingUpdateRef`) so a double Save click can't send two in-flight updates; on success it shows a toast, exits edit mode, and calls `refreshAll()` so the store (and every other page reading it) picks up the change.

### 2.3 Members Directory simplification (`MembersList.jsx`)

With editing and detail-viewing both moved to `MemberProfilePage.jsx`:

- Removed the inline expand-in-table detail row entirely (`detailsId` state and its `<tr>` block from Part 1.3).
- Removed the inline edit row entirely (`editingId`, `editForm`, `startEdit`, `handleSaveEdit`, `computeEditPhotoDescriptor`, `handleEditPhotoCapture`, `editFaceDescriptorState`, `isEditCaptureOpen`), along with the now-unused `CameraCapture` import and its edit-flow modal instance.
- Removed **"🖊️ Edit Details"** from the row's "⋮" dropdown menu. The menu now has: Send Reminder (if dues pending), Freeze/Unfreeze, and Delete.
- The name/avatar cell and the "📋 Info" button both now call the new `onViewProfile(member.id)` prop instead of toggling local state — both are equivalent entry points into the full profile page.
- `triggerFreeze` keeps its own `pendingUpdateRef` in-flight guard (unchanged behavior, just re-commented since it no longer shares the guard with an in-component edit-save path).

### 2.4 Why a full rewrite instead of extending the inline panel

Extending the Part 1.3 inline `<tr>` panel to support full editing (all fields, photo retake, trainer/plan selects) would have made an already-cramped table row even more visually inconsistent and would have kept view/edit as two different ad-hoc table states. A dedicated page gives the photo and details proper layout room (two real columns instead of a squeezed flex row) and makes "view" and "edit" two modes of the *same* screen rather than two different UI mechanisms.

### 2.5 Verification
- `npm run lint` (`oxlint`) — 0 warnings, 0 errors across all touched/new files.
- `npm run build` (`vite build`) — compiles clean, no bundler errors.
- Manual review confirmed no leftover references to the removed `MembersList.jsx` state/functions (`detailsId`, `editingId`, `editForm`, `startEdit`, `handleSaveEdit`, `computeEditPhotoDescriptor`, `handleEditPhotoCapture`, `editFaceDescriptorState`, `isEditCaptureOpen`).
- Not verified in this pass: a live click-through in the running Electron app (no GUI available in the environment this change was authored in) — verification was via lint + production build success only.

### 2.6 Follow-up / not done
- No database or IPC schema changes were required or made.
- The Renewal modal (`openRenewModal`/`handleRenew`) is unchanged — Renew remains its own dedicated button/modal on the Members Directory row, separate from the profile page.
