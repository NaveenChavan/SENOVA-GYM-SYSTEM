# Build progress

Working branch `integration/full-build`. All work is local.

| Milestone | Task | Commit or reference | Gates | Next |
| --- | --- | --- | --- | --- |
| M0 | Merge A0-T7 and initialize progress tracking | Merge `61e83da7b25973b2b8f7696f349d5698ac2a8d1e`. Checkpoint `5becfd7`. | Lint exit 0 with existing `refreshMembers` warning. Tests 179 passed, 0 failed. Build 5.28 s. IPC guard check 42 handlers, 13 guarded. | A1-T1, audited schema and lifecycle backfills. |
| M0 | Record owner resolutions D-31 and D-32 | `5fafa70` | Documentation checkpoint. Runtime gates from M0 above. | A1-T0, implement key custody and fallback upgrade. |
| A1 | T0, key custody and fallback upgrade | `911ba2f` | Lint exit 0 with existing warning. Tests 201 passed, 0 failed. Build 3.95 s. IPC guard check 42 handlers, 13 guarded. | A1-T1, audited schema and lifecycle backfills. |
| A1 | T1, audited schema and lifecycle backfills | `728144a` | Lint exit 0 with existing warning. Tests 204 passed, 0 failed. Build 3.47 s. IPC guard check 42 handlers, 13 guarded. | A1-T2, protect money writes and carry dues into renewals. |
| A1 | T2, audited corrections and renewal carry-over | `37123de` | Lint exit 0 with existing warning. Tests 209 passed, 0 failed. Build 5.47 s. IPC guard check 44 handlers, 15 guarded. | A1-T3, audit lifecycle changes and share member status. |
| A1 | T3, lifecycle audit and shared status | `077d364` | Lint clean. Tests 213 passed, 0 failed. Build 5.56 s. IPC guard check 46 handlers, 17 guarded. | A1-T4, restore lifecycle and license preservation. |
| A1 | T4, quiesce restore writers and preserve license | `f024082` | Lint clean. Tests 217 passed, 0 failed. Build 5.70 s. IPC guard check 46 handlers, 17 guarded. | A1-T5, milestone review, regression tests, and report. |
| A1 | T5, review and milestone gates | `m-A1` | Lint clean. Tests 220 passed, 0 failed. Build 5.82 s. IPC guard check 46 handlers, 17 guarded. [A1 report](reports/A1.md) | A2-T1, role storage and PIN session. |
| A2 | T1, role storage, PIN session and restore preservation | `06dd8ba` | Lint clean. Tests 223 passed, 0 failed. Build 5.98 s. IPC guard check 46 handlers, 17 guarded. | A2-T2, enforce roles and wire the lock screen. |
| A2 | T2, enforce role boundaries and wire lock screen | `550273e` | Lint clean. Tests 225 passed, 0 failed. Build 5.42 s. IPC guard check 52 handlers, 31 guarded. | A2-T3, milestone review and regressions. |
| A2 | T3, milestone review and regressions | `m-A2` | Lint clean. Tests 229 passed, 0 failed. Build 5.77 s. IPC guard check 52 handlers, 31 guarded. [A2 report](reports/A2.md) | A3-T1, normalize member lookup and remove misleading labels. |
| A3 | T1, normalized search and validation | `ca2acd3` | Lint clean. Tests 231 passed, 0 failed. Build 5.75 s. IPC guard check 52 handlers, 31 guarded. | A3-T2, collect photo and face-data consent. |
| A3 | T2, capture consent and privacy drafts | `d02c771` | Lint clean. Tests 233 passed, 0 failed. Build 5.80 s. IPC guard check 52 handlers, 31 guarded. | A3-T3, member data export. |
| A3 | T3, Owner-only JSON and PDF member export | `69da816` | Lint clean. Tests 235 passed, 0 failed. Build 5.88 s. IPC guard check 53 handlers, 32 guarded. | A3-T4, audited member erasure. |
| A3 | T4, transactional erasure | `b886d0a` | Lint clean. Tests 237 passed, 0 failed. Build 5.57 s. IPC guard check 54 handlers, 33 guarded. | A3-T5, validate and save the gym UPI address. |
| A3 | T5, UPI address setting | `f64517f` | Lint clean. Tests 238 passed, 0 failed. Build 5.50 s. IPC guard check 54 handlers, 33 guarded. | A3-T6, apply D-31 phone capture hardening. |
| A3 | T6, opt-in phone photo capture | `ef0d637` | Lint clean. Tests 243 passed, 0 failed. Build 5.77 s. IPC guard check 54 handlers, 33 guarded. Local phone HTTP route fixture passed. | A3-T7, review and tag the milestone. |
| A3 | T7, privacy review and milestone gates | `m-A3` | Lint clean. Tests 246 passed, 0 failed. Build 5.70 s. IPC guard check 54 handlers, 33 guarded. [A3 report](reports/A3.md) | A4-T1, preview and commit spreadsheet imports. |
| A4 | T1, spreadsheet mapping, preview, and transaction | `A4-T1: import validated spreadsheet members` | Lint clean. Tests 249 passed, 0 failed. Build 9.78 s. IPC guard check 57 handlers, 36 guarded. 1,000 XLSX rows previewed, snapshotted and committed in 1.734 s. | A4-T2, restore the pre-import snapshot for undo. |

