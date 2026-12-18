# Proposed rules

Only verified references appear. Conflicting IDs describe evidence that qualifies scope or points to different conclusions, not automatically contradictory results. Practice-based parameters are not evidence-derived. No runtime AI generates nutrients or portions.

| Rule ID | Plain statement | policy.json parameter | Supporting IDs | Conflicting / qualifying IDs | Basis | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | Version identifier is an operational choice. | version | — | — | practice-based | PROPOSED - needs dietitian approval |
| R-02 | All clinical settings await dietitian approval. | status | — | — | practice-based | PROPOSED - needs dietitian approval |
| R-03 | Approval remains empty until documented review. | approval | — | — | practice-based | PROPOSED - needs dietitian approval |
| R-04 | Use adult-only eligibility; age 19–65 is a conservative pilot band, not a validated range. | age | E-004, E-024 | — | practice-based | PROPOSED - needs dietitian approval |
| R-05 | Height range is an eligibility guard; its exact bounds lack validation. | heightCm | E-024 | — | practice-based | PROPOSED - needs dietitian approval |
| R-06 | Weight range is an eligibility guard; exact bounds lack validation. | weightKg | E-024 | — | practice-based | PROPOSED - needs dietitian approval |
| R-07 | Use referral guard rather than BMI as permission to diet; exact 18.5–34.9 band is unvalidated. | bmi | E-077, E-079 | — | practice-based | PROPOSED - needs dietitian approval |
| R-08 | Referral threshold of 30 is a pilot decision; Asian risk points do not establish this gate. | highBmi | E-077, E-079 | — | practice-based | PROPOSED - needs dietitian approval |
| R-09 | Keep adjusted weight disabled pending validation. | adjustedWeightEnabled | E-077, E-014 | — | practice-based | PROPOSED - needs dietitian approval |
| R-10 | 27.5 is a risk marker, not a validated reference weight for protein. | referenceBmi | E-077 | — | practice-based | PROPOSED - needs dietitian approval |
| R-11 | Mifflin coefficients derive from healthy adults; assess prediction error and Indian applicability. | equation | E-024, E-022 | E-023, E-028, E-094, E-095 | evidence-informed | PROPOSED - needs dietitian approval |
| R-12 | Sex-specific absolute floors require review; the library does not validate these numbers. | floor | E-005, E-078 | — | practice-based | PROPOSED - needs dietitian approval |
| R-13 | The 15% cap is a pilot choice. Absolute deficit and lean-mass risk vary; no validated body-fat-indexed deficit table. | deficitCap | E-005, E-007 | E-008 | practice-based | PROPOSED - needs dietitian approval |
| R-14 | 8% surplus cap is a proposed guard, without direct validation. | surplusCap | E-001, E-012 | — | practice-based | PROPOSED - needs dietitian approval |
| R-15 | 0% maintain/recomp, −10% fat-loss and +5% gain are operational choices; evidence does not set universal percentages. | goals | E-001, E-005, E-012 | E-007, E-008 | practice-based | PROPOSED - needs dietitian approval |
| R-16 | 5% tolerance is an implementation choice; no validated individual error band. | energyTolerance | E-012, E-022 | — | practice-based | PROPOSED - needs dietitian approval |
| R-17 | 10% tolerance is operational; breakpoint uncertainty is not a tolerance formula. | proteinTolerance | E-002, E-013 | — | practice-based | PROPOSED - needs dietitian approval |
| R-18 | No universal fat floor; 20% is practice-based, not evidence-derived. | fatFloor | E-049, E-050, E-056 | — | practice-based | PROPOSED - needs dietitian approval |
| R-19 | 9 kcal/g is a conventional conversion; these library records do not directly establish it. | fatKcalPerG | — | — | practice-based | PROPOSED - needs dietitian approval |
| R-20 | 25 g/day aligns with WHO adult naturally occurring fibre guidance; assess individual needs. | fibreG | E-048, E-051 | — | evidence-informed | PROPOSED - needs dietitian approval |
| R-21 | 1.4–1.8 and default 1.6 are informed by training reviews; deficit athlete results involve different populations and weight bases. | protein.training | E-002, E-013 | E-014, E-016, E-017, E-018 | evidence-informed | PROPOSED - needs dietitian approval |
| R-22 | 1.2–1.4 and default 1.3 are practice-based; no validated no-workout subgroup target here. | protein.rest | E-058, E-062 | — | practice-based | PROPOSED - needs dietitian approval |
| R-23 | 1/2/3 intensity points are practice-based, not evidence-derived. | loadPoints | E-029, E-030, E-086 | — | practice-based | PROPOSED - needs dietitian approval |
| R-24 | 0/239/479/720 boundaries lack Indian validation. | loadUpper | E-029, E-030 | — | practice-based | PROPOSED - needs dietitian approval |
| R-25 | All seated/mixed/active multipliers are practice-based, not evidence-derived; no Indian calibration. | activity | E-029, E-030 | E-023, E-094, E-095 | practice-based | PROPOSED - needs dietitian approval |
| R-26 | 30-day price freshness is an operational assumption. | priceDays | — | — | practice-based | PROPOSED - needs dietitian approval |
| R-27 | Default clock times are editable, not evidence-derived. Flexible timing is preferable. | mealTimes | E-015, E-040 | E-043, E-045 | practice-based | PROPOSED - needs dietitian approval |
| R-28 | 14-day validity is an unvalidated review interval. | screenDays | E-078, E-081, E-084 | — | practice-based | PROPOSED - needs dietitian approval |
| R-29 | 30-day prefill freshness is operational; logging should remain optional. | weightDays | E-038, E-041, E-047 | — | practice-based | PROPOSED - needs dietitian approval |
| R-30 | Refer for pregnancy, suspected eating disorder, kidney disease, clinically managed diabetes, undernutrition and low energy availability. Other flags, wording and screening performance need clinical review. | flags | E-004, E-078, E-081, E-082, E-083, E-084, E-085, E-096 | — | evidence-informed | PROPOSED - needs dietitian approval |
| R-31 | No validated weekly auto-adjustment algorithm. Review trends professionally; no automatic reductions. | weeklyTrendAdjustment | E-012, E-031, E-032, E-034, E-036 | — | practice-based | PROPOSED - needs dietitian approval |
