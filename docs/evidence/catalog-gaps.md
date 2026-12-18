# Catalog availability

The review-only FDC seed contains raw/prepared ingredients from USDA SR Legacy April 2018 and three explicitly weighed assemblies (plain dal-rice, chana salad and boiled egg-rice). Nutrients are sourced from exact FDC IDs. Recipe quantities describe this product's reproducible assemblies and do not claim regional household recipes. No automatic production activation; release.json remains off. Unknown allergens, cooking times, prices and raw-to-cooked yields are left unknown.

Omitted pending measurement and provenance: chapati/roti, poha, upma, idli, dosa, sambar, paneer curry, rajma masala, biryani, khichdi, regional dal tadka, and other preparations varying in water, oil and yield. Also missing reviewed katori gram measurements and regional prices. No IFCT, ICMR-NIN or INDB food content was imported. A food requiring unknown yield or retention must be excluded until reviewed.

Reproduce the seed from the official USDA SR Legacy JSON using scripts/import-fdc-catalog.js with backend/diet/seeds/fdc-selection.json; each nutrient field carries source ID and release provenance. Source: https://fdc.nal.usda.gov/download-datasets/. Permission status is tracked in data-licences.md.

Additional permission-reviewed data may be normalized using the offline adapter and the approved catalog manifest's sourceRights records (exact source, version, licence, offline commercial distribution grant and permission reference). Restricted source identity is refused even if a row claims CC0. An approved signed-off catalog bundle remains necessary for release.

Downloaded official SR Legacy JSON ZIP SHA-256: `0fe8ae486a2c8eb42cb96413f058deb51863a46c8fb8eeb4b1fb45006dd338ef`. The full dataset is intentionally outside the repository.
