# Indian vegetarian and egg catalog — review candidate

200 records are exact USDA SR Legacy (April 2018) nutrient records. Their exact descriptions, FDC IDs and CC0 provenance remain intact. Generic wheat flour, millet and yogurt retain their USDA names. The 100 g reference and weighed gram options are gram quantities, never measured katori sizes. Raw cooking ingredients, spices, oils and water are recipe inputs only. No IFCT, ICMR-NIN or INDB content is included.

## Needs label or measurement

| Ingredient or preparation | Missing requirement |
|---|---|
| Paneer (including low-fat or homemade) | Exact product label or measured recipe with sourced milk and actual yield |
| Soya chunks / textured soy product sold locally | Exact package label and preparation measurement |
| Chakki atta, multigrain atta, specific branded flours | Exact product label; generic USDA whole wheat flour is a distinct record |
| Bajra, ragi, flour blends, regional millets | Exact variety and processing label; generic millet is not a substitute |
| Poha, local flattened rice, puffed rice, local rice varieties | Exact product or label; USDA rice descriptions remain unchanged |
| Split and dehulled dal variants, urad dal, chana dal | Exact source for the specific form; whole pigeon pea or chickpea is not an equivalent |
| Jaggery / gur, palm jaggery | Exact label; granulated or brown sugar is not an equivalent |
| Dahi, chaas, lassi, regional milk products | Exact label or measured recipe; USDA yogurt and cultured buttermilk retain source names |
| Regional masala blends, chutneys, commercially prepared pickles | Exact labels and portions |
| Local branded protein foods, fortified products | Staff-entered label |
| Katori sizes, cooked batch yields, edible fractions, retention, regional prices | Actual recorded values and applicable review |

The template from `node scripts/export-measurement-sheet.js measurements.csv` lists 60 dishes awaiting Owner measurement, including roti, dal tadka, paneer sabzi, idli, dosa, poha, egg bhurji and omelette. All measurement fields start blank. The earlier example dal-rice, chana salad and egg-rice assemblies have also been removed from the new seed pending real measurement.

## Recording workflow

Duplicate dish rows for each weighed ingredient in the same batch. Repeat the batch metadata on every row. Enter exact catalog IDs in the ingredient column. Enter raw grams for raw inputs or prepared grams for cooked inputs; oil and ghee use the separate oil column. Include measured water as its own exact sourced ingredient. Record actual cooked batch grams, serving name and weighed serving grams, cook, ISO date, cooking method, edible fraction and five explicit retention factors. Never infer retention or household measures. Optional meal slots use semicolon-separated breakfast, lunch, dinner or snack. Remove unused blank dish rows before import; incomplete entries are rejected. To import: `node scripts/import-measured-recipes.js filled.csv candidate.json [source-catalog.json]`. The resulting candidate is computed with exact nutrient arithmetic and remains pending catalog review. In-app staff entries are consent-scoped and available for manual plans; edits create a new record. Production catalog activation still requires an approved bundle.

## Reproducibility and limits

Source: https://fdc.nal.usda.gov/download-datasets/
Archive SHA-256: `0fe8ae486a2c8eb42cb96413f058deb51863a46c8fb8eeb4b1fb45006dd338ef`.
Rebuild using `scripts/import-fdc-catalog.js` with the official SR Legacy JSON and `backend/diet/seeds/fdc-selection.json`. No runtime downloads. The production feature flag and all clinical values remain untouched. A small or restricted meal pool can fail generation until more balanced measured dishes are approved. Exact nutrient data alone cannot establish a cooked dish yield or suitable complete meal.

The selection has 101 directly selectable weighed food records and 99 recipe-only ingredients. A three-meal, 28-day review profile (30 years, 70 kg, 175 cm, seated, maintenance) returned `CATALOG_TOO_SMALL` for vegetarian, egg-eating and vegan diets with the seed alone. This is a catalog coverage gap awaiting measured balanced dishes. The deterministic scheduler's three-day slot repeat window was exercised with sufficient sourced-shape synthetic fixtures.

## SENOVA standard recipe catalog (pending approval)

