---
description: Read-only plan for one SENOVA phase (usage: /plan-phase A1)
agent: plan
---
Plan phase $ARGUMENTS from docs/ARCHITECTURE.md. Do NOT edit any file.

1. Read AGENTS.md, docs/ARCHITECTURE.md sections 0, 3, 5, 6 and the section for phase $ARGUMENTS in section 10, plus every section it references.
2. Read every existing file the phase will touch (main.js, backend/*, shared/*, src/components/* as relevant). Do not guess what they contain.
3. Output:
   a. Goal in your own words (max 5 lines)
   b. "Done when" criteria as a numbered checklist
   c. Task list T1..Tn, each with: files to change, new tests, which D-xx decisions apply
   d. Risks and unknowns, and questions for the owner (schema changes not described, new dependencies, anything destructive)
   e. Order of commits
4. Stop and wait for the owner's approval. Do not start implementing.
