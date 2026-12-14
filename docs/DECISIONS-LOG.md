# Build decisions

## 6 December 2026 · D-32 database key custody

The owner chose to require OS-backed storage for new packaged databases and to preserve access to compatible existing fallback databases with a visible warning. Continuing unrestricted fallback would leave new installs with a reproducible key. Blocking all fallback would lock some existing users out. The app upgrades compatible fallback databases when protected storage becomes available and uses a snapshot to recover if verification fails.

On Linux, Electron's `basic_text` backend counts as unavailable for new protected keys. Existing databases that need its legacy stored key can still open under the fallback warning while that backend can read the key.

Rekey a snapshot copy and stage its protected key before replacing the live file. This leaves the existing database readable until the replacement is ready. If the app stops between the file swap and key promotion, the next start verifies and promotes the staged key.

## 6 December 2026 · A1 lifecycle migration order

Create the audit table at version 002, backfill lifecycle fields at version 003, and install the append-only triggers at version 004. This follows the master task's required order and keeps the freeze audit in the backfill transaction. Protect replacement inserts as well as updates and deletes because SQLite can otherwise replace a row without calling its delete trigger.

## 6 December 2026 · A1 deletion audit

Record the member ID, lifecycle, settings, and financial before-state. Omit directly identifying fields, notes, photos, and descriptors from the append-only audit so it does not retain redundant personal information after member erasure.

## 6 December 2026 · A1 restore staging

Migrate and verify a disposable restore candidate before swapping it into the live path. Keep the original backup unchanged and preserve the local license, trial start, and clock guard. Write the restore audit into the candidate so a failed swap leaves the live audit unchanged.

## 6 December 2026 · A2 PIN policy

Require six to eight digits per PIN, with distinct Owner and Staff PINs. Keep the failed-attempt counter across restarts and restores. The lockout doubles after the fifth failed attempt up to 24 hours and resets on successful authentication. Restore keeps this installation's PIN hashes and salts rather than importing credentials from the backup.

## 6 December 2026 · D-31 phone photo capture

The owner retained plain HTTP capture as an opt-in feature for private staff networks or phone hotspots. The desktop displays a separate random four-digit code, and the server binds the session to the first phone IP and closes it on the fifth wrong code. The QR contains only the capture page URL. The page serves the existing single-use upload token. TLS or application-layer encryption is deferred pending a phone-compatible approach with an approved JavaScript cryptography library.

## 7 December 2026 · A4 spreadsheet import

Use ExcelJS 4.4.0 for CSV and XLSX. Read the first sheet and use its first row as headers. Require mapped names, mobile numbers, plans and joining dates. Allow only plain mapped values, validate calendar dates and mobile numbers, and import only explicitly previewed eligible rows. Keep the preview in the main process. Recheck plans before writing and report shared numbers at preview and commit and leave automatic reminders off for the imported members.

## 7 December 2026 · A4 import undo window

Offer undo from the import result in the current desktop session. Compare the database with its state at import completion before staging the snapshot and again before replacing the database. If a later write is detected, refuse undo so restoring the snapshot cannot discard later work. Keep the original encrypted pre-import snapshot and the pre-restore database copy.

## 7 December 2026 · A4 receipt numbering

Start the sequence with payments confirmed after upgrading to schema 006. Post each receipt in the same transaction as its payment. Corrections and imported opening balances keep their ledger entries without generating new receipts. The sequence belongs to the local database and follows it through backup and restore.

## 7 December 2026 · D-33 recipient and financial authority

Manual bill and reminder IPC accepts the member ID and approved purpose. Main reads the recipient, billing data, and gym settings. The queue retains the normalized destination as a snapshot and verifies the saved member immediately before sending, after provider lookup, and on retry. Older messages retain their history but require a fresh bill or reminder before delivery because their source cannot be established. Use the existing reminders preference as the member's message opt-out. Record blocks in the local audit without the recipient number or message body.

Reviewed every entry in `backend/writeChannels.js`. Bill and retry are the message actions. Relink and session actions only control availability. The automatic reminder producer reads members inside main-process code and uses the same delivery boundary. Registration, renewal, collection, adjustments, and import are the financial mutations. They validate newly entered amounts, select current balances in the ledger transaction, and write the ledger in main. Profile edits discard balance fields. Erasure anonymizes ledger names, and restore uses a validated backup through the separate Owner recovery flow. Receipt export reads an existing ledger payment by receipt ID. The remaining channels do not submit a message recipient or change monetary balances.

