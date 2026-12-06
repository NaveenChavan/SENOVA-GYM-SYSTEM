# Resolved M0 stop

On 6 December 2026, a source review found that mobile registration sends member photos over unencrypted HTTP. This triggers the master task's hard stop for security problems that expose member data.

`src/services/cameraServer.js` generates an `http://` capture URL at line 96. The phone page sends the photo and capture token in the same HTTP request at line 157. The server uses `http.createServer` and listens on all IPv4 interfaces at lines 313–324. A party able to observe the network traffic can read the photo. The session token limits access to the capture workflow but does not encrypt it.

This finding comes from static source review. No capture was started, no traffic was collected, and no real app-data folder was accessed. Prior exposure is unknown.

## Resume point

The M0 merge is pending. Before this report was added, the worktree was clean on `phase/a0-t7-app-data-identity` at `56491f3`, one commit ahead of `fix/production-hardening` at `ca10991`. The four baseline gates passed. Lint reported its existing unused-variable warning, tests reported `179` passed and `0` failed, the build reported `✓ built in 5.85s`, and the guard check reported `42 handlers (13 guarded, 29 unguarded)`.

On 6 December 2026, the owner accepted this specific transport risk and directed the run to resume. A3-T6 will harden the feature under D-31 while retaining plain HTTP. The M0 gates were rerun and the resume point moved to [Build progress](BUILD-PROGRESS.md).
