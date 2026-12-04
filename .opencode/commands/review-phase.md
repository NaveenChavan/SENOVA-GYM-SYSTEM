---
description: Read-only review of a finished phase (usage: /review-phase A1)
agent: plan
---
Review phase $ARGUMENTS read-only. Do NOT edit files. If you cannot run a command, say so and mark the result UNVERIFIED.

1. Run: git log --oneline fix/production-hardening..HEAD and git diff fix/production-hardening...HEAD --stat, then read the changed files.
2. Compare against the "Done when" criteria for phase $ARGUMENTS in docs/ARCHITECTURE.md and against every mandatory decision D-xx in section 3.
3. Run npm run lint and npm test and report the real results.
4. Run the grep self-checks from AGENTS.md.
5. For each "Done when" criterion give PASS / FAIL / UNVERIFIED with file:line evidence.
6. List: bugs, security or data-loss risks, missing tests, scope creep (changed files the phase does not need), and any claim in the commits or the agent's report that you could not confirm.
7. End with a verdict: MERGE or FIX FIRST (with a numbered fix list).