## 7 December 2026 · A4 aging and daily closing

Use membership expiry as the displayed basis for aging because there is no separate due date. Active memberships with an outstanding balance appear in the 0–7 day band at zero. Missing or invalid dates appear in the Unknown band. The daily collection excludes corrections. Closing shows cash, UPI, other methods, and signed corrections alongside the net from the payment ledger.

## 7 December 2026 · A5 churn rules

Compare the latest seven calendar days against the weekly average of the preceding four weeks. Count visit dates once and ignore future attendance. For a member who has never checked in, count the absence from their original joining date when available. Exclude frozen and expired memberships. Use a neutral check-in message built from the saved member name and gym, with D-33 recipient checks.

## 7 December 2026 · A5 Owner summary scheduling

Daily summaries default off. The Owner saves the destination and local send time on this installation. Restore preserves the current installation's setting so an older backup cannot re-enable summaries or redirect them. The message contains only aggregate counts and amounts. Once queued, it waits through quiet hours and uses the shared daily cap. The main process rechecks the current Owner setting before send or retry.

## 7 December 2026 · A5 enquiry conversion

Keep new, contacted, closed, and converted states. Registration copies the enquiry’s saved name and phone under the same write transaction as the member, any payment and receipt, and the conversion link. To correct contact details, edit the enquiry before conversion. Include linked enquiries in member data exports and erase them with that member.

## 7 December 2026 · A5 member progress

Keep optional measurements on the local member profile. Record at least one numeric reading with its local date. Include progress records in member export and erasure. Save monthly PDFs only through the Owner export permission. The chart shows weight readings by measurement date, and the card includes the month's other measurements and notes.

## 7 December 2026 · A6 face attendance challenge

Require a two-blink or directional head-turn challenge after the initial face match, then match the same ID again. Abort when the camera loses the face, shows multiple people, or leaves the scan. Use the current saved face availability and membership status when recording attendance. Keep existing descriptors and the front-desk check-in option.

## 7 December 2026 · A6 public attendance kiosk

Run the kiosk in a separate full-screen window with a limited preload. Lock the staff dashboard as the kiosk opens. Main verifies the sender on every kiosk operation. The kiosk receives cached face descriptors and gets only a first name and days remaining after a successful check-in. Prepare any missing descriptors in the regular staff attendance screen. Closing the public window shows the locked dashboard.

## 7 December 2026 · A6 peak attendance hours

Report check-ins by their local gym clock hour. Convert stored ISO instants to local time and retain the meaning of older local clock strings. Keep ties and report unreadable times separately so hourly totals can be reconciled with the selected date range.

## 7 December 2026 · A7 messaging provider boundary

Default to WhatsApp Web. The Cloud API option reports that configuration is pending and performs no sends. Keep queued work when the provider is switched. The Web adapter resolves the destination and calls back into main to recheck the row, recipient, and active provider immediately before delivery.

## 7 December 2026 · A7 message language

Use the Owner’s current language choice for new messages. Default to English and preserve the text of already queued messages. Hindi and Kannada are drafts. The app builds all variants from the same saved member or aggregate data.

## 7 December 2026 · A7 delivery policy

The Owner controls quiet-hour boundaries and message types. Quiet hours hold queued automatic reminders and summaries for a later send. A disabled type cannot be sent or retried until it is enabled. Expiry reminders beyond the 30-day window fail instead of sending. Registration records the member’s WhatsApp preference before billing. The queue rechecks opt-outs, template switches, the cap, and the license immediately before delivery.

## 8 December 2026 · A8 backup format v2

Record source counts and the signed ledger sum. Reopen the passphrase-encrypted copy in the destination folder and check its integrity and metadata before publication. Delete the staged file on verification failure and keep any existing backup. Preserve legacy backup recovery with an integrity check. Show backup health from verified local attempts and audit failures. Preserve this installation’s backup health on restore and require an OS-backed credential store for unattended passphrases.

## 8 December 2026 · A8 machine-bound lease dates

Verify Ed25519 envelopes against the current machine hash. The Windows identity input is MachineGuid. Linux development uses hostname and username, and the raw identity stays on the device. A trial ends at its own 30-day expiry even if its lease lasts longer. The 40-day offline integration case uses a paid lease after exercising activation so it can reach the 10-day grace window.

