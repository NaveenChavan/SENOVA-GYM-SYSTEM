# Draft policy versus evidence

Every value remains pending dietitian approval. Existing scalar, array and object values were preserved. Two additional mandatory safety questions (undernutrition and low energy availability) are enforced at the engine boundary; plans predating them require review and a new eligible draft before client export. Evidence-supported general principles do not validate exact software thresholds.

| Parameter | Current value | Evidence match | Basis | Evidence IDs | Review rationale |
| --- | --- | --- | --- | --- | --- |
| version | "pilot.v1" | not supported by this library | practice-based | — | Version identifier is an operational choice. |
| status | "pending dietitian approval" | not supported by this library | practice-based | — | All clinical settings await dietitian approval. |
| approval | null | not supported by this library | practice-based | — | Approval remains empty until documented review. |
| age | [19, 65] | partly supported | practice-based | E-004, E-024 | Use adult-only eligibility; age 19–65 is a conservative pilot band, not a validated range. |
| heightCm | [140, 210] | not supported by this library | practice-based | E-024 | Height range is an eligibility guard; its exact bounds lack validation. |
| weightKg | [45, 140] | not supported by this library | practice-based | E-024 | Weight range is an eligibility guard; exact bounds lack validation. |
| bmi | [18.5, 34.9] | partly supported | practice-based | E-077, E-079 | Use referral guard rather than BMI as permission to diet; exact 18.5–34.9 band is unvalidated. |
| highBmi | 30 | not supported by this library | practice-based | E-077, E-079 | Referral threshold of 30 is a pilot decision; Asian risk points do not establish this gate. |
| adjustedWeightEnabled | false | not supported by this library | practice-based | E-077, E-014 | Keep adjusted weight disabled pending validation. |
| referenceBmi | 27.5 | not supported by this library | practice-based | E-077 | 27.5 is a risk marker, not a validated reference weight for protein. |
| equation | {"kg": 10, "cm": 6.25, "years": -5, "offset": {"male": 5, "female": -161}} | partly supported | evidence-informed | E-024, E-022, E-023, E-028, E-094, E-095 | Mifflin coefficients derive from healthy adults; assess prediction error and Indian applicability. |
| floor | {"female": 1300, "male": 1600} | not supported by this library | practice-based | E-005, E-078 | Sex-specific absolute floors require review; the library does not validate these numbers. |
| deficitCap | 0.15 | not supported by this library | practice-based | E-005, E-007, E-008 | The 15% cap is a pilot choice. Absolute deficit and lean-mass risk vary; no validated body-fat-indexed deficit table. |
| surplusCap | 0.08 | not supported by this library | practice-based | E-001, E-012 | 8% surplus cap is a proposed guard, without direct validation. |
| goals | {"maintain": 0, "fat_loss": -0.1, "gain": 0.05, "recomposition": 0} | not supported by this library | practice-based | E-001, E-005, E-012, E-007, E-008 | 0% maintain/recomp, −10% fat-loss and +5% gain are operational choices; evidence does not set universal percentages. |
| energyTolerance | 0.05 | not supported by this library | practice-based | E-012, E-022 | 5% tolerance is an implementation choice; no validated individual error band. |
| proteinTolerance | 0.1 | not supported by this library | practice-based | E-002, E-013 | 10% tolerance is operational; breakpoint uncertainty is not a tolerance formula. |
| fatFloor | 0.2 | not supported by this library | practice-based | E-049, E-050, E-056 | No universal fat floor; 20% is practice-based, not evidence-derived. |
| fatKcalPerG | 9 | not supported by this library | practice-based | — | 9 kcal/g is a conventional conversion; these library records do not directly establish it. |
| fibreG | 25 | supported | evidence-informed | E-048, E-051 | 25 g/day aligns with WHO adult naturally occurring fibre guidance; assess individual needs. |
| protein.training | [1.4, 1.6, 1.8] | partly supported | evidence-informed | E-002, E-013, E-014, E-016, E-017, E-018 | 1.4–1.8 and default 1.6 are informed by training reviews; deficit athlete results involve different populations and weight bases. |
| protein.rest | [1.2, 1.3, 1.4] | not supported by this library | practice-based | E-058, E-062 | 1.2–1.4 and default 1.3 are practice-based; no validated no-workout subgroup target here. |
| loadPoints | {"light": 1, "moderate": 2, "vigorous": 3} | not supported by this library | practice-based | E-029, E-030, E-086 | 1/2/3 intensity points are practice-based, not evidence-derived. |
| loadUpper | [0, 239, 479, 720] | not supported by this library | practice-based | E-029, E-030 | 0/239/479/720 boundaries lack Indian validation. |
| activity | {"seated": [1.2, 1.25, 1.35, 1.45], "mixed": [1.35, 1.4, 1.5, 1.6], "active": [1.5, 1.55, 1.65, 1.75]} | not supported by this library | practice-based | E-029, E-030, E-023, E-094, E-095 | All seated/mixed/active multipliers are practice-based, not evidence-derived; no Indian calibration. |
| priceDays | 30 | not supported by this library | practice-based | — | 30-day price freshness is an operational assumption. |
| mealTimes | ["08:00", "13:00", "19:00"] | not supported by this library | practice-based | E-015, E-040, E-043, E-045 | Default clock times are editable, not evidence-derived. Flexible timing is preferable. |
| screenDays | 14 | not supported by this library | practice-based | E-078, E-081, E-084 | 14-day validity is an unvalidated review interval. |
| weightDays | 30 | not supported by this library | practice-based | E-038, E-041, E-047 | 30-day prefill freshness is operational; logging should remain optional. |
| flags | ["diabetes", "kidney", "liver", "cardiovascular", "thyroid", "pregnancy_lactation", "eating_disorder", "medication", "severe_allergy", "weight_change", "clinical_diet"] | partly supported | evidence-informed | E-004, E-078, E-081, E-082, E-083, E-084, E-085, E-096 | Refer for pregnancy, suspected eating disorder, kidney disease, clinically managed diabetes, undernutrition and low energy availability. Other flags, wording and screening performance need clinical review. |
| weeklyTrendAdjustment | Absent; no automatic adjustment | not supported by this library | practice-based | E-012, E-031, E-032, E-034, E-036 | No validated weekly auto-adjustment algorithm. Review trends professionally; no automatic reductions. |
