# SENOVA Gym Diet Plans specification

Phase 1 proposal for Owner review · 14 December 2026

This spec defines an offline desktop feature for creating, reviewing and exporting gym meal plans for eligible adults. It proposes a product contract, schema and policy. Approval of this document and an architecture entry authorizing the schema are required before Phase 2. The earlier proposal is the four-page *SENOVA Gym - Diet Plans Architecture*. The supplied methodology describes two example plans and their limitations. Individual targets, manual totals, foods and ReportLab from those examples are reference material.

## Implementation contract (December 17)

The shipped integration branch is based on `d9ac5e7`. The proposal below records the Phase 1 design; this section and the audit report describe the implemented contract. Manual drafts support 7, 14, 21 or 28 days; automatic generation always writes 28. The default review date is the day after the final day. Consent withdrawal and the member's ordinary deletion/erasure follow the Owner decision. D-07 permits Staff payment receipts. Member privacy exports remain Owner-only through `member.export`; client diet PDFs use `diet.export` with Owner default and an explicitly enabled writable Staff exception.

| IPC contract detail | Implementation |
| --- | --- |
| Request keys | `backend/diet/requests.js` enumerates per-operation keys. The main process maps invoke channels to these operations. The member workspace implies one plan; revision numbers are scoped by member ID. Consent grant uses `expectedConsentVersion` (0 when absent), `notice` and `confirm`. Writes to drafts carry `revision` and `version`. A finalize request additionally supplies a UUID v4 `requestId` and review confirmation. |
| Intake | `age` (years), `kg`, `cm`, confirmed equation `sex`, `goal`, `activity`, `diet`, `workouts` (ISO weekday, minutes and intensity), `screen` (all flag IDs mapped to yes/no/unknown), `allergies`, `exclude`, optional `proteinRate`, `weeklyCap` (paise), `region`, `mealTimes`. Draft save stamps the screening date in main. |
| Draft and amounts | Start uses `start`, `weeks`, `intake`, optional `sourceRevision`. A schedule is an array of days, each an ordered array of catalog entries `{id,grams}`. Main calculates kcal, protein, carbohydrate, fat and fibre in that order. Persisted totals and labels freeze on finalize. |
| Additional channels | `diet-status` reports availability. Workspace returns flag keys and prefill. `diet-add-supplement` is Owner-only, with explicit label confirmation, ingredients, serving grams and five per-serving nutrients. Manual catalog selection includes these only on explicit request. |
| Production assets | In `backend/diet/release.json` pin approved policy/catalog bundle digests and enable the feature in a reviewed release. Each bundle is `{content,approval:{approver,date,hash}}`; hash canonical sorted-key compact JSON using SHA-256. Policy content may have status `approved` under the original review route or `owner-reviewed general guidance` with `reviewMode: "owner-general-guidance"` and matching Owner review kind on both bundles. Package as `backend/diet/approved-policy.json` and `approved-catalog.json`. The manifest starts disabled and is enabled only on explicit Owner authorization. Missing/mismatched assets fail closed. Use the offline `scripts/import-diet-catalog.js` for canonical CC0 source rows with rights and provenance review. |
| Synthetic development | Use an isolated Linux configuration directory: `XDG_CONFIG_HOME="$(mktemp -d)" SENOVA_DIET_SYNTHETIC=1 npm run dev`. Complete local onboarding, create a synthetic member, record diet consent and enter confirmed measurements. For the bundled vectors choose age 30, 175 cm, 70 kg, male equation, seated activity, maintain, no workouts, no exclusions and all screening answers no. These are software fixtures. From the draft choose the 28-day rotation, review, finalize as Owner, and export. For a repeatable temp-DB integration PDF use `node_modules/.bin/electron scripts/diet-pdf-smoke.js /tmp/new-diet-sample.pdf` with a new filename. |
| Unverified environments | See the audit PDF for test counts, platform gaps and differences from the proposed solver and catalog design. |

## 1. Repository audit

The required branch base is `fix/production-hardening` at `61e83da` (migration 001). The working checkout inspected for current application behavior was `phase/d-t10-account-launch` at `e9c0bcf` (migration 014). Paths in this audit refer to tracked files at the stated revision. The current implementation contracts below target the latter tree or a successor containing its prerequisites. Confirm the integration revision before implementation. Creating a diet migration at 002 on the old base would collide with `002_audit_log.js` on the newer lineage.

| Area and code inspected | Finding and design consequence |
| --- | --- |
| Routing · `src/App.jsx`, `src/components/Sidebar.jsx`, `src/components/MembersList.jsx`, `src/components/MemberProfilePage.jsx` | Current routing is React tab state, with profile selection passed through MembersList. The old base mounts the profile in App. Current `plans` means membership/pricing Settings and `members` means registration. Use `dietPlans` and a member-ID callback through MembersList. Keep the existing routes and return to the previous member context. Locking unmounts the workspace. Clear diet state and ignore late results on lock, member change and restore. |
| Guard and IPC · `main.js`, `preload.js`, `preload-kiosk.js`, `backend/guard.js`, `backend/writeChannels.js`, `scripts/check-ipc-guards.js` | Current preload separates send, receive and invoke. The guard checks role and license, and handles kiosk sender only on dedicated kiosk actions. A successful global role check alone does not prove the sender is the main window. Use the existing main-frame predicate for every diet request, omit diet channels from kiosk preload, use the first-statement guard pattern and classify every channel. The old base guard is license-only. |
| Role and licence lifecycle · `backend/roleSession.js`, `main.js`, `backend/cloud/licenseRuntime.js` | Current roles are Owner and Staff with one shared PIN per role, idle lock and main-process role state. Use the main-process `roleRevision` and DB object across awaits. Audit records can identify role only. Kiosk calls and locked sessions have no diet privileges. Active/trial/grace and expired/revoked permissions follow the runtime's effective `readOnly` boolean. No new licensing permission or custom subscription flag. |
| Schema, date and identity · `db.js`, `backend/migrations/index.js`, `backend/migrations/001_baseline.js`, `backend/migrations/003_member_lifecycle.js`, `backend/migrations/014_cycle_charge.js`, `backend/snapshot.js`, `shared/dates.js` | Current startup opens the encrypted DB, enables foreign keys, takes a `VACUUM INTO` snapshot before pending migrations on existing DBs, then runs transactional migrations with `user_version`. No diet tables. Member age and sex are profile fields with limited semantics. No dated height or date of birth to rely on. `isDateStr` checks shape, so add a calendar round-trip check before using `addDays`. All authorization keys use member IDs. Phones can be shared. |
| Progress · `backend/memberProgress.js`, `backend/migrations/009_measurements.js`, `src/components/MemberProgress.jsx`, `main.js` | Current `get-member-progress` is month-scoped and returns measurements including notes. Weight and waist may be absent and several entries can share a day. A new narrow lookup returns only the latest eligible weight, its day and measurement ID. Reuse the existing progress panel for follow-up history. Copy the confirmed measurement into the revision so later edits to a measurement source cannot change history. |
| Consent · `shared/photoConsent.js`, `src/components/PhotoConsent.jsx`, `src/components/MembersPage.jsx`, `src/components/MemberProfilePage.jsx`, `backend/members.js`, `main.js` | `consentAt/consentVersion` refer to photo and face data. Existing consent and onboarding cannot authorize nutrition processing. Add a distinct versioned notice and receipt. Require explicit answers to every screening question and an explicit no/unknown handling rule. Historical consent does not authorize new editing or client export after withdrawal. |
| Delete, erase and member export · `src/components/MembersList.jsx`, `src/components/MemberProfilePage.jsx`, `backend/members.js`, `backend/memberPrivacy.js`, `backend/memberExport.js`, `main.js` | Regular deletion removes the member and audits it. Privacy erase also anonymizes retained accounting/attendance information and removes or scrubs other member data. Measurements are manually removed on erase. Neither path handles diet rows. Current JSON/PDF member export has an explicit list of domains. Add a diet section and a stronger publication check to that existing path. Preserve the existing fields and anonymization behavior. |
| PDF and file writes · `main.js` (`renderPdf`, `save-progress-card`, `export-member-data`), `backend/documentExport.js`, `shared/html.js` | Current progress and privacy exports already use isolated Electron A4 rendering and a save dialog. The writer checks that the directory is outside app data and stages before rename. A member existence check alone cannot distinguish a swapped database with reused IDs. Bind the pending export to the starting main frame, role revision and DB object, and recheck consent and the exact plan revision immediately before the synchronous write. No new print library. |
| Backup/restore · `backend/backup.js`, `backend/restore.js`, `backend/snapshot.js`, `backend/cloud/backup.js`, `main.js` | Whole-DB backups include new tables automatically, but existing metadata counts members/payments rather than diet records. Restore stages a candidate, quiesces writers and swaps the DB. Validate the diet schema and foreign-key/state integrity for diet-version candidates without changing old backup manifests; migrate compatible older candidates empty. Previously saved backups can reintroduce erased data. See section 8. |
| Logging and tooling · `backend/logger.js`, `backend/cloud/telemetry.js`, `main.js` (`reportAppFailure`, `renderer-error`), `package.json`, `scripts/run-tests.js`, `tests/ipcGuards.test.js` | Logger masks phones, not arbitrary diet text. Crash reporting is opt-in and sanitizes stack/message fields, still no diet errors with raw context. Catch exceptions at boundaries and emit fixed codes only. npm test uses Electron's bundled Node for native SQLite ABI. Run the separate guard script as well as lint, test and build. No new runtime package, Worker API, on-device model or network operation is required. |
| Calculation and assets · `docs/ARCHITECTURE.md`, `package.json` | No diet catalog, approved policy, cycle generator, diet tab or permission workflow exists. The earlier proposal's exact title, Owner workflow and local-first behavior remain; membership plans, progress PDFs and existing food examples supply no verified nutrient inputs. Existing backup/export helpers may be adapted only at the points identified above. |