## 8 December 2026 · A8 cloud transport and sign-in

Keep the feature off unless explicitly enabled. Restrict local mode to a loopback origin and live mode to an HTTPS origin. Disable redirects and use bounded retries with one idempotency key per POST. The development mock uses an ephemeral signing key, isolated state, and no network. Google Desktop sign-in uses a local callback and PKCE. Keep Google access and refresh tokens out of storage, and seal the Worker token with the OS credential store. [Google OAuth 2.0 for Desktop Apps](https://developers.google.com/identity/protocols/oauth2/native-app)

## 8 December 2026 · A8 desktop license activation

Keep cloud activation off by default and disable mock transport in packaged builds. The offline input accepts new signed keys bound to this PC. Previously saved legacy keys remain readable when the cloud feature is off and no machine-bound grant exists. A known revocation survives restarts and takes priority over an offline key. Use the OS credential store for the Worker session. Preserve this profile’s account and entitlements when restoring data, and keep the license clock alongside the live database so an older backup cannot rewind it. The process-local mock requires signing in again after restart.

## 8 December 2026 · A8 Owner PIN recovery

Require either a currently valid, machine-bound Ed25519 reset code or fresh Google authentication for the previously linked account. Record offline code redemption with the PIN update and preserve redemption history on restore. The Google flow requests the signed authentication time, uses the Worker-verified claim, and discards the temporary session. B1 must provide the verified `account.authTime` claim, and B2 must issue offline codes. A pilot requires the offline reset drill and a configured public key. [Google OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference)

## 8 December 2026 · A8 cloud backup client

Use a freshly verified, passphrase-encrypted v2 archive for cloud upload. Send size and SHA-256 with the request and record cloud success only after the service confirms verification. Automatic cloud backup requires explicit Owner opt-in and reuses the protected automatic local passphrase. Keep local and cloud backup status separate. Verify downloaded size and SHA-256 before opening the archive and use the same staged database swap as local recovery. Use the configured loopback origin for development proxies and send no Worker bearer token to production object storage. B3 will implement the matching Worker routes.

## 8 December 2026 · A8 Windows updater trust

Use the generic update provider for stable and beta folders. Normal app quit never installs an update. Require an explicit Owner restart from Settings and a verified Windows signature, pinned SHA-256 certificate fingerprint, and matching installer product version. Reverify before installation. Production automatic updates require a configured, packaged Windows build. Unsigned beta remains a manual installation option. [electron-builder v26 Windows configuration](https://www.electron.build/v26/docs/win/)

## 8 December 2026 · A8 crash reporting

Default to off and require Owner opt-in. Generate a random installation ID only after consent, preserve the active preference on restore, and replace the ID on a later opt-in after withdrawal. Keep fixed error descriptions and packaged code locations in diagnostic payloads and local crash logs. Drop raw messages, path names, function names, and arbitrary stack content. Limit reports to three per hour, with no retry queue. The B4 receiver will enforce the same wire format.

## 8 December 2026 · A9 list and report pagination

Keep the shared photo-free member directory for search and member lookup. Render member and attendance tables in pages of 50. Read attendance report details in pages from main. Summaries cover the selected dates and are computed when applying a new range. Full CSV, PDF and print data are fetched only at the Owner’s request.

## 8 December 2026 · A9 packaging and onboarding recovery

Keep the Windows app ID and per-user NSIS installation unchanged. Uninstall retains the application data. Use a multi-size icon derived from the existing logo and keep legal screens labeled as drafts. Offer backup Settings before workspace setup and save the recovery sheet without ever reading the stored passphrase. Save onboarding details only after the main process confirms the operation succeeded.

## 8 December 2026 · B0 local Worker contract

Define the typed API before implementing routes. The health response contains only service readiness. Prepare D1, backup R2, and release R2 bindings for local simulation. Keep fixture credentials and persistence untracked. The contract specifies the Worker-verified Google authentication-time claim for PIN recovery and the private backup transfer metadata for content verification.

## 8 December 2026 · B1 Google identity verification

Accept Google RS256 ID tokens only after checking the signature, configured desktop audience, issuer, verified email, expiry, and exact app nonce. Use Google's published keys in a hosted configuration and accept only loopback fixture keys in local mode. Cache keys per Worker, coalesce refreshes, and throttle unknown-key refreshes. Provide a numeric authentication time only when it came from the verified token. B1-T2 adds persistent one-time nonce handling. [Google OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference)

## 8 December 2026 · B1 D1 sessions and replay protection

Use one job-scoped nonce hash to consume each signed Google login, create the account if needed, and persist a 90-day session in an atomic D1 batch. Store only the SHA-256 hash of the 32-byte bearer token. Rate-limit before verification using a hashed source scope and limit authenticated requests by account. Local tests share the loopback rate limit regardless of request headers. Reject expired, revoked, and disabled-account sessions. Refresh-time rotation is wired with licensing in B2.

## 12 December 2026 · Desktop UI refresh and member registration

Use distinct SENOVA branding with a consistent type scale, restrained color, grouped navigation, and vector icons. Put explicit registration feedback beside Save and make the photo step optional. Require deliberate plan and payment entry. Keep the in-progress form throughout the unlocked session and keep members and trainers subscriptions in the central store. A duplicate member response points to the existing row. The owner's order is UI first, Firebase Auth next, and the database decision last. Live authentication and data storage are unchanged in this task. [Apple design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)


## 12 December 2026 · Shared contact numbers and trainer memberships

Member phones may be shared, including with a trainer. Choose a profile by member ID and keep WhatsApp permission per member. A message to a shared phone can be read by anyone with access to that phone. Imports create a separate record for each eligible row and list shared mobile numbers. Trainer records still enforce trainer-to-trainer mobile uniqueness. Trainer memberships are complimentary, Owner-created and linked to the trainer by ID. A trainer's member profile keeps its own contact and consent details. Removing a trainer keeps the linked membership and attendance history.

## 12 December 2026 · Cycle charges, phone capture and branding

Store actual membership charges separately from plan settings. Carry forward recorded dues during renewal and use that balance in Collect. Select a personal training add-on explicitly for registration or renewal. Keep phone capture opt-in and expire sessions after five minutes. The LAN route is unencrypted HTTP and opens the native phone picker on insecure origins. Android USB is available only through an authorized adb connection and a loopback-only listener. Branding files are resized and saved as PNG even when the original is JPEG or SVG.


## 12 December 2026 · D-31 phone capture without a Settings toggle

The owner removed the installation-wide enable step. After member consent, an unlocked Owner or Staff user starts a time-limited session by choosing Wi-Fi or Android USB in the capture dialog. Old saved values have no effect. Keep the pairing, private-network warning and upload safeguards.


## 12 December 2026 · D-31 capture with standard camera permissions

Staff use built-in cameras, USB webcams, or phones in USB Webcam mode through the operating system’s camera interface. Remove the Android debugging bridge. QR pairing also works over a USB tether when the phone can reach the computer over that connection. The phone serving the hotspot can scan the desktop QR if its hotspot allows access to the computer. These routes need no SENOVA internet connection. The LAN/private-network safeguards and member consent still apply.

## 13 December 2026 · D-T8 cloud backup compression

Compress verified snapshots in memory with gzip before writing the passphrase-encrypted cloud container. Keep the existing v2 archive when the snapshot exceeds 32 MiB or the container does not save space. The desktop reads both formats. Enable compressed backups during the cloud pilot only after recovery is tested with the updated desktop. Compression reduces storage usage and the free-only launch requirement still applies.

## 13 December 2026 · B5-T1 browser accounts

Use the owner's Firebase project for Google and email/password on a separate Cloudflare-hosted account page. Keep browser sessions in memory and require a verified email to enter the signed-in view. A new account has no gym role or service entitlement. Apply Firebase-side password enforcement and abuse controls before deployment. Desktop activation, offline Owner and Staff PINs, and recovery still use their existing flows.

## 15 December 2026 · Automatic R2 backup pilot

The owner approved automatic uploads to the existing private R2 bucket after being told that usage can incur charges. The Worker limits storage reservations to 2 GB per account and 4 GB across SENOVA backups, and caps new upload tickets at 128 per UTC calendar month. Storage limits include pending uploads and the monthly count includes deleted tickets. No new paid plan was selected. Desktop auto-upload remains an Owner setting and requires an entitled cloud account and a protected local backup passphrase.