The 60 standard dishes in `backend/diet/seeds/standard-recipes.json` assemble exact cooked or ready-to-eat USDA components. Quantities are SENOVA recipe definitions, not observations of household recipes. The standard katori convention is 150 g; household portions are approximate. No cooking yield or retention is inferred because the components are assembled without further cooking. The builder computes exact totals, records the source IDs and emits a review manifest for the 260-row packaged candidate. Every standard dish carries **Standard recipe, approximate**. Actual roti, dosa, poha, paneer, and other preparations without defensible exact prepared components remain unavailable pending usable data. Existing owner-measured recipes are preserved as a distinct advanced data-entry workflow.

The 60 standard dishes successfully produced deterministic 28-day rotations for the previously tested representative adult vegetarian, vegan, and egg-eating maintenance profiles. This is software coverage, not dietitian approval.

## Raw dal review candidates

The proposed raw recipe input definitions are in `backend/diet/seeds/proposed-raw-recipes.json`. They are deliberately excluded from the generation bundle. The 35 g input and 5 g oil are proposed recipe quantities, not household observations. Exact SR Legacy IDs are FDC 174284 (pink/red lentils, raw), 172436 (whole mature pigeon peas, raw) and 171410 (peanut oil). The raw-input protein estimates are 8.365 g and 7.595 g respectively, before any cooking/retention assessment. Oil has zero protein in its exact source record. The intended 150 ml household serving has unknown cooked gram yield and retention. No boiled-lentil protein value is used as a proxy for a household dal serving.

Egg pieces are supported only for exact FDC portions. FDC 173424 and 172186 each provide 50 g per large cooked whole egg in the SR Legacy source. Milk conversions use the exact source record's cup gram weight and 236.5882365 ml per US cup. The source-release archive checksum remains the recorded SR Legacy checksum. Roti, paneer, local soya chunks and other unavailable foods still need exact product identity, source and preparation data before automatic selection.


## December 20 regional candidate

The earlier catalog remains available for historical review. The new bundle adds 32 exact USDA source rows (13 FNDDS survey, 18 branded and one SR Legacy fried tofu) and 67 SENOVA standard plates. Total candidate: 359 rows, including 127 recipe/plate combinations. Source portions from additional SR Legacy ingredients are recorded in the same bundle. Reference food weights are source-specific; plate component weights are product recipe definitions.

| Dish or ingredient | Exact source and reference portion | Scope |
| --- | --- | --- |
| Roti | FDC 2707713, medium 7-inch, 40 g | USDA model based on commercially prepared frozen whole-wheat roti |
| Dal | FDC 2707427, cup 240 g | Thick lentil and ghee survey model; commercial Patel's dal tadka is separately labeled FDC 2031587 |
| Sambar | FDC 2707430, cup 248 g; Jyoti FDC 2030171 | Survey generic lentil variant and separate exact labeled toor-dal sambar |
| Plain dosa | FDC 2708347, medium 80 g | Generic survey lentil/rice crepe; branded masala dosa separately FDC 2396366 |
| Upma | FDC 2709128, cup cooked 170 g | Survey semolina-style source uses Cream of Wheat |
| Paneer | Deep FDC 2053888, Gopi FDC 2429587 | Exact labeled products; generic paneer nutrition and homemade yield remain unknown |
| Rajma and chole | FDC 2429412, 1909503 and 2433588 | Exact named branded products |
| Paratha, naan, biryani | FDC 2707715, 2707613, 2708985 | Specific survey preparation models; Haldiram aloo paratha is separately labeled FDC 484211 |
| Palak paneer and matar paneer | FDC 2068596, 2030168 | Exact named branded products; paneer component grams unknown |
| Dahi | FDC 2063952, 2063954 | Exact named product labels |

Verify as-sold label and the preparation before using brand-specific estimates. The USDA [FNDDS documentation](https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/fndds/2021_2023_FNDDS_Doc.pdf) explains survey representative recipes and portion weights; these do not establish actual local cooking yield.

Nine records are reference-only or dry ingredient-only: survey idli (split peas), survey paneer (milk/vinegar model), survey palak paneer (cottage cheese), survey filled dosa (pakora), conflicting Waah dal tadka label, and dry thick poha, idli mix, dosa mix and upma mix. Fresh local idli, cooked poha, local atta variants, soya chunks, home-prepared paneer, Karnataka-style ragi mudde and other regional preparations still require a matching source or local measured recipe. Source-specific prepared options above do not silently substitute for those preparations. Unknown yields are excluded from generation.