The old base also lacks the later role session, member progress, photo consent, privacy export/erase, and current restore protections. Their absence matches the older staged roadmap. Phase 1 does not port them or amend the master architecture.

## 2. UX and authorization

1. Open **Diet Plans** from Sidebar or **Create diet plan** for a selected member. Begin from member search and one active plan workspace per member, with revision history.
2. Read the diet notice and capture confirmation. Confirm dated weight and current age/height, choose goal and activity inputs, complete screening and select foods to exclude. Preferences can vary by day subject to the declared diet type.
3. Open the manual 28-day builder with estimated target ranges and per-slot catalog search. Copy a day or week explicitly; display every dated day and revalidate each copy against the destination schedule. Save incomplete drafts. Phase B adds a generated draft and reviewed swaps to the same editor.
4. Owner previews validation and finalizes. Owner can select a finalized or superseded revision for PDF and see appointment-free follow-up dates alongside existing Member Progress. Begin a new draft from the current plan for a follow-up. An incomplete, ineligible or unsafe revision cannot be finalized.
5. Renderer keeps working intake in memory only. Discard it on cancel, selection change, lock, app restart and database restore. No automatic communication, intake cache, clipboard action, customer-share URL or file export of a draft.

All authorized cells refer to the main application's top frame, a live DB and no restore/erase in progress. `W` is effective writable; `R` is effective read-only. Owner-only member privacy export/erase and ordinary delete keep their existing role semantics.

| Operation | Owner W | Staff W | Owner R | Staff R | Locked/setup, kiosk, child frame or other window |
| --- | --- | --- | --- | --- | --- |
| Read workspace/revision/editor options, find catalog entries, calculate unsaved intake, preview swaps | Allow | Allow | Allow for saved workspace/revision and catalog only | Same | Deny |
| Grant consent, start, save, close draft, generate, apply swap | Allow | Allow | Deny | Deny | Deny |
| Withdraw diet consent | Allow | Deny | Deny | Deny | Deny |
| Finalize draft | Allow | Deny | Deny | Deny | Deny |
| Export saved client PDF | Allow | Deny | Allow | Deny | Deny |
| Include diet data in member privacy export | Allow | Deny | Allow | Deny | Deny |
| Remove through existing ordinary delete or privacy erase | Allow | Deny | Deny | Deny | Deny |

First statement for registered write/export actions is `const denied = guardWrite("<action>");` as required by the checker. Before processing payloads, the domain boundary checks sender, unlocked role, effective license and DB operation state in that order and maps guard outcomes to the stable codes below. Read handlers use the same boundary without write classification; read-only calculation and swap preview also require a writable license. Scope every plan query by member; member retirement, restore or a changed profile must never make another member's plan selectable. Record review/finalize/withdraw events as approved minimal metadata; keep estimates and sensitive strings out of audit, logs and telemetry.

## 3. IPC contract

All new handlers use `ipcMain.handle`, one structured-clone object, and the normal invoke allow-list. Type notation below describes JSON-compatible data, with every field required unless marked `?`. Reject missing or unknown keys, unexpected types, non-finite values, sparse arrays, reserved object keys, oversized payloads, and out-of-policy enum IDs. Main owns calculated values, catalog selection, output paths, clocks, identity and saved state.

```ts
type ID = number;                   // integer 1..Number.MAX_SAFE_INTEGER
type Version = number;              // integer 1..Number.MAX_SAFE_INTEGER
type Key = string;                  // ASCII [a-z0-9][a-z0-9._-]{0,63}
type FinalizeKey = string;           // canonical lowercase UUID v4
type LocalDate = string;             // valid YYYY-MM-DD, years 1900..2199
type UtcTime = string;               // YYYY-MM-DDTHH:mm:ss.sssZ from main
type Text = string;                  // NFC, trimmed, no controls
type Ref = {memberId: ID, planId: ID};
type Rev = Ref & {revision: Version};
type EditRef = Rev & {expectedVersion: Version};
type Answer = "no" | "yes" | "unknown";
type Goal = "maintain" | "fat_loss" | "gain" | "recomposition";
type Diet = "vegetarian" | "eggetarian" | "non_vegetarian";
type Intake = {
  ageYears: number, equationSex: "female" | "male" | "unspecified",
  heightMm: number, weightG: number, measurementId: ID | null,
  goal: Goal, dailyActivity: "seated" | "mixed" | "active",
  workouts: {weekday: number, startMinute: number, durationMinutes: number,
             intensity: "light" | "moderate" | "vigorous"}[],
  diet: Diet, allergenIds: Key[], exclusionIds: Key[],
  screening: {flag: Key, answer: Answer}[],
  dietaryHistoryConfirmed: boolean, regionId: Key | null,
  weeklyBudgetPaise: number | null, budgetMode: "preference" | "cap",
  slots: {slotId: Key, minute: number}[],
  proteinTenthsGPerKg: number | null
};
type Entry = {kind: "food" | "recipe", catalogId: Key, portionG: number};
type Slot = {slotId: Key, entries: Entry[]};
type Day = {dayIndex: number, slots: Slot[]};
type Schedule = Day[];
type Edit = {startOn: LocalDate, reviewOn: LocalDate, intake: Intake,
             schedule: Schedule};
type Estimates = {estimated: true, energyMilliKcal: number,
  proteinMg: number, carbohydrateMg: number, fatMg: number, fibreMg: number};
type Targets = {estimated: true, maintenanceMilliKcal: number,
  energyMinMilliKcal: number, energyMaxMilliKcal: number, proteinMinMg: number,
  proteinMaxMg: number, fatMinMg: number, naturallyOccurringFibreGoalMg: number};
type Issue = {code: "EMPTY_SLOT" | "UNSAFE_INGREDIENT" | "TARGET_OUTSIDE_RANGE" |
  "HARD_BUDGET_UNKNOWN" | "OVER_HARD_BUDGET" | "FIBRE_GUIDANCE" |
  "PROTEIN_DISTRIBUTION" | "PRICE_UNKNOWN", severity: "block" | "guide",
  dayIndex: number | null, slotId: Key | null};
type Summary = {revision: Version, state: "draft" | "finalized" | "superseded" | "abandoned",
  version: Version, startOn: LocalDate, reviewOn: LocalDate, finalizedAt: UtcTime | null};
type Workspace = {
  memberId: ID, planId: ID | null,
  consent: {status: "absent" | "granted" | "withdrawn", noticeVersion: Key,
    changedAt: UtcTime | null, version: Version | null},
  prefill: {ageYears: number | null, weight: {measurementId: ID, takenOn: LocalDate,
    weightG: number} | null},
  nextBeforeRevision: Version | null, revisions: Summary[]
};
type EditorOptions = {
  noticeVersion: Key, noticeText: Text, policyVersion: Key, catalogVersion: Key,
  screening: {id: Key, label: Text}[], allergens: {id: Key, label: Text}[],
  exclusions: {id: Key, label: Text}[], regions: {id: Key, label: Text}[],
  slots: {id: Key, label: Text, kind: "main" | "snack"}[],
  allowedGoals: Goal[], policySummary: Text
};
type CatalogItem = {kind: "food" | "recipe", id: Key, label: Text,
  portionLabel: Text, basis: "raw" | "cooked", estimatesPer100g: Estimates,
  portionGMin: number, portionGMax: number, portionGStep: number};
type Revision = Summary & Ref & {
  policyVersion: Key, catalogVersion: Key, algorithmVersion: Key | null,
  edit: Edit, targets: Targets, issues: Issue[],
  dayTotals: {dayIndex: number, totals: Estimates,
              estimatedPricePaise: number | null}[],
  labels: {kind: "food" | "recipe", id: Key, label: Text, portionLabel: Text,
           basis: "raw" | "cooked"}[]
};
type Reply<T> = {success: true, data: T} | {
  success: false, error: string, code: ErrorCode,
  details?: {fields?: string[], constraints?: string[]}
};
```

