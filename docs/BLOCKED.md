# Build stops

## RESOLVED · WhatsApp bills can use an unverified recipient (D-33)

On 7 December 2026, while preparing A4-T4, source review found that the [manual billing IPC handler](../main.js) takes both the recipient and the billing details from the renderer. It does not check that the phone belongs to the supplied member ID before queuing a message. The [registration form](../src/components/MembersPage.jsx) builds its automatic bill from the current, still-editable form when the save reply arrives. Those fields can differ from the member record that was saved. A wrong recipient could receive a member's name, plan, expiry date, and paid or pending amounts.

This recipient mismatch is distinct from the accepted WhatsApp account-ban risk. Source review established the missing check. No message was queued or sent to verify the finding, and any prior exposure is unknown.

On 7 December 2026, the owner authorized D-33. Main now builds manual billing messages from saved member and gym settings. Dispatch and retry reject missing members, changes to the saved number, opt-outs, and messages created before recipient verification. A rejection records an audit reason without the number or bill text. Earlier unsent messages can be recreated from the current member record.

The A4-T3 receipt work was committed as `1fdefb8`. The next checkpoint is tracked in [Build progress](BUILD-PROGRESS.md).

## RESOLVED · Database key fallback (D-32)

On 6 December 2026, review of database startup found that the SQLCipher key falls back to a derivation from the hostname and a fixed salt when Electron `safeStorage` is unavailable. The fallback uses no OS-held credential or install-specific secret. Someone with a copy of a fallback-protected database and the hostname could read the member and payment records. The [key derivation](../crypto.js#L47) and [fallback call site](../crypto.js#L94) are in the current baseline. This is separate from D-31.

A temporary fixture confirmed that two independent simulated app profiles with the same synthetic hostname and `safeStorage` unavailable obtained the same key. The second profile could read a synthetic encrypted database created with the first profile's key. No key was printed. No real database or profile was opened, and real Windows `safeStorage` was not tested.

On 6 December 2026, the owner resolved the stop with D-32. New packaged databases require OS-backed key storage. Development builds and existing fallback databases can run with a persistent warning. Upgrade existing fallback databases when OS key storage becomes available, with a snapshot and rollback. Implement this as A1-T0 before A1-T1.

## RESOLVED · Phone photo transport (D-31)

On 6 December 2026, a source review found that mobile registration sends member photos over unencrypted HTTP. This triggers the master task's hard stop for security problems that expose member data.

`src/services/cameraServer.js` generates an `http://` capture URL at line 96. The phone page sends the photo and capture token in the same HTTP request at line 157. The server uses `http.createServer` and listens on all IPv4 interfaces at lines 313–324. A party able to observe the network traffic can read the photo. The session token limits access to the capture workflow but does not encrypt it.

This finding comes from static source review. No capture was started, no traffic was collected, and no real app-data folder was accessed. Prior exposure is unknown.

## Resume point

Before the stop, the worktree was clean on `phase/a0-t7-app-data-identity` at `56491f3`, one commit ahead of `fix/production-hardening` at `ca10991`. The baseline gates passed. The merge later completed at `61e83da` and the integration checkpoint at `5becfd7`.

On 6 December 2026, the owner accepted this specific transport risk and directed the run to resume. A3-T6 will harden the feature under D-31 while retaining plain HTTP. The M0 gates were rerun and the resume point moved to [Build progress](BUILD-PROGRESS.md).
