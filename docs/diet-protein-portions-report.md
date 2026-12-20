# Diet Plans — experience, portions and protein-gap implementation

Branch `phase/diet-protein-portions`, based on `phase/diet-plans-snapshot` at `9b47d2b`. The existing active policy and disabled production release manifest are byte-for-byte unchanged.

## Delivered

- Separate proposed policy with experience bands, hard configured upper protein bound, daily target, and soft per-meal distribution guidance. The isolated proposal demo has one-tap experience choices. Current workout frequency selects the no-training tier when there are no workouts; people just starting planned training use the beginner tier.
- Exact source-specific cap accumulation for mixed meals, manual portion edits and validated swaps. USDA large-egg weights and milk volume conversions have source provenance. The approval screen shows the nominal target, accepted range, rate, daily fibre, per-meal protein and optional sourced ingredient quantities.
- Strict bounded rotation first; if no full fit is found, a limited review alternative can have a daily or slot protein gap while energy, fat, upper protein, exclusions and portion caps remain valid. It cannot pass revision review, approval or PDF export. Existing variety warning is preserved.
- Owner-configured gym protein stock categories with optional one-tap trainer selection. Protein category selection cannot change the calculated schedule, supply an unverified dose or clear a protein gap. Dairy avoidance and vegan preferences restrict suggestions to compatible categories, with product-label and allergen review required.
- Raw lentil prototypes are calculated from exact FDC raw records (35 g proposed lentil input and 5 g proposed oil). Cooked yield, retention and local split-dal identity are unconfirmed, so these recipes are excluded from generation. Run `node scripts/review-proposed-raw-recipes.js` for a source-traceable input report.
- Updated English, Hindi and Kannada resource keys, proposed review PDF and evidence questions. Native review is still required for machine-marked translations. No runtime AI or new dependency was added.

## Spec corrections / shared code touched

The proposed bands and acceptability caps are practice-based and pending dietitian approval. No universal training-experience or sex-specific protein requirement is inferred from the evidence. Higher BMI still refers while the adjusted-weight switch is off. The adjusted basis works only if a reviewed policy enables it. Raw lentil input nutrition is distinct from household cooked katori nutrition. A protein shortfall is explicitly a review-only draft, rather than a completed diet plan or an automatic supplement prescription.

Existing guarded Owner settings storage now accepts only the three permitted protein stock categories. No new IPC channel, permission expansion, migration or change to payment receipt behavior was required. The existing production loader continues to require approved, hash-pinned clinical and food assets.

## Checks

| Check | Result |
|---|---|
| Targeted new tests | 8 passed, 0 failed |
| `npm test` | 430 passed, 0 failed; 87.17 s |
| `npm run lint` | Passed (three pre-existing UI warnings) |
| `npm run check:guards` | OK — 116 handlers (81 guarded, 35 unguarded) |
| `npm run build` | Passed |
| Normal Electron smoke | 47 screenshots, English/Hindi/Kannada |
| Proposed demo Electron smoke | 11 screenshots |
| Active English PDF smoke | 7 A4 pages |
| Proposed review PDF smoke | English, Hindi, Kannada; 7 A4 pages each, clearly marked DEMO DATA with proposed status |

The targeted tests cover experience-based defaults, 1.8 g/kg configured cap, women and fat-loss cases, safety screening, adjusted weight when explicitly enabled in a fixture, source-based meal limits, raw input provenance, exact protein gap, repeat determinism, demo-only isolation, stock suggestions, and strict approval/PDF refusal. The existing 500-profile synthetic property suite also passed.

## Real catalog benchmark

Twelve representative fixture profiles with the full 260-record source catalog used the actual worker entry point. Nine produced a full-fit 28-day plan, two produced a blocked-for-approval protein-gap review draft, and one experienced vegan profile with only two meals returned `CATALOG_TOO_SMALL`. Maximum validated generation time was 919 ms on this Linux machine. This is a bounded search benchmark, not an operator or clinical study.

## Remaining release prerequisites

- Dietitian review of experience bands, safety screening, BMI weight basis, portions, high-fibre tolerance, recovery and goal-specific applicability. In one beginner example the day had approximately 70 g fibre, illustrating the current catalog's legume-heavy coverage. Food variety and practical acceptability require review.
- Exact local ingredient identity, actual cooked yield and retention for dal, rajma/chole and additional staples. Paneer, roti, poha, idli/dosa, local soya chunks and related foods need exact sources or label/measurement. Do not silently substitute USDA generic foods. The proposed raw recipes do not provide a validated cooked serving or actual kitchen scale comparison.
- Validate real gym trainer workflow, Windows installer, scaling, keyboard usage, Hindi/Kannada translations and actual WhatsApp sharing. The operator timing trial remains unverified.
- Only after documented approval and pinned asset digests should the Owner decide on production activation. No clinical sign-off, real-member pilot, deployment or repository visibility change was performed.

[Screenshots and proposed PDF samples](diet-ui/protein-portions/README.md).