Input validation shared by the channels:

- Intake age, millimetres, grams, money, minute values and protein tenths use integers. Use structural bounds age 1–130, height 500–3000 mm, weight 10,000–500,000 g, minutes of day 0–1439, workout duration 1–300 minutes without crossing midnight, one workout per weekday 1–7 (Monday–Sunday), at most seven workouts, up to six meal slots with unique IDs/minutes, at most 32 unique allergen IDs and 64 exclusions. The approved policy applies narrower eligibility, target and portion bounds. Screening must contain every key required by the pinned policy exactly once. Unsupported or missing data cannot create a calculation. No diagnostic free text.
- Region, allergens, exclusions, slot IDs and flags come from the approved assets. A hard budget requires an approved region, positive cap and available prices. Budget maximum 10,000,000 paise/week. Confirmation must be true. `measurementId` is only a provenance reference. On start or weight change, verify that the row belongs to the member and is dated on/before gym today, and that the supplied weight matches when claiming provenance. Manual correction sets the reference to null. Keep copied provenance on an unchanged existing revision; never trust renderer-supplied dates for the source.
- Accept 28 unique days indexed 0–27 in a saved schedule, each with the intake slot IDs exactly once, up to eight items per slot, and no repeated item in a slot. Empty slots are valid in a draft; an ineligible/unsafe schedule cannot be persisted by an ordinary edit. `portionG` uses catalogue min/max/step, checked by main and capped structurally at 3000 g per line. Start is gym today through +90 days on draft creation; subsequent edits may retain the original date when elapsed, but a changed start must meet the same window. Review is start+1 through start+90; end is start+27. Resolved labels are bounded by the importer and saved as sanitized snapshots.
- `memberId` is always explicit; delete or mismatch returns `NOT_FOUND`. Enforce 128 KiB UTF-8 canonical request/persisted schedule bound, query <=80 characters, at most 50 summaries per page (default 20), at most 30 catalog entries (default 20), and at most five swap suggestions. Search order is normalized sort label then kind and stable ID; `offset` is an integer 0–10,000. Optional before-revision cursor is exclusive and monotonically decreasing. Reject inappropriate nulls and ignore no input key.

| Channel / guard action | Request | Success data |
| --- | --- | --- |
| `diet-get-workspace` / read | `{memberId: ID, beforeRevision?: Version, limit?: number}` | `Workspace`. Continue only with the returned cursor. Before consent, return null prefill fields and an empty revision list. With current consent, return only continuously authorized summaries. Weight chooses the latest non-null, policy-fresh measurement ordered by takenOn DESC then id DESC; age is a nullable unconfirmed hint. |
| `diet-get-editor-options` / read | `{memberId: ID, draft?: EditRef}` | `EditorOptions` for the current or pinned approved policy and matching catalog. Return `POLICY_UNAVAILABLE` or `CATALOG_UNAVAILABLE` for a missing or revoked asset. |
| `diet-get-revision` / read | `Rev` | `Revision`. A revision without continuous consent is available only through Owner privacy export. Workspace exposes its consent status and no individual revision summary until authorized; do not show dates or state for withdrawn records during normal use. |
| `diet-find-catalog-items` / read | `{memberId: ID, draft?: EditRef, query: Text, offset?: number, limit?: number}` | `{catalogVersion: Key, items: CatalogItem[], nextOffset: number \| null}`. With a draft use pinned assets and intake filters. Without one return reference foods only; selection still goes through server validation and no result is labeled suitable for the member. |
| `diet-calculate-targets` / read with writable check | `{memberId: ID, intake: Intake, draft?: EditRef}` | `{policyVersion: Key, catalogVersion: Key, targets: Targets}`. Requires current diet consent. Uses current assets or the draft's pinned assets. |
| `diet-set-consent` / `diet.consentGrant` | `{memberId: ID, noticeVersion: Key, expectedConsentVersion: Version \| null, granted: true}` | `Workspace["consent"]`. Same current version plus already-granted notice succeeds without writing. Reject stale or outdated notices. |
| `diet-withdraw-consent` / `diet.consentWithdraw` | `{memberId: ID, expectedConsentVersion: Version}` | `Workspace["consent"]`. Withdraw using the current record; Owner only. |
| `diet-start-draft` / `diet.startDraft` | `{memberId: ID, sourceRevision: Version \| null, startOn: LocalDate, reviewOn: LocalDate, intake: Intake}` | `Revision`, with blank positively screened intake or copied finalized schedule revalidated against current assets. Return `DRAFT_EXISTS` if a draft already exists, and load that draft through workspace; no silent replacement. |
| `diet-save-draft` / `diet.saveDraft` | `EditRef & {edit: Edit}` | `Revision`, authoritative recalculated version. |
| `diet-close-draft` / `diet.closeDraft` | `EditRef & {confirmClose: true}` | `{planId: ID, revision: Version, state: "abandoned"}`. Retain history; new working draft can now be started. Require a current member and session, while allowing the operator to close an obsolete draft whose version still matches. |
| `diet-finalize` / `diet.finalize` | `EditRef & {requestId: FinalizeKey, confirmReviewed: true, confirmScreeningCurrent: true}` | `{planId: ID, revision: Version, finalizedAt: UtcTime}`, same result on replay as described below. |
| `diet-export-pdf` / `member.export` | `Rev & {confirmScreeningCurrent: true}` | `{revision: Version}` after publish, or `CANCELED`. File path stays in main. |
| `diet-generate-rotation` / `diet.generate` (B) | `EditRef & {confirmReplace: true}` | `Revision`; replaces only the draft schedule, as one write. |
| `diet-preview-swaps` / read with writable check (B) | `EditRef & {dayIndex: number, slotId: Key}` | `{version: Version, options: {entries: Entry[], totals: Estimates}[]}`; totals are for the whole resulting day. |
| `diet-apply-swap` / `diet.applySwap` (B) | `EditRef & {dayIndex: number, slotId: Key, entries: Entry[]}` | `Revision`. Rebuild the bounded options and confirm that requested ordered entries match one; recompute full day. |

