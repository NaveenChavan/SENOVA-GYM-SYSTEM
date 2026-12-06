# Build decisions

## 6 December 2026 · D-32 database key custody

The owner chose to require OS-backed storage for new packaged databases and to preserve access to compatible existing fallback databases with a visible warning. Continuing unrestricted fallback would leave new installs with a reproducible key. Blocking all fallback would lock some existing users out. The app upgrades compatible fallback databases when protected storage becomes available and uses a snapshot to recover if verification fails.

On Linux, Electron's `basic_text` backend counts as unavailable for new protected keys. Existing databases that need its legacy stored key can still open under the fallback warning while that backend can read the key.

Rekey a snapshot copy and stage its protected key before replacing the live file. This leaves the existing database readable until the replacement is ready. If the app stops between the file swap and key promotion, the next start verifies and promotes the staged key.
