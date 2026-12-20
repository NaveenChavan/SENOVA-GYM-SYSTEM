# Dietitian review questions

All choices remain proposed. Review the register and record approval against the exact policy release hash.

## Energy restriction and preservation of lean mass

Murphy and Koehler (2022), E-005, pooled resistance-training studies and modeled the relationship between energy deficit and lean-mass gains. Around 500 kcal/day was associated with absent lean-mass gains in their meta-regression. The authors recommend avoiding larger deficits when preserving lean mass is the goal. This is a study-level estimate with heterogeneous participants, not a personalized threshold, an absolute safety cutoff or a promise of muscle gain. [Source](https://pubmed.ncbi.nlm.nih.gov/34623696/).

**Illustration only** — arithmetic from the existing draft and Owner's practice; these are not prescriptions. Percentages multiply hypothetical estimated maintenance. The last column also represents the upper end of the Owner's 15–20% practice.

| Estimated maintenance kcal/day | Draft 10% nominal deficit | Draft 15% cap / Owner 15% | Owner 20% |
| ---: | ---: | ---: | ---: |
| 1,800 | 180 | 270 | 360 |
| 2,200 | 220 | 330 | 440 |
| 2,500 | 250 | 375 | 500 |
| 3,000 | 300 | 450 | 600 |
| 3,500 | 350 | 525 | 700 |

- Should lean-mass preservation trigger an individualized absolute-deficit review in addition to percentage review? For example, the draft cap can exceed the study's approximate estimate at high maintenance. Who signs off on the goal, floors, cap and tolerance by member?
- How should the gym handle reduced recovery or training performance, and when should it stop a plan and refer? Keep any automatic adjustment absent pending validation. No validated body-fat-indexed deficit table exists in this library (E-005, E-007, E-012).

## Protein targets and applicability

| Evidence or practice | Intake basis and context |
| --- | --- |
| Morton 2018 (E-002) | Breakpoint around 1.62 g/kg/day total body weight; wide uncertainty, mostly resistance-training trials outside intentional deficits. |
| Helms 2014 (E-014) | Proposed 2.3–3.1 g/kg fat-free mass/day for lean resistance-trained athletes restricting energy. Selected athlete literature; the denominator differs from total body weight. |
| Owner practice | 1.4–1.5 g/kg total body weight for beginner trainees. |
| Draft | Training 1.4–1.8, default 1.6; no-workout 1.2–1.4, default 1.3; adjusted basis remains off. |

- Should beginner goals, training history, energy restriction and protein quality influence the selected rate? How should no-workout intake and tolerance be reviewed?
- How should vegetarian/egg-eating clients meet protein adequacy through food without compulsory supplementation (E-058–E-064)? Is a specific fat-free mass or adjusted-weight approach appropriate at all, and how would it be validated? The Asian action point 27.5 does not justify a reference weight.

## Resting energy and practice-based settings

- Validate Mifflin–St Jeor against indirect calorimetry in representative Indian adults and gym cohorts. The library includes non-Indian derivation and validation (E-022–E-030, E-094, E-095). Should a professionally supplied measured-RMR override exist, with date, units, method, eligibility and review controls?
- The proposed absolute calorie floors, fat floor, activity multipliers, load points/tier boundaries and tolerance settings are practice-based, not evidence-derived. Who approves these, and what clinical and local validation is required?
- Weekly trend adjustments are practice-based, not evidence-derived. No validated weekly algorithm was identified (E-012, E-031, E-032, E-033, E-034, E-036). Should the review assess recovery, measurement noise, adherence, health and weight trend without automatically changing calories? Who owns escalation and any manual adjustment?

## Safety and consent

- Keep under-19 clients blocked. Confirm referral wording and escalation for pregnancy/lactation, suspected eating disorder, kidney disease, diabetes requiring clinical management, undernutrition and signs of low energy availability. A reported or uncertain finding should stop autonomous plan generation. Confirm screening freshness and additional clinical questions (E-004, E-078, E-081–E-085, E-096).
- Asian BMI action points 23 and 27.5 are risk markers; neither permits dieting (E-077, E-079). Review the draft BMI/height/weight band and referral threshold independently.
- Approve an eating-disorder safeguard for optional weight logging: permit opt-out, avoid streaks, punitive feedback and automatic restrictions, offer non-weight measures, and refer if warning signs appear. Avoid requiring weight tracking to receive support (E-038, E-041, E-047, E-081, E-084).
- Who confirms protocol wording, approving credentials, policy hash, review dates and record retention? No draft figures become clinical rules before this sign-off.

## Proposed experience tiers and per-meal acceptability limits (December 20)

These are draft operating choices for the proposed policy, pending dietitian approval. Existing `policy.json` values, energy floors, deficiency screening, adjusted-weight switch and release gate are unchanged. Training experience is separate from frequency. If there are no planned workouts, use the proposed no-training tier. Someone starting training with no prior experience belongs to the proposed beginner tier. A coach must still consider goal, training load, recovery, dietary preferences, health and the verified intake; the evidence library does not establish validated experience-specific thresholds or a separate universal requirement for women.

| Experience / current training | Proposed daily g/kg | Default g/kg |
|---|---:|---:|
| No planned training | 1.2–1.3 | 1.3 |
| Starting or under 1 year | 1.3–1.5 | 1.4 |
| 1–3 years | 1.5–1.6 | 1.5 |
| 3+ years | 1.6–1.8 | 1.6 |

- For illustration only, at 70 kg the beginner default is 98 g/day and experienced default is 112 g/day. The proposed product cap is 1.8 g/kg on the selected weight basis. An individualized dietitian exception is outside this workflow. E-002, E-013 and E-014 inform the discussion; these exact bands and the cap are practice-based.
- The 0.3–0.4 g/kg per-meal guide for three to five meals is practice-based and only ranks candidates. The current calorie, total protein, upper protein, fat floor and slot tolerances still control approval. Dietitian review should establish how to address variable meal sizes, recovery and high-fibre plans without unnecessary restriction.
- High BMI still requires referral while the adjusted-weight switch is off. Review the existing weight-basis proposal before changing it. Pregnancy/lactation, suspected eating disorder, kidney disease, diabetes requiring clinical assessment, undernutrition and low energy availability remain referral cases.
- For fat loss, retain the existing percentage deficit and floors pending review. Ask how to assess fatigue, menstrual health where relevant, strength changes and low energy availability across all clients. No automated deficit increases or sex-specific supplement doses.

| Proposed per-meal cap | Quantity and basis |
|---|---|
| Prepared dal / cooked legumes | 2 standard household portions, approximate (300 g for current cooked components) |
| Vegetables / sabzi | 2 standard household portions, approximate (300 g for current components) |
| Rice | 2 standard household portions, approximate (300 g cooked) |
| Roti | 4 pieces, exact preparation and piece weight still needed |
| Whole eggs | 4 large-egg equivalents, exact USDA portion weights on mapped items |
| Paneer | 150 g, exact label or measured recipe needed |
| Soya chunks | 50 g dry, exact product label needed |
| Curd / plain yogurt | 200 g, plain USDA yogurt is separately identified |
| Milk | 300 ml, USDA cup gram weights and standard US volume conversion for mapped entries |

The limits are acceptability proposals, not validated clinical safety limits. Category caps apply to the combined quantity of all ingredients in a meal, including mixed bowls. Source IDs and conversions are explicit in `policy-proposed.json`. Review typical Indian serving sizes and ingredient tolerance with measured preparations, particularly very high fibre examples. Traditional preparations without verified inputs or cooked yield remain outside generation.

If a bounded search cannot find a full-fit plan, an alternative may appear only when the remaining energy, fat, upper protein, exclusions and cap constraints pass. Any daily or meal protein shortfall blocks approval and client PDF. Trainer may select a relevant gym-stock category after checking product labels and allergens. This never adds unverified protein or generates a dose.