In rows with an optional draft, its member ID must equal the top-level member ID. A wrong revision or expected version is rejected before catalog or swap search. Finalize and withdraw add Owner-only guard actions. Reuse the Owner/read-only exception `member.export` for PDF; no audit write is needed for that read-only exception. For consent re-grant, do not re-enable existing revisions automatically. Read access resumes only for revisions with a continuously valid receipt, while Owner privacy export can include all retained history. See section 8.

| ErrorCode | Condition and safe UI text |
| --- | --- |
| `FORBIDDEN_SENDER`, `LOCKED`, `OWNER_REQUIRED`, `READ_ONLY`, `BUSY` | “Open Diet Plans in the main window”, “Unlock SENOVA Gym”, “Only the Owner can do this”, “SENOVA Gym is in view-and-export mode”, “Wait for the current data operation to finish”. |
| `INVALID_INPUT`, `NOT_FOUND`, `CONSENT_REQUIRED`, `CONSENT_STALE` | “Check the highlighted fields”, “The record is unavailable”, “Confirm the diet notice to continue”, “The diet consent changed. Reload and review the notice”. Details contain bounded field names only. |
| `SCREENING_INCOMPLETE`, `REFERRAL_REQUIRED`, `OUTSIDE_POLICY` | “Complete screening before continuing”; “SENOVA Gym can’t prepare a plan for this member. Ask a qualified dietitian or clinician to review”; “These inputs are outside the supported range. Ask a qualified dietitian to review”. Never echo flags. |
| `POLICY_UNAVAILABLE`, `CATALOG_UNAVAILABLE` | “An approved diet policy is unavailable” / “The food catalog for this revision is unavailable”. Allow inspection of saved snapshots where consent permits. |
| `DRAFT_EXISTS`, `STALE_REVISION`, `INVALID_STATE`, `IDEMPOTENCY_CONFLICT` | “Open the existing draft”, “This draft changed. Reload before continuing”, “This action is unavailable for this revision”, “Start a new confirmation from the current draft”. |
| `PLAN_INVALID`, `NO_FIT`, `SEARCH_LIMIT` | “Review the highlighted plan changes”, “No plan fits these constraints”, “The planner could not finish within its search limit”. Optional fixed constraint codes only: `diet`, `allergen`, `schedule`, `budget`, `nutrients`, `catalog_coverage`. |
| `CANCELED`, `EXPORT_FAILED`, `INTERNAL` | “Save canceled”, “Could not save the PDF”, “Could not complete the diet plan action”. Only fixed code and feature operation may enter logs. |

## 4. SQL and migration

Proposed migration `backend/migrations/015_diet_plans.js` on the inspected v014 integration baseline. Once the Owner confirms the integration revision, use the next sequential version if 015 is occupied. Module contract is `{ version: 15, name: "diet_plans", up(db) { db.exec(SQL); } }`; register it at the end of `DEFAULT_MIGRATIONS`. The runner owns the transaction and version bump. No backfill, no manual pragma bump, and no preprocessing of existing members. Require foreign keys on both normal and staged restore connections. Catalog and policy are versioned app assets shipped independently of member DB rows.

```sql
CREATE TABLE diet_consent_receipts (
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  notice_version TEXT NOT NULL CHECK (length(notice_version) BETWEEN 1 AND 64),
  decision TEXT NOT NULL CHECK (decision IN ('granted', 'withdrawn')),
  changed_at TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('owner', 'staff')),
  PRIMARY KEY (member_id, version),
  CHECK (decision <> 'withdrawn' OR actor_role = 'owner')
) STRICT;

CREATE TABLE diet_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (id, member_id)
) STRICT;

CREATE TABLE diet_plan_revisions (
  plan_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  edit_version INTEGER NOT NULL CHECK (edit_version >= 1),
  source_revision INTEGER CHECK (source_revision < revision),
  state TEXT NOT NULL CHECK (state IN ('draft', 'finalized', 'superseded', 'abandoned')),
  consent_version INTEGER NOT NULL CHECK (consent_version >= 1),
  start_on TEXT NOT NULL CHECK (length(start_on) = 10),
  review_on TEXT NOT NULL CHECK (length(review_on) = 10 AND review_on > start_on),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 64),
  catalog_version TEXT NOT NULL CHECK (length(catalog_version) BETWEEN 1 AND 64),
  algorithm_version TEXT CHECK (length(algorithm_version) BETWEEN 1 AND 64),
  seed_hex TEXT CHECK (length(seed_hex) = 64 AND seed_hex NOT GLOB '*[^0-9a-f]*'),
  intake_json TEXT NOT NULL CHECK (
    json_valid(intake_json) AND json_type(intake_json) = 'object'
    AND length(CAST(intake_json AS BLOB)) BETWEEN 2 AND 32768
  ),
  schedule_json TEXT NOT NULL CHECK (
    json_valid(schedule_json) AND json_type(schedule_json) = 'array'
    AND length(CAST(schedule_json AS BLOB)) BETWEEN 2 AND 131072
  ),
  calculated_json TEXT NOT NULL CHECK (
    json_valid(calculated_json) AND json_type(calculated_json) = 'object'
    AND length(CAST(calculated_json AS BLOB)) BETWEEN 2 AND 262144
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finalized_at TEXT,
  finalize_request_id TEXT CHECK (length(finalize_request_id) = 36),
  finalize_expected_version INTEGER CHECK (finalize_expected_version >= 1),
  PRIMARY KEY (plan_id, revision),
  UNIQUE (plan_id, finalize_request_id),
  FOREIGN KEY (plan_id, member_id) REFERENCES diet_plans(id, member_id) ON DELETE CASCADE,
  FOREIGN KEY (member_id, consent_version) REFERENCES diet_consent_receipts(member_id, version)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (plan_id, source_revision) REFERENCES diet_plan_revisions(plan_id, revision)
    DEFERRABLE INITIALLY DEFERRED,
  CHECK ((algorithm_version IS NULL) = (seed_hex IS NULL)),
  CHECK (
    (state IN ('draft', 'abandoned') AND finalized_at IS NULL
      AND finalize_request_id IS NULL AND finalize_expected_version IS NULL)
    OR
    (state IN ('finalized', 'superseded') AND finalized_at IS NOT NULL
      AND finalize_request_id IS NOT NULL AND finalize_expected_version IS NOT NULL)
  )
) STRICT;

CREATE UNIQUE INDEX diet_one_draft_per_plan
  ON diet_plan_revisions(plan_id) WHERE state = 'draft';
CREATE UNIQUE INDEX diet_one_current_final_per_plan
  ON diet_plan_revisions(plan_id) WHERE state = 'finalized';
CREATE INDEX diet_revisions_member_consent
  ON diet_plan_revisions(member_id, consent_version);
CREATE INDEX diet_reviews
  ON diet_plan_revisions(state, review_on, plan_id);
```

Primary/composite keys support latest consent, member lookups and descending revision history. Main additionally enforces ownership, exact calendar dates, UTC formats, JSON schema and serialization size before writing; SQL date checks are structural. Version asset IDs uniquely identify immutable content hashes. Main persists `intake_json` as canonical validated Intake plus `screenedOn` and optional dated weight provenance, `schedule_json` as canonical Schedule, and `calculated_json` as `{schema: 1, targets: Targets, issues: Issue[], dayTotals: Revision["dayTotals"], labels: Revision["labels"], rendererVersion: Key, reviewLabel: Text}` (exclude current member name). Render from saved values and resolve the current display name at export; revising a name may change the heading of a re-export, while the plan, date and estimates stay fixed. Approved explanatory wording is keyed by renderer version. Keep enough archived assets to edit existing valid drafts; if the pinned version is unavailable or withdrawn, allow copying only through a new reviewed draft under current assets.

## 5. State, consistency and replay

