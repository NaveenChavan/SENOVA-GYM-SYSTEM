# Fast Intake UI captures

Screenshots use an isolated temporary database with review-only member names and the real sourced standard-recipe catalog. The production feature remains disabled.

Each of the three language prefixes (`en-`, `hi-`, `kn-`) has the same 21 capture states:

| Prefix suffix | Screen |
|---|---|
| 01-empty | Member selection |
| 02-consent | Consent |
| 03-intake | Single-page intake |
| 03a-hard-stop | Immediate referral |
| 04–11-quiz-* | Eight preference questions |
| 12-review | Generated plan and approval |
| 12a-swap-drawer | Slot swap options |
| 13-approved | Approved plan |
| 14–17-checkin-* | Weight, hunger, energy and suggestion |
| 18-batch | Member action queue |
| 19-read-only | Read-only state |

The three `*-demo-banner.png` files show the visible banner in isolated demo mode. The demo smoke checked the banner on every captured state.

Re-run the screenshots with the installed Electron executable:
`node_modules/.bin/electron scripts/diet-ui-smoke.js docs/diet-ui/fast-intake`.

For an interactive isolated demonstration:
`node_modules/.bin/electron scripts/diet-ui-smoke.js /tmp/senova-diet-demo --demo --interactive`.
The demo uses a disposable database, cannot approve or export client plans, and does not open the gym database.

The **Generate Diet Plan** item is directly below Members in the Daily sidebar group. In the demo, open it or select a member from the Members page; the intake landing also provides clickable member cards. The production feature remains off, so the real workspace opens its preview while the isolated demo runs the intake workflow. [Sidebar capture](demo-sidebar.png).

### Latest simplified flow

The Owner replaced the separate quiz screens with a single **General Diet Plan** form. The earlier screenshots document the previous workflow. Current captures: [one intake form](../general-diet-plan/single-form.png), [optional food exclusions](../general-diet-plan/no-food-exclusions.png), [multi-select supplements](../general-diet-plan/supplement-options.png) and [edit supplements in the plan](../general-diet-plan/edit-supplements.png).
