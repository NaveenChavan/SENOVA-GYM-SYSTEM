# Diet Plans screenshots and Windows handoff

Captured with Electron in an isolated Linux renderer harness connected to actual Diet Plans domain operations and a disposable synthetic SQLite database. IPC authorization and race cases are exercised separately in the app test suite. The standalone harness is excluded from the production entry point.

| Screenshot | Screen |
| --- | --- |
| 01-empty.png | Member selection |
| 02-consent.png | Consent |
| 03-intake.png | Profile step |
| 04-screening.png | Safety step |
| 05-preferences.png | Meal preferences and training |
| 06-empty-plan.png | Empty draft |
| 07-day.png | Day and meal cards |
| 08-week.png | Week overview |
| 09-rotation.png | Full 28-day overview |
| 10-swap.png | Swap options |
| 11-progress.png | Optional tracking |
| 12-supplements.png | Trainer supplement selection |
| 13-catalog.png | Packaged label catalog |
| 14-dark.png | Dark theme |
| 15-read-only.png | Read-only state |
| 16-locked.png | Locked session |
| 17-recipe-builder.png | Recipe builder |
| 18-validation-error.png | Invalid input feedback |
| 19-finalized.png | Finalized review and PDF action |

Run `npm test`, `npm run lint`, `npm run check:guards`, `npm run build`, then `node_modules/.bin/electron scripts/diet-ui-smoke.js docs/diet-ui` in the repository. Generate client samples at new file paths using `node_modules/.bin/electron scripts/diet-pdf-smoke.js /tmp/diet-en.pdf en` and an equivalent `hi` invocation.

## Hari — Windows acceptance

1. Use a disposable Windows test profile with the synthetic dev flag and test records only. Verify application navigation, consent and all three wizard steps at 100%, 125% and 150% Windows scaling, light/dark and keyboard-only navigation. Production availability remains disabled.
2. Create 1–6 meal slots, generate twice, compare schedules at identical input/catalog versions. Check training/rest preferences, swap validation, exclusions, cooking-time, budget and no-fit messages. Test a small catalog's variety refusal and a representative reviewed catalog's search capacity.
3. Exercise Staff drafting, labels, recipes, supplement text and progress; Owner label nutrients, finalizing, PDF export, consent withdrawal, privacy export and erase. Try expired licence, idle lock, kiosk, child frame and a restore during export.
4. Print English and Hindi 28-day reports on A4; check Devanagari fallback (Nirmala UI), wrapping, shopping quantities, preparation basis, and source IDs. The sample is seven pages; unusually long six-slot plans may need more pages.
5. Verify migration 015 to 016, encrypted backup round trip, ordinary deletion and privacy erasure, and that a packaged production build ignores synthetic flags.
6. Confirm an approved catalog and policy before the Owner enables the release manifest. No clinical sign-off was performed in this task.

Rendered synthetic client samples: [English PDF](client-sample-en.pdf), [Hindi-heading PDF](client-sample-hi.pdf). Both are seven A4 pages in the Linux smoke run. Catalog labels, citation names and some technical estimate wording retain their source English. They do not constitute client nutrition recommendations.