| Object | States and transitions |
| --- | --- |
| Plan container | No row until an eligible draft starts. Derived workspace states are draft only, current finalized only, current finalized with a draft, or historical only. A plan is unique per member and stays through follow-ups. Current finalized means latest approved content, independent of today's dates. Whole member deletion removes the container. |
| Revision | Creation enters `draft`. Draft saves update its content in place and increment `edit_version`. Owner finalizes one validated draft and the former current finalized revision becomes `superseded` in the same transaction. Superseded and finalized content is frozen (*only state* may change when superseded). Withdrawn consent moves its open draft to terminal `abandoned`. Staff or Owner may also close a draft explicitly without deleting it. An abandoned draft is retained for privacy export rather than resurrected by re-grant. Follow-up creates a new numbered draft, optionally with a source revision reference where still authorized. |
| Consent | First grant records version 1; every effective grant/withdraw appends a receipt with incremented version. If the current approved notice has changed while a draft exists, re-grant under the new notice abandons that draft in the same transaction. Access to prior plan contents requires that the latest receipt still equals the revision's grant, including notice version. Historical subjects can receive their retained data through Owner privacy export. |

Update under an immediate SQLite transaction against `(plan_id, revision, expected edit_version, state = draft)`. Each write re-resolves member, current consent, eligibility inputs and assets before commit. Save performs safety checks and records completeness or soft guidance; an incomplete draft stays editable. Generation takes a dedicated immutable snapshot of its inputs, finishes in the Node worker, then main repeats caller, role revision, DB identity, consent and compare-and-swap checks before persisting. A stale result leaves the current draft intact. One fixed no-fit/search-limit result never overwrites existing rows.

Finalize revalidates all 28 days and current consent in one transaction. Require Owner review and fresh screening attestation. Confirm the saved screening date remains within policy freshness. A stale screening can be reconfirmed using a full intake save with explicit confirmation, under the same compare-and-swap. Then mark any prior final superseded, promote the draft, increment its edit version, save the request ID and pre-finalize edit version, and append one audit event with role and opaque plan ID. Use the state partial indexes as the final concurrency fence. Replay with the same `(plan ID, revision, requestId, expectedVersion)` and valid session/consent returns the original finalization receipt even once superseded. Same key with different revision or expected version is `IDEMPOTENCY_CONFLICT`; another key against a finalized revision is `INVALID_STATE`. No repeated audit, promotions or side effects. Capture one clock timestamp per transaction.

If screening becomes uncertain or a referral flag appears, stop that operation regardless of earlier drafts. UI offers Owner withdrawal when the member withdraws consent; it also tells the operator to ask the Owner to discontinue plan use if new risk is reported. The client PDF operation requires the Owner to confirm in the UI that eligibility has not changed. Main requires the confirmation flag and independently checks durable consent and policy; the flag does not verify a member’s health. It must refuse a known withdrawn/obsolete policy or consent. A shared revocable clinical clearance workflow is outside scope and requires an Owner decision before any wider pilot.

## 6. Approved policy and nutrition arithmetic

**NEEDS DIETITIAN/OWNER APPROVAL.** The values below are candidate software settings for a restricted adult pilot. They are neither per-member targets nor shipping defaults. A missing, unapproved, expired or revoked policy disables target calculation, draft generation and finalization. Store immutable version, approval authority and date, sources and effective date, rule definition version, safe integer units, and optional revocation/effective end. Policy manifests and versioned assets are released through the normal app channel. Staff and Owner screens cannot raise clinical bounds. Version new policy changes without rewriting finalized revisions; a revoked policy also blocks customer PDF export of affected revisions, with Owner privacy export still available.

