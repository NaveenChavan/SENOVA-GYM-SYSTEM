# Fast Intake and Auto-Plan implementation report

## Catalog

The standard-recipes phase, commit `458cff0`, created 60 SENOVA standard recipes from 200 legally sourced USDA SR Legacy ingredient records. The package contains 260 records with per-item source provenance and pending review status, plus an integrity hash. The recipe quantities are explicit SENOVA standard assembly definitions. The standard household katori convention is 150 g (approximate); no household measurement, cooking yield or cooking-retention estimate has been claimed. Each standard dish displays "Standard recipe, approximate".

Representative vegetarian, vegan and egg-eating adult profiles generated valid 28-day plans at the four quiz-supported meal counts (2–5). The normal three-meal profiles use distinct dishes across the entire three-day window. When catalog constraints make this broader window unavailable, generation keeps the slot-repeat guard and displays a variety warning. Cuisine and eating-location tags are editorial suitability preferences pending review; local mess and hostel menu availability remains unverified. Regional prices are unavailable; the budget preference does not fabricate a price.

## Implemented workflow

- Consent-scoped one-page screening and eight-tile quiz with persisted checkpoints, automatic 28-day generation, review, swaps and explicit deterministic regeneration.
- Staff and Owner approval receipts, reviewed-revision batch approval, weekly check-in and explained suggestions.
- Individual trainer PINs, shared PIN fallback with warning, Owner-controlled Staff diet PDF export, and Advanced catalog access for Staff and Owner.
- English, Hindi and Kannada resources and bundled OFL script fonts. Hindi/Kannada strings are marked machine pending native review; client export needs an explicit Owner override where translation review is outstanding. The override logs language, exact revision and resource hash.
- The demo launcher uses a disposable database and a persistent DEMO DATA banner. Runtime synthetic assets are refused. All actual approval/export paths remain behind the disabled production flag.

## Spec corrections / shared code touched

D-07 documents Staff approval, writable consent withdrawal, writable Staff diet PDF export only when the Owner enables it, and narrowly scoped Advanced catalog access. The default Owner-only diet PDF permission, Owner-only member privacy export, and payment-only `receipt.export` exception remain enforced. Migration 017 adds scoped records and individual trainer PINs; it preserves historical consent receipts, with Staff withdrawals stored separately because the old migration constrains withdrawal actors. Existing backup, member privacy export and cascade erasure coverage was extended. No clinical policy values or production release flag changed.

## Validation and remaining gaps

Read [the screenshot index](diet-ui/fast-intake/README.md). The normal flow screenshots cover all three supported languages, hard-stop referral, quiz, review, swap drawer, approval, check-in and batch/read-only states; demo smoke captures verify the separate banner. Timing is automated and excludes human reading and typing delays; physical Windows use, a real gym's under-three-minute operator trial, native translation sign-off and dietitian catalog/policy approval are outstanding.

The 60 source-based assemblies do not establish traditional roti, dosa, poha, paneer or other unsourced regional dishes; these remain catalog gaps. A named PIN is needed for individually authenticated trainer attribution. Shared PIN sessions identify the role and session. The production flag stays off. No PDF was sent to WhatsApp.

## Executed checks

| Check | Result |
|---|---|
| Standard-recipes phase `npm test` | 416 passed, 0 failed |
| Fast Intake phase `npm test` | 421 passed, 0 failed |
| `npm run lint` | Passed (3 pre-existing UI warnings) |
| `npm run check:guards` | OK — 116 handlers (81 guarded, 35 unguarded) |
| `npm run build` | Passed |
| Electron UI smoke | 63 screenshots across 3 languages |
| Demo UI smoke | 60 screenshots with banner assertion at every capture |
| PDF smoke | English 81,083 bytes; Hindi 177,550 bytes; Kannada 296,748 bytes; 7 A4 pages each |

The automated intake-to-approval navigation count was 10 taps plus one explicit all-negative screening form action. Latest elapsed times (including screenshot capture and an optional swap preview) were 11.58 seconds (English), 5.26 seconds (Hindi), and 4.47 seconds (Kannada). These are simulated UI timings, not a real staff timing study.

Additional direct engine verification generated valid 28-day plans for all 12 representative combinations (three diets × meal counts 2, 3, 4 and 5), with varied food-source and cuisine preferences. All calculations use the unchanged clinical policy.
