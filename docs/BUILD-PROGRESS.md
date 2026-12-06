# Build progress

Working branch `integration/full-build`. All work is local.

| Milestone | Task | Commit or reference | Gates | Next |
| --- | --- | --- | --- | --- |
| M0 | Merge A0-T7 and initialize progress tracking | Merge `61e83da7b25973b2b8f7696f349d5698ac2a8d1e`. Checkpoint `5becfd7`. | Lint exit 0 with existing `refreshMembers` warning. Tests 179 passed, 0 failed. Build 5.28 s. IPC guard check 42 handlers, 13 guarded. | A1-T1, audited schema and lifecycle backfills. |
| M0 | Record owner resolutions D-31 and D-32 | `5fafa70` | Documentation checkpoint. Runtime gates from M0 above. | A1-T0, implement key custody and fallback upgrade. |
| A1 | T0, key custody and fallback upgrade | `911ba2f` | Lint exit 0 with existing warning. Tests 201 passed, 0 failed. Build 3.95 s. IPC guard check 42 handlers, 13 guarded. | A1-T1, audited schema and lifecycle backfills. |
| A1 | T1, audited schema and lifecycle backfills | `A1-T1: add audited lifecycle migrations` | Lint exit 0 with existing warning. Tests 204 passed, 0 failed. Build 3.47 s. IPC guard check 42 handlers, 13 guarded. | A1-T2, protect money writes and carry dues into renewals. |

The owner resolved both [build stops](BLOCKED.md) on 6 December 2026. Implement D-32 in A1-T0 before the ledger migrations. Implement D-31 in A3-T6 after Owner and Staff role enforcement.