| Policy field | Candidate and guardrail |
| --- | --- |
| Entry scope and equation | Adults **19–65** for pilot. Mifflin–St Jeor resting-energy equation uses coefficients **10** per kg, **6.25** per cm and **−5** per completed year, plus **+5** / **−161** by equation category. Confirm category separately from member profile sex; do not infer or require a demographic label for the profile. Offer referral when category is unspecified or unsuitable. Propose 140–210 cm, 45–140 kg and BMI 18.5–34.9 as conservative product controls pending review, not study limits or a health classification. The original study sample was ages 19–78. [Mifflin et al.](https://pubmed.ncbi.nlm.nih.gov/2305711/) |
| Screening | Approve exact supported flag IDs and plain-language questions for diabetes, kidney or liver disease, cardiovascular disease or BP concerns, thyroid disease, pregnancy or lactation, eating-disorder history, medication affecting nutrition, severe food allergy/anaphylaxis, recent unexplained weight change, and other clinician-managed diets. Any yes, unknown or missing answer prevents calculation or finalizing. Proposed successful-screening freshness 14 days and weight prefill freshness 30 days. A gym intake is self-reported. Refusal UI is specified in section 3. |
| Energy | Candidate product floors 1,300 kcal/day for female category and 1,600 for male category. These are review inputs, informed by published ranges for supervised care; they do not establish safety for a member. Candidate nominal offsets: maintain 0%, fat loss −10%, gain +5%, recomp 0%. Bound deficit to at most 15%, surplus at most 8%. Compute effective low bound as the maximum of floor and maintenance less allowed deficit. The whole accepted band must also respect positive bounds and the permitted surplus. Reject impossible or direction-reversing bands; no automatic target shift that changes goal. Candidate energy tolerance ±5% around the approved target, intersected with hard limits. [AHA/ACC/TOS guideline](https://pubmed.ncbi.nlm.nih.gov/24222017/) |
| Daily activity multiplier | Select one value based on everyday activity excluding formal workout, and a distinct weekly training load. Candidate policy points per minute: light 1, moderate 2, vigorous 3. `none`=0 points, `low`=1–239, `moderate`=240–479, `high`=480–720; >720 outside pilot. Table below is an explicit candidate calibration matrix; the same sessions also determine which days are training days without causing another maintenance uplift. No wearable or predicted exercise calories. |
| Protein | Candidate for eligible training clients: 1.4–1.8 g/kg/day with default 1.6, selectable by the coach within the approved member-specific interval in 0.1 steps. Candidate for members doing zero scheduled exercise: 1.2–1.4, default 1.3, subject to dietitian review. Use actual confirmed kg below BMI 30. At BMI 30–34.9 propose using weight at BMI 27.5 (27.5 × height in metres squared), capped at actual weight; an Owner/dietitian must approve or use referral-only for this band. This basis is a proposed product heuristic, with no claim of clinical validation. Candidate achieved protein band is the selected target ±10%, intersected with the full approved band for that member. Suggest distributing across three main meals (roughly one-third each) and surface a soft notice for unusually uneven estimates. [ISSN protein and exercise](https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/) |
| Fat and fibre | Candidate fat floor 20% of estimated target energy with floor validated also against the achieved day's energy. Candidate guidance ≥25 g/day naturally occurring fibre. Fibre is advisory in first release with visible day-by-day flags; do not count isolated added fibre against this guidance. Candidate estimate factor for policy fat calculation 9 kcal/g. The displayed energy remains the sum of catalog energy. [WHO carbohydrate guideline](https://www.who.int/publications/b/69157) |
| Supplements | Include only pre-existing, member-reported foods (e.g. a specific whey product) as a manually selected exact catalog item with reviewed ingredient, nutrient and allergen data. No default supplement slots, automatic suggestions, dose, efficacy/safety claims or timing advice. Auto-generation and swap suggestions exclude supplement-class foods. This preserves existing food accounting without promoting use. Until an approved source exists, leave the item unselectable and explain why. |

| Base activity | No scheduled training | Low load | Moderate load | High load |
| --- | ---: | ---: | ---: | ---: |
| Mostly seated | 1.20 | 1.25 | 1.35 | 1.45 |
| Mixed sitting/standing/walking | 1.35 | 1.40 | 1.50 | 1.60 |
| Active manual job | 1.50 | 1.55 | 1.65 | 1.75 |

Policy also stores slot definitions, approved portion grids, softer protein distribution and budget rules, thresholds, tolerances, estimate wording, repeat limits, deterministic solver bounds, and ingredient/recipe eligibility version. These product policy constants and arithmetic conversion factors are distinct from actual food nutrient values. Each food-derived number comes only from the approved catalog for the chosen preparation. Do not infer calories from displayed macros, substitute an approximate food anonymously, or silently treat missing data as zero.

### Raw/cooked, yield and totals

1. Use integer storage units for energy (milli-kcal), nutrients (mg), edible weight (mg in arithmetic, gram portions in the UI), labels and paise. Use rational/integer arithmetic with overflow checks; compare full-precision sums at policy boundaries. Use source per-100-g values on the same edible basis. Convert purchased raw mass through source-specific edible fraction exactly once and disclose edible quantity. A standalone cooked item requires a cooked record or a measured sourced, reproducible conversion recipe. Raw versus cooked is part of identity.
2. A recipe lists ingredient food revision IDs and edible input amounts plus a measured cooked batch yield and versioned retention factors where applicable. For each ingredient/nutrient, use `catalog per 100 g × edible input / 100 g × retention`. The importer requires a defensible method for cooking or discards. Record absorbed/retained oil as a measured edible amount and count it once; water may affect final mass and uses an explicit catalog entry where represented as an ingredient. Unknown yield, retention needed but missing, unknown oil, ambiguous measurement basis, or a missing nutrient makes the row unavailable.
3. The recipe contribution for a portion is `sum retained batch nutrients × cooked portion mass / measured yield mass`. If a recipe instead uses a directly supplied cooked composition, apply that item record directly with its allergen/ingredient metadata; do not sum raw components a second time. Sum by slot, by day and by week. Naturally occurring fibre is tracked separately in the internally calculated totals and used for the guidance check. Region price derives from matched product/amount metadata, with unknown as null and hard cap enforced per seven consecutive plan days starting at day 0; soft budgets rank fully priced candidates and display partial price coverage.
4. Round only after aggregation and at serialization boundaries. Internal conversion to the public integer estimate units uses half-up; display whole kcal, 0.1 g and whole rupees for price estimates. Sum and validate checked exact values before any display rounding. Round minimum display targets upward and maximum targets downward, and label any display subtotal differences due to independent rounding. Use approved percentages from the policy for validation, never the rounded PDF values.

## 7. Offline catalog and deterministic rotation

### Catalog contract

A catalogue release is a local manifest `{schemaVersion, catalogVersion, sha256, sources, foods, recipes, mealTemplates, prices}` with an immutable hash over canonical assets. The release app carries a manifest allow-list with validated asset hashes, permitted source licence/version and reviewer identity. A development-only Node importer takes owner-supplied source files through format-specific adapters, emits one canonical manifest format, validates all references and provenance, and runs without network or production member data. Asset publication is a reviewed build operation, with no runtime import IPC in Phase A. Preserve IDs across data refreshes for the same identity and give material preparation changes a new ID; treat a row's full version as catalog release + logical ID. Paths and import files live outside member records. Production fixtures and runtime catalog loaders are separate.

- **Foods** carry stable namespaced Key, local display label and aliases, exact food/brand/ingredient identity, source ID/source row/version and units for each nutrient or documented edition-wide units, analytical or label provenance, energy/protein/carbohydrate/fat/fibre/naturally occurring fibre per 100 g edible, raw/cooked state, fraction for purchased mass where needed, portion min/max/step and visual label, compatibility flags (vegetarian/egg/non-vegetarian), manual-only supplement mark, exclusions via ingredient taxonomy, review date, and allergen statuses for all policy allergens. Per allergen, preserve verified absence, contains, may contain, or unknown, with cross-contact provenance. Formulas derive recipe tags from all ingredients and preparation cross-contact. For a member-declared relevant allergen, exclude contains, may contain and unknown. Severe or unmanageable allergy follows referral policy.
- **Recipes and templates** carry stable IDs, source/licence, ingredient links, yield/retention/absorbed oil metadata, relevant allergy/cross-contact review, approved slots, portions, template repeat group, permitted day type and regional/eating preferences. A composed meal references food/recipe slots; allergens, nutrients and price use the underlying resolved rows.
- **Prices** carry region, ingredient or product identity, comparable units and pack/preparation basis, paise amount, observation date, currency INR, approved method and source. Apply versioned freshness bounds relative to the plan start date, which is included in generator inputs. Do not claim live prices.
- **Quality gates** require known lineage for every number, schema and range checks, deduplication, complete core nutrients, conformance to edible basis, absence of ambiguous basis or unsupported conversions, tested allergens/exclusions over recipe links, and at least one approved candidate covering every enabled slot/region/diet combination before enabling it in UI. Insufficient catalog coverage stays unavailable.
- **Source permissions.** Owner must obtain NIN's prior written permission before electronically storing or reproducing IFCT 2017 content to create this product. Keep IFCT rows out of this repository. Any later approved IFCT data must enter through a separate licensed asset pipeline with documented storage and distribution terms. USDA FoodData Central is generally CC0, with requested source credit. Owner may approve a verified source subset for commonly used Indian ingredients where preparation and identity match. Branded label collections, proprietary nutrition apps, commercial feeds and third-party recipe/price datasets require licence or written permission review before redistribution or ingestion for the product. Owner-owned recipes/prices need documented rights, measurement and dietitian review. Ship only synthetic or verified openly licensed fixtures in test assets, and only an explicitly approved, provenance-complete catalog in production. [USDA FoodData Central licensing](https://fdc.nal.usda.gov/api-guide/)

### Algorithm v1 (Phase B)

Inputs are canonical confirmed intake (exclude member and measurement IDs and provenance), start date, resolved region, approved policy content/hash, approved catalog content/hash and the algorithm version. Sort unordered keys and arrays (flags, allergens, exclusions, workouts by weekday and slots by time then ID), normalize NFC, serialize sorted-key UTF-8 JSON using integer units. Provisional internal seed is the full lowercase SHA-256 hex of that canonical input with a fixed domain prefix `senova.diet.rotation.v1\n`; seed never enters audit/logs. Sort catalog IDs by ASCII/code-unit order. Every seeded tie-break uses first 64 bits interpreted as unsigned big-endian from SHA-256 of UTF-8 `seedHex + "|" + operationKey + "|" + stableCandidateKey`. Stable candidate key is stable IDs and integer portions in slot order, with delimiters excluded from IDs. Use integer comparisons, no locale sort, wall clock, floating random, process entropy, worker scheduling order or DB natural row order.

1. Map dates 0–27 using `addDays`. Derive weekday using numeric date fields and UTC calendar arithmetic. Match scheduled workout per weekday, declare the nearest time-eligible slots when appropriate, and select approved training/rest templates. Exclude supplement rows from all automatic assembly. Filter incompatible meal type, ingredients, allergens and unknown cross-contact, unapproved yield or price data where required, invalid portion grids, and other hard constraints before ranking. Do not relax hard constraints to find a match.
2. Enumerate pre-approved template/portion candidates lexicographically within deterministic per-slot bounds. Example technical defaults pending performance and coverage testing: up to 48 ranked candidates per slot, beam width 64 for partial days, up to 16 validated complete candidates per day and 80,000 state expansions per request across both stages. For each partial state, prune when min/max from remaining slots cannot satisfy hard nutrient constraints. Rank within a day by total absolute scaled deviation from target midpoints, training-slot penalty, budget warning/estimate, seeded tie-break and candidate key. If enumeration/capacity necessarily discarded candidates, carry a truncation flag.
3. Assemble 28 days using beam search in calendar order (width 64). Enforce approved hard constraints daily and the weekly price cap where chosen. Rank partial plans by number of exact repeat days, repeated main meals within the last seven calendar days, soft budget penalty, aggregate target deviation and seeded tie-break. V1 treats repeat avoidance as a ranking rule and reports unavoidable repeats; all repeats must still pass hard gates. A final complete search result passes the same validator used for manual review. Empty feasible results distinguish demonstrated exhaustion of the supported enumeration (`NO_FIT`) from truncated/exhausted deterministic capacity (`SEARCH_LIMIT`). No incomplete plan is written. An operational timeout can cancel without publishing; a retry starts from the same canonical input.
4. When the operator requests a swap, reuse compatible candidates for that exact slot/day from the pinned assets. For each candidate replace the entire slot and rerun constraints for the day and its capped week. Rank by smallest target/price deviation and repeat penalty, then seeded tie-break and stable ID. Return best five. An apply call revalidates ranking/eligibility and checks draft version. After a successful generation, main persists algorithm version and seed; after any manual edit these describe its origin only. The reproducibility contract applies to unedited outputs, not to operator edits.
5. Run bounded search in an existing Node/Electron-capable worker-thread environment using built-in Node modules. The worker sees only validated pseudonymous generation inputs and immutable catalog data, never the DB or file paths chosen by the operator. Main controls all paths, writes, secret material and revalidation. Cancel/discard worker output on lock, restore or member change and test deterministic traces across platforms.

## 8. Data lifecycle and export

- **Delete vs erase.** Proposed ordinary delete preserves existing semantics for accounting and other domains. It atomically cascades the deleted member's diet workspace, all revisions and consent receipts so orphaned nutrition data cannot remain after member removal. The existing ordinary-delete dialog for impacted members must name this consequence. Existing Owner privacy erase also cascades diet records within its transaction and runs the existing wider anonymization and scrub logic. No new hidden archive or revival on re-registration; a new member ID begins empty. The Owner must approve both behaviors before touching shared delete or erase code.
- **Withdraw.** Stop new calculations, edits, finalization and client PDF export across the member's plans. Owner privacy export/erase remains available. Preserve only retained history until the approved retention period or Owner erase. Recommend retaining while the membership record exists for the pilot, with no automatic purge until explicit approval of retention and deletion. Re-consent starts clean under the latest notice and cannot re-expose withdrawn content through normal diet endpoints. Owner may amend an eligible, continuously authorized revision by starting a fresh draft.
- **Backups and copies.** Don’t persist generated PDFs inside userData, and don’t store output paths, file bytes or staged content after publication. A saved external copy can be printed, shared or copied beyond app control; an Owner must manage it according to gym policy. Export copy explains this before saving. Pre-erase encrypted backups and pre-migration snapshots remain under existing retention and can reintroduce data on restore. Show this in recovery and erase guidance. Recommend an Owner reconciliation checklist after restoring a pre-erasure backup, pending a separately approved portable tombstone design. Do not silently rewrite backups or promise removal from external locations. Backup/restore additions must remain compatible with existing format and encryption and with older snapshots.
- **Privacy export.** The existing member JSON and PDF exports append a Diet Plans section containing receipts, all retained revisions, confirmed intake, archived estimates and history. No new access for Staff. Extend its final recheck to use source DB/frame/role identity and member existence after rendering to avoid publishing across restore or erasure. Preserve formatting and data fields of the other sections. PDFs must not embed photo or face data via any diet template.
- **Client PDF IPC.** Gather explicit Owner confirmation for `confirmScreeningCurrent`. Capture source DB and role revision and recheck principal, sender, effective permission, member ID, consent, policy revocation and exact saved revision after file dialog and after rendering. An external timeout or cancellation before publish has no durable side effect. Produce one buffer from escaped saved snapshots and restrictive CSP via the existing hidden window with JavaScript disabled, no remote assets or network navigation. Immediately before the synchronous staged publish, check DB/frame/role/member/revision again. This closes the event-loop gap after async rendering. Serialize to file through the existing approved writer.

### 28-day client PDF template

Use A4 portrait, minimum 10 pt body, printer-safe margins, black-on-white tables with repeat headers, and page numbers. The first page shows gym name, member display name, plan/revision ID, 28-day start/end and next review date. Include an estimate notice above the first table and in the running footer: **“Calories and nutrients are estimates. Actual values vary with ingredients, preparation and portion size. This plan is for general fitness nutrition.”** Include weighing basis guidance. Each weekly section starts on a new page; normally two full days per page, one when necessary. A long day may split only between meal slots, with repeated member/revision/week/day label and header. Use explicit template pagination and verify A4 print results, including optical overflow.

Day header shows calendar date and Training/Rest. Columns show meal/time, food/recipe, quantity with g and raw/cooked or edible basis, and estimated energy and P/C/F. Add visible daily totals and fibre guidance; show local estimated cost only where meaningful along with price uncertainty. Footer ties the pages to the selected revision and next review date. Customer PDF omits intake, medical flags, private notes, phones, photos, raw audit and backup data. Owner privacy PDF is a separate section in the current privacy template; it is not the client packet.

## 9. Delivery and acceptance

**Phase A, manual builder and export.** Ship the common intake/consent, safety, approved catalog loader, calculator, 28-day editor with explicit copy actions, versioning, Owner finalize, privacy integration and PDF as one coherent operation. Run a limited pilot with catalog coverage and nutrition review gates. Existing packaging, membership, data and exports stay supported. Manual editor and automatic generator share one model and validator.

**Phase B, bounded automation and swaps.** Add deterministic generation and validated swaps using the same revision contract. Gate enablement on catalog coverage, deterministic fixtures and performance. Keep the manual builder for sparse catalogs and low-fit situations. A larger first release would make it harder to distinguish engine defects from data coverage and would delay the workflow that tests the catalog and approvals. The user request names A/B as delivery slices inside Phase 2. This document alone is Phase 1.

| Acceptance condition | Proposed tests/evidence |
| --- | --- |
| AC1 Navigation and member isolation | Renderer interaction and Electron smoke from sidebar and profile, back navigation, stale results after member switch/lock, existing membership Plans tab and progress unaffected. Forged IPC member/plan mismatch returns `NOT_FOUND`. |
| AC2 Consent, screening and approved policy | Table-driven `node:test` at age/height/weight/BMI boundaries, invalid equation category, flags yes/no/unknown, version expiry/revocation, new notice, stale consent, withdraw/re-grant, refusal copy and no persistence of unapproved intake. Verify read-only and lock transitions; no diagnosis or free text reaches logs. |
| AC3 Nutrient accuracy and data trust | Synthetic catalog hand-calculated fixtures for edible fractions, raw/cooked and recipe yield, measured oil, missing data, rounded boundaries and overflow, price cap/unknown, cross-contact and transitive exclusions. Importer fixtures for tampered manifest/version, without provenance, prohibited sources, malformed row, duplicate stable ID, and licences/review evidence. |
| AC4 Draft, revisions and idempotency | Temp native SQLite integration for incomplete drafts, one open draft, compare-and-swap after two editors, withdrawn-draft abandonment, exact same-key replay, conflicting key, supersession, forced failure between promotion and audit, immutable protected snapshots, and numeric fields from main only. |
| AC5 Auth and guard inventory | Use table-driven direct IPC calls for every channel against Owner/Staff, writable/read-only, lock/setup, kiosk, child frame, wrong window, expired license and async role changes. Assert error codes and no writes. Run guard checker to detect missing or misplaced calls and verify kiosk preload excludes all diet channels. |
| AC6 Rotation and swaps (B) | Golden canonical 28-day results with permuted inputs/catalog rows, DST and month/year boundaries, windows and Linux parity, stale worker replay, timed abandonment and no truncation mislabeled no-fit. Synthetic cases for exact repeats when unavoidable, deterministic budget ties and tight infeasible constraints. Verify whole-day and affected-week checks for swap. |
| AC7 Migration, erasure and legacy behavior | Temp file snapshots v0/v014 to new schema, failing snapshot/transaction rollback, newest vs older restore compatibility, FK and state integrity on staged restores; delete and erase with every revision state and receipt present, same-name/phone members unaffected, roll back midway, accounting triggers and existing JSON/PDF fields unchanged. Benchmark against representative member/plan counts without real data. |
| AC8 Client PDF and data race safety | Synthetic 28-day PDF on packaged Windows, render inspection with extreme labels/portions and special characters. Validate page headings, repeating headers, review date, estimates wording and private fields absent. Cancel dialog, locked role then re-unlock, erase during render, restore to same IDs, denied destination and disk failures must leave no published file or staging residue. Exercise Owner read-only PDF for continuously consented final revision. |
| AC9 Release readiness | `npm run lint`, `npm test`, `npm run build`, `npm run check:guards`. Packaged offline Windows workflow through follow-up. Owner approves evidence of rights and receipts, reviews representative edge and typical plans for general adult fitness guidance, and the team records actual app search budget and dependency scope before release. Independent dietitian review remains an available route for professional endorsement. |

## 10. Open decisions

1. **Phase 2 integration base and schema.** Recommend using a maintained base containing `e9c0bcf`'s role, privacy and progress prerequisites, then adding an approved master-architecture entry and allocating the next free migration (015 on the audited integration tree). Which revision should be the Phase 2 integration point?
2. **Clinical-policy ownership.** Recommend a qualified dietitian own equation categories, screening/referral, activity matrix, kcal bounds, protein weight basis, fat/fibre, freshness and exact wording. Refer higher-BMI cases until the proposed basis is approved. Who is the reviewer and which Phase A policy values may ship?
3. **Role and history.** Recommend Staff prepare drafts for any member in the current gym, with Owner finalization/export/withdraw only and no new roles. Should Staff see authorized finalized history across all members or only view drafts?
4. **Consent, review and risk changes.** Recommend separate current-notice consent with Owner withdrawal, no clinical details retained on refusal, and direct referral when safety changes. Confirm notice, review interval, allowed support scenario during read-only and whether to add an Owner safety hold independent of withdrawal before the pilot.
5. **Catalog rights and pilot coverage.** Recommend an approved small catalog of matched CC0 ingredients and locally reviewed recipes, then expand coverage. Seek NIN written permission before any IFCT product use. Which regions, language labels, price sources, allergens and licensed datasets should be supported first?
6. **Deletion and retained copies.** Recommend transactional diet purge on ordinary delete and privacy erase, no automatic retention cleanup in Phase A, explicit external-file notice and restore reconciliation. Approve duration, external-copy responsibility, historical PDF superseded labeling and whether a portable erasure record is required.
7. **Delivery and rollout.** Recommend Phase A followed by B, with one verified 28-day manual workflow before enabling automatic generation. Confirm whether Owner must be able to save a reviewed shorter plan in the pilot; this contract currently requires all 28 days.

## Premium workspace implementation (December 19)

Migration 016 adds consent-scoped local catalog entries and progress. Rotation v2 uses exact rational energy, protein, fat and price comparisons, a bounded per-day beam and bounded calendar beam, one catalog food or recipe candidate per automatic meal slot (manual slots may contain several entries). Distinct daily food compositions are required across seven calendar days. Repeated individual meals are penalized. Training and rest days rank within the existing shared clinical bounds using preferences, not new clinical numbers. No policy carb band exists; carbohydrates are estimated from sourced foods, not prescribed as a new clinical target. Staff-created recipes and label items are manual until reviewed catalog release. See docs/evidence/catalog-gaps.md and docs/diet-ui/README.md.

## Fast Intake decision update

The 260-row packaged preview candidate contains 200 exact SR Legacy ingredients and 60 SENOVA standard recipes assembled from exact cooked/ready components. Standard recipe, approximate. Standard household portions (approximate) use declared recipe quantities, never inferred cooking yields. Runtime production availability requires reviewed policy and catalog digests and an explicitly enabled release flag. Test and demo data use disposable databases; synthetic sources are rejected in real approval and export.

The Owner-approved migration 017 preserves earlier records. Staff can withdraw consent in writable mode, with a separate append-only staff receipt because existing migration 015 constrains its withdrawal entries to Owner. Grant/withdraw checks read the combined history. Approved trainer PINs bind approval receipts to authenticated trainer identity; shared PIN approval records the role and session only. Staff PDF export is off by default, can be enabled only by Owner, and remains blocked in read-only mode. A machine translation override requires explicit Owner confirmation and an audit receipt scoped to language and revision.

## Simplified General Diet Plan workflow

Owner review supersedes the eight separate preference screens with one intake form. The four navigation actions have been replaced by a compact More menu for secondary workflows. Food avoidance is optional, and an empty selection means no additional food exclusions. The existing chosen diet and clinical safety gates still apply. Staff may select multiple optional supplement categories, including a custom product name and manually entered instructions, either before generation or while reviewing a draft. Selected supplements are stored on the revision and shown on the client PDF; they do not contribute nutrient values or alter deterministic meal ranking. Editing them invalidates the previous revision review without regenerating meals or advancing the screening timestamp. The medical disclaimer is displayed once on the client PDF. The production release flag and clinical policy remain unchanged.

## Proposed experience and portion optimization

`policy-proposed.json` contains the new experience bands, product protein ceiling, soft distribution guide and per-meal component caps for dietitian review. The production asset loader continues to require reviewed, hash-pinned assets and the existing release flag remains off. A proposed-policy preview is restricted to explicit demo/test fixtures. Current active policy values and hard stops are unchanged.

The proposed engine aggregates source-specific portion quantities across a meal, including scaled component weights in mixed recipes. If a bounded search cannot find a full-fit rotation, a review-only alternate may be returned with a protein deficit while all other hard constraints still hold. An exact daily or slot shortfall blocks revision review, approval and client export. Optional protein stock categories are Owner settings, with no nutrient contribution or automatic dosage. Raw dal prototype inputs are separately reviewable and excluded until exact preparation and yield information exists.


## Regional general guidance candidate

The Owner has directed that independent dietitian sign-off is optional for the general healthy-adult fitness feature. Existing clinical policy files and hard-stop logic are preserved. The regional candidate adds only source-specific equivalents to existing practical portion limits, a soft estimated-fibre ranking, and informational review notices. It retains draft values from the prior proposed policy; evidence does not establish universal individual suitability.

`backend/diet/seeds/regional-catalog.json` contains the canonical candidate. Each USDA survey variant and historical branded label is traceable to its exact FDC record. The survey sizes are representative household reference portions and labels are as-sold product quantities; local cooked yields remain unknown where not measured. A SENOVA standard plate combines ready-to-eat sourced items, with no unmeasured cooking step. A source reference marked uncertain or dry-only cannot enter generated meals.

The Owner can inspect exact candidate hashes by running `node scripts/prepare-diet-general-release.js --review`. After actually reviewing those assets, the Owner can use `--record NAME YYYY-MM-DD POLICY_HASH CATALOG_HASH NEW_DIRECTORY --confirm-general-guidance` to prepare the two reviewed bundles and a disabled manifest. The feature is enabled only through the existing explicit release step. Approval of an individual plan and all consent, translation and PDF export checks remain independent. The general-guidance PDF uses truthful Owner-reviewed wording and flags estimated total fibre below 25 g or above 40 g for review. The latter is an informational marker drawn from uncertainty in WHO evidence, not a safety limit. See [catalog evidence](evidence/catalog-gaps.md) and [regional audit](diet-regional-staples-report.md).


## Activation record — 2026-12-20

Naveen explicitly authorized enabling the regional Diet Plans release following the regional catalog implementation report. The approval bundles record the Owner authorization and date under the existing general-guidance review convention. The source candidate files remain intact; only the reviewed bundle status and manifest activation change. Neither the older clinical policy nor the proposed numerical parameters was edited.

- Reviewed policy bundle SHA-256: `53a343ae6f22b9449e701739add1597bf69effab75adefb2a8d4b29f3dc8ef9d`
- Reviewed catalog bundle SHA-256: `6cb0c9a035e5b53ea221c494936c6da74e789f8393f4b99abe625cb6ae3b1950`
- Enabled manifest: `backend/diet/release.json`, with 359 records and the non-demo production loader.

The release remains general guidance for eligible adults. Individual plan approval, consent, export roles, translation review/override and referral rules remain active. Installation of the activated desktop build is a separate distribution step. No clinical approval is asserted.
