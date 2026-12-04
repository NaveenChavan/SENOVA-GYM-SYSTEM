---
description: Execute exactly one SENOVA phase (usage: /phase A1)
agent: build
---
You are executing phase $ARGUMENTS of docs/ARCHITECTURE.md. Follow AGENTS.md strictly.

1. Re-read docs/ARCHITECTURE.md sections 0, 3, 5, 6 and the section for phase $ARGUMENTS in section 10. Read every file you will change before changing it.
2. Make sure you are on branch phase/$ARGUMENTS-<short-slug>, created from fix/production-hardening. If the working tree is dirty or you are on another branch, STOP and ask.
3. Before any edit, post: your restatement of the goal, the "Done when" checklist, files you will change, unknowns. If the owner approved a plan earlier in this session, follow that plan.
4. Work task by task. Pure logic: failing test first, then implementation. One commit per task: "$ARGUMENTS-T<n>: summary".
5. Run npm run lint, npm test, npm run build and paste the real output tails.
6. Run the self-check commands from AGENTS.md and fix findings.
7. Finish with the final report in the exact format from AGENTS.md. Anything you did not run is NOT VERIFIED.

Do not start any other phase. If blocked or unsure, stop and ask.