| A4 | T2, guarded restore of the latest pre-import snapshot | `6510b22` | Lint clean. Tests 251 passed, 0 failed. Build 7.74 s. IPC guard check 57 handlers, 36 guarded. | A4-T3, gap-free payment receipts and UPI QR. |
| A4 | T3, sequential receipts, UPI QR, and PDF export | `1fdefb8` | Lint clean. Tests 258 passed, 0 failed. Build 16.44 s. IPC guard check 58 handlers, 37 guarded. Phone scanning and the desktop PDF dialog require manual checks. | D-33, enforce main-process recipient and payment checks before A4-T4. |

| A4 | D-33, validate message recipients and derive existing balances in main | `881df0a` | Lint clean. Tests 263 passed, 0 failed. Build 12.27 s. IPC guard check 58 handlers, 37 guarded. | CI branch triggers and authorized push before A4-T4. |

| A4 | Integration CI triggers | `af9c73b` | YAML checked. Lint clean. Tests 263 passed, 0 failed. Build 9.92 s. IPC guard check 58 handlers, 37 guarded. | Both authorized pushes exited 128 after origin verification. See [owner follow-up](OWNER-TODO.md#github-push). Next is A4-T4. |

| A4 | T4, dues dashboard and ledger closing | `95e978d` | Lint clean. Tests 265 passed, 0 failed. Build 10.57 s. IPC guard check 58 handlers, 37 guarded. | A4-T5, milestone review and gates. |

| A4 | T5, milestone review and regressions | `m-A4` | Lint clean. Tests 270 passed, 0 failed. Build 12.61 s. IPC guard check 58 handlers, 37 guarded. 1,000 XLSX rows in 2.123 s. [A4 report](reports/A4.md) | A5-T1, churn radar and templated outreach. |

| A5 | T1, churn radar and member outreach | `5d466c1` | Lint clean. Tests 274 passed, 0 failed. Build 11.08 s. IPC guard check 59 handlers, 37 guarded. | A5-T2, scheduled Owner daily summary. |

| A5 | T2, Owner summary with quiet hours and daily cap | `48793b7` | Lint clean. Tests 278 passed, 0 failed. Build 12.42 s. IPC guard check 59 handlers, 37 guarded. | A5-T3, enquiries and transactional member conversion. |

| A5 | T3, enquiries and transactional conversion | `c5e82e5` | Lint clean. Tests 280 passed, 0 failed. Build 9.91 s. IPC guard check 61 handlers, 38 guarded. | A5-T4, progress measurements and monthly card. |

| A5 | T4, progress measurements and monthly PDF | `ebf5d7e` | Lint clean. Tests 282 passed, 0 failed. Build 11.53 s. IPC guard check 64 handlers, 40 guarded. | A5-T5, retention milestone review. |

| A5 | T5, retention milestone review | `m-A5` | Lint clean. Tests 285 passed, 0 failed. Build 10.26 s. IPC guard check 64 handlers, 40 guarded. [A5 report](reports/A5.md) | A6-T1, liveness challenge and attendance gating. |

| A6 | T1, liveness before face attendance | `180cbd4` | Lint clean. Tests 291 passed, 0 failed. Build 10.21 s. IPC guard check 64 handlers, 40 guarded. | A6-T2, fullscreen self-service kiosk. |

| A6 | T2, isolated full-screen attendance kiosk | `1a569ef` | Lint clean. Tests 293 passed, 0 failed. Build 10.33 s. IPC guard check 68 handlers, 43 guarded. | A6-T3, peak-hours attendance report. |

| A6 | T3, peak-hours attendance report | `8e6bfae` | Lint clean. Tests 295 passed, 0 failed. Build 10.50 s. IPC guard check 68 handlers, 43 guarded. Hour fixtures also passed with the Asia/Kolkata timezone. | A6-T4, attendance milestone review. |

| A6 | T4, attendance milestone review | `m-A6` | Lint clean. Tests 298 passed, 0 failed. Build 10.67 s. IPC guard check 68 handlers, 43 guarded. [A6 report](reports/A6.md) | A7-T1, messaging provider interface. |

| A7 | T1, selectable message providers | `64b59ae` | Lint clean. Tests 300 passed, 0 failed. Build 11.83 s. IPC guard check 68 handlers, 43 guarded. | A7-T2, multilingual template registry. |

| A7 | T2, English, Hindi and Kannada message templates | `bb8d9af` | Lint clean. Tests 301 passed, 0 failed. Build 10.73 s. IPC guard check 68 handlers, 43 guarded. | A7-T3, template toggles, quiet hours and member opt-out. |

| A7 | T3, quiet hours, message switches, and opt-out | `ca8efba` | Lint clean. Tests 305 passed, 0 failed. Build 10.54 s. IPC guard check 68 handlers, 43 guarded. | A7-T4, messaging milestone review. |

| A7 | T4, messaging milestone review | `m-A7` | Lint clean. Tests 308 passed, 0 failed. Build 11.61 s. IPC guard check 68 handlers, 43 guarded. [A7 report](reports/A7.md) | A8-T0, verified local backup v2 and health card before cloud uploads. |

| A8 | T0, verified local backup v2 and backup health | `12f5dc2` | Lint clean. Tests 313 passed, 0 failed. Build 6.33 s. IPC guard check 69 handlers, 44 guarded. Temporary fixtures passed for fail cleanup, legacy restores, metadata, and the read-only drill. | A8-T1, machine-bound lease and offline licensing. |

| A8 | T1, machine identity and signed offline lease state | `0041490` | Lint clean. Tests 316 passed, 0 failed. Build 6.33 s. IPC guard check 69 handlers, 44 guarded. | A8-T2, cloud client, OAuth and protected session storage. |

| A8 | T2, cloud API client, PKCE and protected sessions | `cba393b` | Lint clean. Tests 322 passed, 0 failed. Build 6.93 s. IPC guard check 69 handlers, 44 guarded. Stub OAuth loopback and signed mock grants passed. | A8-T3, connect the license and Owner PIN recovery flows. |

| A8 | T3, desktop activation and daily lease refresh | `34e203a` | Lint clean. Tests 326 passed, 0 failed. Build 6.60 s. IPC guard check 71 handlers, 46 guarded. Tested mock activation, revocation, clock rollback, and restore preservation. | A8-T4, Owner PIN recovery. |

| A8 | T4, offline and Google Owner PIN recovery | `a77a4bd` | Lint clean. Tests 330 passed, 0 failed. Build 7.30 s. IPC guard check 74 handlers, 48 guarded. Tested expiry, wrong machine, replay, atomic rollback, fresh linked-account authentication, and preserving redemption on restore. | A8-T5, encrypted cloud backup and restore. Real Google and B2 code issuance remain pending. |

| A8 | T5, verified encrypted cloud backup and restore | `5f536b4` | Lint clean. Tests 333 passed, 0 failed. Build 11.53 s. IPC guard check 77 handlers, 51 guarded. Tested ciphertext-only upload, URL and token boundaries, tampered-byte rejection, and restore into a second encrypted fixture. | A8-T6, signed updater wiring. Local Worker cloud round trip remains scheduled for C1. |

| A8 | T6, signed Windows updater wiring | `f4e1f10` | Lint clean. Tests 337 passed, 0 failed. Build 11.16 s. IPC guard check 81 handlers, 54 guarded. Tested signature requirements, owner-initiated install state, and stable/beta feeds with fixtures. | A8-T7, opt-in crash telemetry. Windows Authenticode and signed installer drill remain manual. |

| A8 | T7, opt-in anonymous crash reports | `ccdf0b7` | Lint clean. Tests 339 passed, 0 failed. Build 11.91 s. IPC guard check 82 handlers, 55 guarded. Verified default off, sanitization, and withdrawal cancellation on fixtures. | A8-T8, milestone review. B4 receiver pending. |

| A8 | T8, cloud client milestone review | `m-A8` | Lint clean. Tests 342 passed, 0 failed. Build 14.50 s. IPC guard check 82 handlers, 55 guarded. [A8 report](reports/A8.md) | A9-T1, synthetic seed, migration 011, and Linux measurements. |

| A9 | T1, index migration, synthetic data and Linux timings | `dbe3ac0` | Lint clean. Tests 343 passed, 0 failed. Build 12.62 s. IPC guard check 82 handlers, 55 guarded. Seeded 2k members, 200k visits and 100k payments in a temporary encrypted DB. [Linux measurements](PERF.md) | A9-T2, limit rows shown for large lists and reports. |

| A9 | T2, member and attendance pagination | `34418e6` | Lint clean. Tests 345 passed, 0 failed. Build 12.11 s. IPC guard check 83 handlers, 56 guarded. Full-range attendance summary median 1,237.88 ms and detail page median 40.24 ms on Linux with 200k rows. | A9-T3, packaging, recovery sheet, and draft policies. |

| A9 | T3, Windows packaging and backup recovery onboarding | `7d48229` | Lint clean. Tests 346 passed, 0 failed. Build 13.32 s. IPC guard check 84 handlers, 57 guarded. Electron-builder schema, retained app data, and 256 px ICO validated statically. | A9-T4, app milestone review. Windows installer build and smoke test remain manual. |

| A9 | T4, desktop release milestone review | `m-A9` | Lint clean. Tests 349 passed, 0 failed. Build 13.00 s. IPC guard check 84 handlers, 57 guarded. [A9 report](reports/A9.md) | B0-T1, write the Worker contract first and scaffold local Cloudflare development. |

| B0 | T1, OpenAPI contract and local Worker scaffold | `m-B0` | App lint clean, 349 app tests pass, build 15.73 s, 84 IPC handlers checked. Cloud OpenAPI generation, binding and TypeScript checks passed. Vitest 3 passed. Local Wrangler health returned HTTP 200. [B0 report](reports/B0.md) | B1-T1, Google JWT verification and opaque sessions. |

| B1 | T1, signed Google identity and cached public keys | `aa8350e` | App lint clean, 349 tests pass, build 16.44 s, 84 IPC handlers checked. Checked generated contract and Worker types. Vitest 15 passed, including locally signed issuer, audience, expiry, consent, nonce, and key-rotation fixtures. | B1-T2, account and session storage, replay prevention, and auth routes. |

| B1 | T2, D1 account sessions and replay prevention | `16cc960` | Isolated app lint clean, 349 tests passed, build 6.22 s, 84 IPC handlers checked. Cloud contract and type checks passed, Vitest 18 passed. Wrangler applied migration 0001 to temporary local D1. Shared-workspace lint still reports unrelated UI errors. | B1-T3, run sign-in and logout against loopback Wrangler and review the B1 milestone. |
| B2 | T1, signed license activation and PC slots | Implemented activation, refresh, status and deactivation against D1. Trial history survives deactivation. Backup upload checks the same current entitlement as desktop leases. | Local Wrangler concurrently activated two PCs and rejected the third. The actual desktop verifier accepted both Ed25519 leases. Fake-clock coverage verifies trial expiry, paid access and revoked access. | Admin pilot license issuance and production key/OAuth setup remain open before live backup. |

| B2 | T2, admin pilot licenses | Admins can grant explicit cloud backup access, extend licenses and revoke a current license. D1 records changes atomically with the audit event. Hosted requests verify Cloudflare Access JWTs and an admin allow-list. | Local Wrangler verified account lookup, rejection without admin auth, pilot issuance, retry and revocation. Hosted JWT tests use synthetic signatures and check audience, expiry, issuer setup and allow-list. | Live Access application, Wrangler authentication, production OAuth/signing and R2 credential configuration remain open. |

| B3 | T1, account-scoped backup routes in local Worker | Implemented local proxy upload, verified completion, list, download and delete. A licensed account reserves quota before upload. | Loopback Wrangler, temporary D1/R2 and the real desktop backup client restored one synthetic member and a payment total of ₹125 into a second SQLCipher profile. The second test account could not list or download that backup. | Stage D approved. Live binding and deployment are pending production-signed transfers, expired-reservation cleanup and retention, and B2 license issuance. Windows restore remains unverified. |
| B3 | T2, signed production backup transfers | Worker issues account-scoped R2 PUT and GET links. PUT signs the reserved size, checksum metadata and create-only condition. Production completion hashes the object stream when R2 lacks a full-object SHA-256. | Synthetic production tests cover link lifetimes, signed headers, cross-account refusal and invalid bytes. Local Wrangler/D1/R2 restore passed again. | Live R2 transfer and large archive Worker limits still need testing. License issuance, expired reservation cleanup and retention remain deployment gates. |
| B3 | T3, expired uploads and backup retention | Daily Worker schedule reclaims expired upload reservations after R2 cleanup and keeps daily, weekly and monthly checkpoints, plus the latest backup for each gym. | Three retention tests and a local Wrangler scheduled event passed. The test event marked an expired synthetic reservation deleted in local D1. App 366 and cloud 22 tests passed. | Production activation and a live signed upload/restore remain pending. Cloudflare dashboard access exists. Wrangler reported no authenticated CLI session. |




| UI | T1, desktop design refresh and registration pipeline | `UI-T1: refresh the desktop workspace and fix registration` | Lint exits 0 with warnings in existing UI scaffolding. Tests 351 passed, 0 failed. Build and IPC gates passed. Chromium fixture exercised form validation and retention, reports-to-directory refresh, and duplicate-profile navigation. | Owner requested the UI pass first. Firebase Auth design comes next when requested. Firestore remains deferred. |

| UI | T2, front-desk design prototype | [Members, profile and attendance preview](design/senova-front-desk.html) | Chromium checked navigation, filtering, dues and attendance previews, keyboard focus, both themes and compact layouts. App lint exited 0 with existing warnings, 351 tests passed, build completed and 84 IPC handlers checked. | Review the three screens before applying the design to Electron. Firebase Auth and Firestore are later milestones. |

| UI | T3, white workspace design revision | [Revised front-desk preview](design/senova-front-desk.html) | Chromium checked all three screens at five widths from 320 to 1920 px, plus search, dues, attendance and keyboard focus. App lint exited 0 with existing warnings, 351 tests passed, build completed and 84 IPC handlers checked. | Review the white workspace before applying it to Electron. |

| UI | T4, lighter navigation and palette review | [Front-desk preview](design/senova-front-desk.html) | Chromium checked navigation, the current-page marker, keyboard focus, forced colors and four window widths. The chosen palette had at least 5.73:1 contrast across tested sidebar text pairs. App lint exited 0 with existing warnings, 351 tests passed, build completed and 84 IPC handlers checked. | Review the updated sidebar before the Electron rollout. |

| UI | T5, Design D rollout in Electron | Members and profile split view, white navigation, teal accents, member payment and visit history, and coordinated desktop screens. | App lint exited 0 with existing warnings, 352 tests passed, build completed and 85 IPC handlers checked. A live Linux Electron window with an isolated synthetic gym exercised filtering, member history, registration draft retention, check-in, dues collection and the receipt. | Windows, camera and live WhatsApp remain unverified. Use `--offline-preview` with a temporary XDG profile to skip automatic WhatsApp startup in a development review. |

| UI | T6, one-command Electron development launch | `npm run dev` and `npm start` launch Vite and Electron. `npm run dev:renderer` starts Vite for browser-only work. | Linux Electron rendered the app using an isolated demo profile. Closing Electron and Ctrl+C both stopped Vite. A busy port returned a clear error without launching Electron. Lint exited 0 with existing warnings, 352 tests passed, the build completed and 85 IPC handlers checked. | Windows development launch remains unverified. |

| UI | T7, Ubuntu Electron sandbox diagnosis | Added an actionable diagnostic to the dev launcher and documented an executable-specific AppArmor profile. | AppArmor parsed the example without loading it. A simulated sandbox abort printed the guidance and released Vite's port. Lint exited 0 with existing warnings, 352 tests passed, the build completed and 85 IPC handlers checked. | Loading the profile needs local administrator access. Confirm startup from a regular Ubuntu terminal after it is loaded. |

| UI | T8, production desktop polish | Branch `ui-polish`. Shared Inter theme and display formats, compact registration, daily closing, Home attention, member validity and coordinated navigation. | Linux Electron captured 42 screenshots at 1280×800 and 1024×768 using 224 synthetic members. All 486 measured text pairs reached 5.17:1 or better. 357 tests passed, lint exited 0 with existing warnings, the build completed and 85 IPC handlers checked. | Android or phone browser capture, physical-camera behavior, Windows rendering and real WhatsApp delivery were outside the visual test. D-31 phone-photo transport remains unencrypted HTTP. |

| UI | Task 2, membership workflows and gym branding | Shared mobile numbers and import reporting, registration and renewal pricing, compact member profile, consent-gated capture chooser, trainer memberships and sidebar branding. | Linux Electron ran on a synthetic database. The app wrote a safety copy before migration. Shared-number searches, all four plan prices, custom charge, partial payments, renewal reset, recorded dues, trainer check-in and SVG branding were exercised. Mobile-size Chromium completed LAN pairing and file upload into the open registration draft. Captured Profile, Register, Trainers and sidebar at 1280×800 and 1024×768. | Windows, real-phone native camera behavior, Android USB hardware and real WhatsApp delivery remain unverified. |

### UI Task 2 migration and verification notes

- **012 `shared_member_phones`** replaces the member-only unique phone index with an ordinary index. Existing member IDs and rows are preserved.
- **013 `trainer_memberships`** adds a type and the optional trainer link. Existing members retain the regular type. Staff memberships can check in after their start date and carry no revenue or dues.
- **014 `membership_cycle_charge`** records the actual charge separately from cash received and prior dues. Existing charges remain unspecified.
- To roll back to an older app version, first close SENOVA and archive the current database and sidecars. Restore the encrypted automatic `gym-pre-migration-*.db` from before migration 012 on the same installation, with the same database key. Run the older app with that copy. Reconcile changes made after the snapshot before using an older build for live work.
- Shared-number import and independent attendance by member ID were tested against temporary SQLite databases. The demo showed three family profiles on one mobile number, plus a cleared member on the same number in Payments. The Android bridge and cleanup were tested with a fake adb adapter and a loopback HTTP listener.
- Screenshot files are saved in the Codex visualization folder `senova-task-2` under `before` and `after`. Captures were taken from Electron with synthetic data.

| UI | T10, phone capture without a Settings toggle | Owner and Staff can open phone pairing directly after member consent. Older saved values are ignored. Capture remains on demand. | Linux Electron opened a Wi-Fi pairing page without Settings, refused capture without consent, closed the link on Cancel and showed Android setup when adb was unavailable. Pairing, lockout and listener lifecycle tests cover the safeguards. | Physical phone and USB hardware remain unverified. |

| UI | T11, offline webcam capture without developer options | Built-in and USB cameras, including phones in USB Webcam mode, share the webcam picker. Removed the Android debugging bridge. Added hotspot and USB tethering instructions to phone pairing. | Linux Electron enumerated a synthetic Chromium webcam, displayed the stream and saved a photo to the registration draft. Phone pairing opened and closed on the synthetic desktop session. | A physical Android USB webcam, same-phone hotspot behavior, USB tethering and Windows camera permissions need device testing. |

| UI | T12, Owner dashboard backup health | Home shows local verification and cloud availability, with a shortcut to Backup & Restore. Staff settings exclude backup metadata. Successful restore waits for restart. | Linux Electron with synthetic data verified a local backup and restore of one member and ₹1,200, Owner and Staff views, keyboard focus, and no closed-database refresh errors. Home section gaps measured 12 px at 1024 px wide and 15 px at 1280 px wide with no horizontal overflow. All 366 tests passed. | Firebase providers and R2 privacy settings inspected in the consoles. Desktop Firebase sign-in, live R2 transfer and Windows layout remain unverified. D-01 and D-18 keep member records on the desktop. |

The owner resolved both [build stops](BLOCKED.md) on 6 December 2026. D-32 was implemented in A1-T0 and D-31 in A3-T6.

### Stage D provisioning

- D-T1. The owner approved live deployment. Cloudflare D1 database `senova-gym-prod-db` was created with automatic placement and confirmed to have zero tables. D1 ID is `f74885a3-a59f-497d-9b97-ec3f71fffc3e`. The existing `senova-gym-backups` R2 bucket has its public development URL disabled and has no custom domain.
- The Worker bundle was checked with Wrangler dry-run. Production backup routes still return HTTP 503, the Worker has no license activation endpoint, and expired reservations still consume quota. Complete and test those paths before applying production migrations, binding resources and publishing the backup service. Verify live recovery with a synthetic archive before using customer data.
- D-T2. The owner authorized Wrangler using a dedicated credential directory. Verified the SENOVA account, exported the pre-migration D1 state, and applied migrations 0001 through 0004 remotely. D1 reports four migrations, zero accounts, and zero indexed backups.
- Uploaded production Worker `senova-gym-api`, version `8c7e04b1-c9c2-4311-a4b8-be2e7e77cdaa`, with D1 and the named private R2 binding. Wrangler could not independently check the R2 resource with this OAuth scope. The upload passed without a public route, preview URL, or Cron target. Next configure production OAuth, signing and R2 credentials, protect the admin path with Access, and verify a live synthetic backup and restore before customer use.
- D-T3. Configured the production Ed25519 Worker secret and embedded its matching public key in the desktop verifier. The owner copy stays outside the repository on the encrypted host volume with a private directory and file permissions. The release key check passed. A synthetic lease signed locally with this key passed desktop verification on the expected machine and was refused on another. A live Worker-issued lease remains pending production OAuth and ingress.

See the [production launch checklist](DEPLOYMENT-TODO.md) for remaining deployment work.

- D-T4. The owner created the bucket-scoped, six-month R2 account token. Both S3 key values were transferred directly to encrypted Worker secrets. Cloudflare shows the secret names and the non-secret R2 account ID. The management token value was unused. Live transfer remains pending the Google and Access configuration.

- D-T5. Created the SENOVA Gym Desktop OAuth client in Google project `gym-system-7faa8` and configured its public client ID in the desktop defaults and production Worker. Worker version `0862d6af-dd88-4758-9bbe-dce5fb81aeba` was deployed without public targets. Real Google consent and live Worker activation remain pending.
- D-T6. The real Google consent test reached the desktop callback. The Google token endpoint rejected the direct exchange with HTTP 400 because the Desktop client secret was missing. Moved the PKCE code exchange to the Worker, installed the OAuth credential as a Cloudflare secret, and deployed version `f29759e9-203b-4bab-9f12-673873c38ea5` without public targets. Synthetic exchange, ID token verification and desktop PKCE tests pass. Real exchange through the updated Worker remains pending a protected production hostname and a fresh test sign-in.

- D-T7. The owner declined Zero Trust and required free-only operation. Stopped onboarding before activation. The hosted admin endpoints remain closed with no Access configuration, and the production Worker remains without public targets. Live customer R2 upload is deferred while no zero-charge guarantee is available. Local verified backups and restore remain available.
- D-T8. Added gzip compression before cloud backup encryption and kept restore support for existing v2 backups. The compressible fixture shrank by more than half. A separate local Wrangler test stored a 12 KiB encrypted archive in simulated R2, blocked access from the other gym and restored one member and ₹125 in payments into a second SQLCipher profile. Desktop tests 366 passed, cloud tests 27 passed, build 12.48 s, and IPC guard check 87 handlers with 59 guarded. Lint exited 0 with existing UI warnings. Live R2, real-gym archive sizes and Windows recovery remain unverified. The free-only decision still governs live activation.
- D-T9. Verified live private R2. The account dashboard showed 0 B stored and no billable usage before the test. Uploaded and downloaded one 12 KiB encrypted synthetic backup in the Cloudflare dashboard. The downloaded SHA-256 matched, and restoration under a new key verified 1 member, 1 payment, and ₹125. Separately, the desktop client used a loopback Worker with local D1 and the production bucket as a remote R2 binding. Upload, download, restore, and cross-account refusal passed. The production Worker remains deployed without a public route. Hosted Google sign-in and production presigned transfers remain unverified. Customer uploads remain off under the free-only requirement. The owner deferred Windows testing to the partner. Desktop tests 366 passed, Worker tests 27 passed, build 13.86 s, and lint exited 0 with existing warnings.
- The temporary app-path object was removed after testing. The bucket retains one 12 KiB dashboard fixture named `senova-synthetic-r2-smoke.senovabackup`. No gym data was used.

### Development launcher

- DEV-T1. With 5173 occupied, the desktop launcher starts Vite on the next free loopback port and gives that port to the main and kiosk windows. Linux Electron loaded the test profile from 5174. The original listener stayed up and the launcher released its own port on exit. PostCSS now loads as CommonJS without the module-type warning. Lint exited 0 with existing UI warnings, all 366 tests passed, the build completed in 8.95 s, and the IPC guard checked 87 handlers. Windows and opening the kiosk on the alternate port remain unverified.

### Browser account page

- B5-T1. Added a standalone Cloudflare account page backed by the existing Firebase Auth project. Google and email/password, signup, verification, reset and sign-out are wired. Browser tests verified signup validation, password visibility, navigation to password reset and a neutral response to a synthetic failed sign-in. Checked widths of 390 and 1440 px with no horizontal overflow. Lint exited 0 with existing UI warnings, 369 tests passed, the app build took 13.42 s, and Wrangler dry run succeeded. Firebase rejected Google on the local preview origin. Production domain approval, Firebase-side password enforcement and quota checks, and successful provider sign-ins and email delivery remain pending. No production resources were changed.

### Release handoff

- RELEASE-T1. Added the [release checklist](RELEASE-TODO.md), [Hari's Windows test guide](HARI-WINDOWS-TEST.md), a manually dispatched Windows installer artifact workflow, and owner-side issuance of signed offline licences and 24-hour Owner PIN reset codes. Linux desktop tests 371 passed, Cloudflare contract/types and 27 Worker tests passed, build 11.40 s, lint exited 0 with existing UI warnings, and IPC guard check passed for 87 handlers. GitHub Actions execution and Windows installation, hardware, and restore still require verification.

### Live browser login

- D-T10. Deployed the standalone SENOVA account Worker at [the live pilot URL](https://senova-gym-account.naveenchavan29.workers.dev/) and authorized only that new hostname in Firebase. Confirmed the 15-character minimum in Require mode, email enumeration protection enabled, and an Identity Toolkit limit of 120 queries per minute per user. Left existing account password-upgrade behavior and other authorized domains unchanged. HTTPS, security headers, runtime configuration and the generic failed-login response were checked. Successful owner email verification, reset delivery and Google login remain pending manual authentication. App tests 371 passed and the build took 8.61 s. No customer data or membership permissions are exposed by the account page.
- D-T10 follow-up. Verified the owner's signed-in state after email verification. The verification and password-reset emails both arrived. Google sign-in succeeded in a separate tab, Firebase showed Email and Google linked to one account, and sign-out returned that tab to the login screen. The original signed-in tab stayed open. Password replacement through the emailed link remains unverified.
- D-T11. Deployed account Worker version `252db42f-8089-4e69-a5cf-e2c16a34dcde`. Confirmed public HTTP redirects to HTTPS for the page, account script and config, and checked HSTS, CSP, anti-framing and config caching headers. Five rejected passwords in one minute pause email sign-in for one minute in that browser tab. A browser test blocked the sixth submission while Google and reset remained available. Firebase's quota and abuse controls govern direct API requests. A live synthetic sign-in showed a generic rejection. A limited live check returned 32 of 32 successful asset responses at eight concurrent requests, with p95 latency of 624 ms from the test host. This sample leaves sustained load and provider throttling unverified. Lint exited 0 with existing warnings, 375 desktop tests and 27 Worker tests passed, and the desktop build took 13.55 seconds.

### Offline pilot verification

- RELEASE-T2. The receipt and restore tests now close secondary SQLite connections before their temp directories are removed, addressing the two Windows `EPERM` failures on `e9c0bcf`. Linux ran 375 tests with no failures, the build took 9.96 seconds, lint exited 0 with existing warnings, and the IPC guard check passed.
- A Linux Electron smoke run exercised the actual main-process handlers with disposable profiles, synthetic records and test file-dialog paths. Owner PIN and gym setup, registration with and without a photo, invalid-plan and missing-consent rejection, duplicate attendance prevention, renewal, partial payment, correction, PDF export and encrypted backup recovery passed. The backup contained 2 members and 4 payments totalling ₹350. After restore and restart in a second profile, its Owner PIN worked and Reports showed 1 attendance, ₹350 revenue and ₹530 due. Receipt 3 exported again. During the restore-to-restart interval, a renderer refresh attempted to query the closed connection. Restored data opened and matched after restart. Individual renderer interactions and the Windows installer still need device testing.
- RELEASE-T3. A successful restore now locks the old session and immediately relaunches after cleanup. Main returns a handled response to queued refreshes and refuses writes while the database is closed. A Linux Electron smoke run reproduced the former closed-connection error, rejected a wrong passphrase without a restart, then used Electron's native relaunch for a successful restore. The reopened profile's Owner PIN, 2 members, 1 attendance, ₹350 revenue, ₹530 dues and receipt 3 were verified. Logs showed no closed-connection error in the successful run. All 375 tests passed, lint exited 0 with existing warnings, the build took 8.55 seconds and the IPC guard check passed.

### Automatic private R2 pilot

- D-T12. With the owner's approval, deployed the backup API on the production Workers hostname and confirmed anonymous backup access returns 401 and the admin route returns 403. Added a 4 GB shared reservation limit and 128 monthly ticket limit to the existing 2 GB per-account reservation limit. An Electron pilot profile with real OS-protected test credentials activated using a synthetic session, then automatically uploaded a 12 KiB encrypted archive after Owner opt-in. A second synthetic account could neither list nor download it. A fresh profile rejected a wrong passphrase, restored the verified copy and reopened with the destination PIN, one member, one payment totalling ₹125 and one attendance record. Scheduled retention is configured on Worker version `728b3a36-0ebc-4fc3-8c8a-ce73728ba7d4`. Desktop tests 375 passed, cloud checks 28 passed, lint exited 0 with existing warnings, and the build took 17.33 seconds. Real gym activation, production Google desktop sign-in and the first scheduled retention run still need verification.

### LiftRoster desktop branding

- UI-T13. Renamed the visible desktop product to LiftRoster by SENOVA Digital Labs. Onboarding accepts an optional gym logo and previews the gym identity as the Owner types. The gym's saved name and logo lead the workspace; LiftRoster appears separately in the sidebar footer and on first launch. The full publisher cover appears in About. The startup animation follows reduced-motion preferences. The Windows app ID, executable name and pinned `senova-gym` data directory remain stable. A built-renderer test covered logo upload, 256 px PNG output, preview, setup save, a long name, a 720 px window and About. A Linux Electron smoke run verified the window title, pinned path and saving the gym name and logo through main-process IPC. Windows installer upgrades and shortcuts still require Hari's device test.

### Direct UPI subscriptions

- B-T6. Implemented the local Worker and D1 foundation for ₹500 monthly and ₹5,000 annual LiftRoster orders. Customer references remain pending until an authorized reviewer enters matching bank credit details, including the order note. Approval, the audit entry and the licence change commit together. A local Wrangler run applied the migration to temporary D1 and exercised order creation, pending review, rejected authorization and mismatched note, approval and retry. All 375 desktop tests and 34 cloud tests passed. Desktop build completed in 6.91 seconds, lint reported three existing UI warnings, and the IPC guard checked 87 handlers. Customer checkout and operator review screens, production payee setup, production operator access and real bank-side order-note visibility are still pending. No production payment was initiated.

### PayU sandbox checkout

- B-T7. Added fixed-price PayU Hosted Checkout orders for isolated local D1. The Worker verifies the notification hash and independently checks the provider transaction, captured status and amount. A payment, the audit event and the licence change commit together using the same renewal rules as direct UPI. Mock PayU tests cover forged notifications, pending and mismatched payments, duplicate deliveries, provider ID reuse, account isolation and production rejection. Failed attempts stay visible and a new attempt receives a fresh PayU transaction ID. The local Worker and disposable D1 created an annual order and rejected a forged callback. All 375 desktop tests and 39 cloud tests passed. The desktop build took 13.79 seconds, lint reported three existing UI warnings, and the IPC guard checked 87 handlers. The customer-facing checkout, real PayU sandbox payment, public product website and production activation remain pending. No merchant credentials were used or saved.
