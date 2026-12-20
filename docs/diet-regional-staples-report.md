# Regional Diet Plans implementation audit

## Plan and challenges

1. Start with the prior SR Legacy catalog and nutrition policy, then find openly licensed exact records for regional staples. Challenge: a food name alone does not establish identity, yield or permission. Use only USDA CC0 releases, exact record descriptions and source portions; keep mismatched variants and dry mixes as reference/ingredient entries.
2. Build ready-to-eat plates from these records and run the existing exact deterministic engine. Challenge: larger portions of legumes can make the diet impractical, and branded foods have market- and recipe-specific data. Add balanced source-specific plates, rank toward the existing fibre guidance, display exact component estimates, and flag both low and high estimates. Retain the protein gap/approval gate, portion caps, exclusions and all hard stops.
3. Provide a general adult fitness release path with Owner review. Challenge: research papers support some broad guidance but do not validate all product parameters. Preserve both current clinical policy files, label the new candidate pending Owner review, record the exact content hashes and actual reviewer/date, and leave production disabled. Professional endorsement may use the original review path.

## Source verification

- [USDA FoodData Central](https://fdc.nal.usda.gov/) and [data downloads](https://fdc.nal.usda.gov/download-datasets/): CC0 releases, exact FDC IDs, portions, nutrient units, survey inputs, and branded ingredients. The checked-in source extracts and selection carry the three source archive SHA-256 hashes. Offline rebuild: `node scripts/build-regional-catalog.js NEW_OUTPUT_PATH`.
- [FNDDS 2021–2023 documentation](https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/fndds/2021_2023_FNDDS_Doc.pdf): survey estimates and modeled recipes. Many traditional local recipes need separate local measured data.
- [WHO carbohydrate guidance (2023)](https://www.who.int/publications/i/item/9789240073593) and [Reynolds et al. (2019)](https://pubmed.ncbi.nlm.nih.gov/30638909/), E-048/E-051: at least 25 g naturally occurring fibre for adults; data are sparse at higher levels. 40 g total estimated fibre is a review marker, not a safety threshold. The low marker is also informational. Total and natural fibre are distinct.
- [Morton et al. (2018)](https://pubmed.ncbi.nlm.nih.gov/28698222/) and [Murphy and Koehler (2022)](https://pubmed.ncbi.nlm.nih.gov/34623696/): evidence for resistance-training protein and energy-deficit effects, with population and study limitations. The previous experience-specific targets and deficit cap continue as draft practice-based values.

## Catalog

359 records = 200 original exact ingredients, 60 original SENOVA standard dishes, 32 additional exact source records and 67 regional standard plates. Nine new records are reference/dry-only; every generated regional plate uses known edible component weights. See [catalog gaps](evidence/catalog-gaps.md). No prohibited Indian datasets, synthetic foods, or online calls at runtime.

## Practical test profiles

Same simulated intake, dates and engine constraints except candidate catalog and fibre ranking. All ranges are total estimated fibre in g/day. Full means the deterministic energy/protein/portion constraints passed. It does not certify clinical suitability.

| Profile | Prior candidate fibre | Regional fibre | Outcome | Regional meals |
| --- | ---: | ---: | --- | ---: |
| Male, beginner vegetarian, maintenance, 3 meals | 69.4–83.2 | 25.0–45.9 | Full | 84/84 |
| Female, beginner vegetarian, fat loss, 3 meals | 55.6–69.2 | 15.7–28.0 | Full, fibre review advised | 84/84 |
| Male, intermediate egg-eating, gain, 4 meals | 80.8–96.9 | 20.9–67.8 | Full, fibre review advised | 84/112 |
| Male, experienced vegan, maintenance, 3 meals | 84.8–93.1 | 33.0–84.8 | Prior gap, regional full | 55/84 |
| Female, experienced vegan, gain, 3 meals | 77.8–82.5 | 39.7–82.5 | Full, fibre review advised | 38/84 |
| Male, experienced vegan, maintenance, 2 meals | No fit | 22.6–28.9 | Protein gap; approval blocked | 56/56 |
| Male, beginner vegetarian, avoids milk and soy, 4 meals | 79.0–80.8 | 70.0–82.3 | Full, high fibre review advised | 17/112 |

The current catalog can still produce high estimated fibre on constrained vegan profiles. Better local protein component records and real-gym usability checks remain valuable. No synthetic substitute or arbitrary clinical target changes were made to achieve a full plan.

## Release and review

Owner review command: `node scripts/prepare-diet-general-release.js --review`. Record only actual review using the exact hashes. Release remains disabled until explicitly enabled in a reviewed release. No fabricated approval or dietitian certification. Per-member plan approvals and export checks are unchanged; Hindi/Kannada resources containing new text are marked machine and require the existing translation override before export.

## Checks and evidence

Six regional regression tests include source identity/portion, deterministic rebuild, reference rejection, exact owner review hashes, deterministic generation and the real service's review/approval/export/consent route on a disposable database. Screenshots in [diet-ui/regional-staples](diet-ui/regional-staples/) are demo data. Linux Electron PDF and UI smoke exercise real source data; Windows packaged application, actual gym data, independent dietitian review and local household yields have not been verified.

- Regional Electron smoke: 6 screenshots (demo sidebar, intake, ingredient details, English/Hindi/Kannada plan views).
- Existing Electron smoke: 45 screenshots across the three languages.
- Regional and existing English PDF checks: seven A4 pages each. The checked regional demo is [regional-preview.pdf](diet-ui/regional-staples/regional-preview.pdf).
- Lint completed with three existing unrelated React warnings; guards reported 116 IPC handlers (81 guarded and 35 unguarded). Production frontend build completed.
- The guard scan matched an explanatory comment in ConfirmDialog and the existing privacy erasure payment-name update; neither file was edited.
- Final regression suite: 436 tests passed, 0 failed.

## Subsequent activation

On December 20, 2026, the Owner expressly authorized activation after receiving this report. The new activation branch contains the hash-pinned approved bundles and an enabled manifest. Original candidate policy files remain unchanged. See the [activation record](diet-plans-spec.md#activation-record--2026-12-20).

Activated release validation (disposable member database): 438 tests passed, zero failed; lint, IPC guards and frontend build passed. Electron UI exercised the released catalog, actual generation worker, plan approval and export request. Electron also generated a seven-page approved test-member PDF through the production asset loader. [Screenshot](diet-ui/live-activation/en-approved-plan.png) and [test PDF](diet-ui/live-activation/approved-test-member.pdf). Existing lint warnings and Windows installation on a physical PC remain separate from these checks.
