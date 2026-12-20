# Protein and portion proposal — disposable demo evidence

The proposed clinical policy remains pending approval. These screenshots and PDF review samples use disposable fixture members, exact USDA source ingredients and the explicitly isolated demo policy.

| File | Verification |
|---|---|
| [demo-sidebar.png](demo-sidebar.png) | Direct Diet Plans navigation and demo context |
| [en-beginner-intake.png](en-beginner-intake.png) | Beginner experience tile |
| [en-experienced-intake.png](en-experienced-intake.png) | Experienced tile |
| [en-beginner-review.png](en-beginner-review.png) | Target, protein rate, daily fibre and actual meal protein |
| [en-ingredient-detail.png](en-ingredient-detail.png) | Exact sourced component quantities and raw/cooked basis |
| [en-protein-gap.png](en-protein-gap.png) | Under-target day shows a numeric gap and approval block |
| [en-gap-supplement.png](en-gap-supplement.png) | Optional plant protein category added; shortage remains |
| [hi-beginner-review.png](hi-beginner-review.png) | Hindi review |
| [hi-protein-gap.png](hi-protein-gap.png) | Hindi gap |
| [kn-beginner-review.png](kn-beginner-review.png) | Kannada review |
| [kn-protein-gap.png](kn-protein-gap.png) | Kannada gap |

Seven-page A4 PDF review samples: [English](demo-review-en.pdf), [Hindi](demo-review-hi.pdf), [Kannada](demo-review-kn.pdf). They retain the DEMO DATA and pending approval labels. The proposed demo cannot approve or export a real client PDF. Hindi and Kannada resources are pending native review.

Reproduce the UI evidence with
`node_modules/.bin/electron scripts/diet-ui-smoke.js docs/diet-ui/protein-portions --demo --proposed`.
For a new temporary review PDF, run `node_modules/.bin/electron scripts/diet-pdf-smoke.js /tmp/proposal-review.pdf en --proposed`.
