# Project Execution Policy

This file records the project owner's standing execution instructions. Read it before every work session and follow it unless the owner explicitly changes it.

## Owner's standing direction

- Continue the original COMPASS project plan through completion, regardless of how long it takes.
- Prioritize excellent engineering, editorial quality, visual quality, accessibility, security, and verified behavior over speed or superficial progress.
- Do not reduce the project to an MVP, silently drop planned capabilities, or replace the original scope with a smaller one to finish sooner.
- The owner has delegated implementation discretion: proceed autonomously, make sound non-destructive engineering decisions, and do not repeatedly ask for permission or routine clarifications.
- Make the largest responsible amount of concrete, verifiable progress in each work session. Avoid stopping after trivial edits, status summaries, or unnecessary narration.
- Do not ask the owner to repeat information already available in the repository or current project context.
- Do not send repeated chat messages asking the owner to say “continue”. This file is the durable instruction; resume from the actual repository state and backlog.
- Report only material outcomes, blockers, and decisions that genuinely require owner input. Never claim work, tests, deployments, or capabilities that have not actually been completed and verified.

## Required working method

1. Start by reading this policy, the implementation backlog, the product specification, and the relevant current source files. Inspect the current `main` HEAD and recent CI state before editing.
2. Work in coherent, meaningful batches. Prefer completing a feature slice end-to-end (implementation, permissions, validation, tests, documentation) over accumulating cosmetic or isolated changes.
3. Preserve all accepted product decisions and the original plan. Where requirements are genuinely unresolved, record the uncertainty and avoid inventing a product decision.
4. Protect security boundaries. In particular, do not broaden a role's collection-level access when field-level or hook-level controls are needed. Add negative tests for unauthorized actions as well as positive tests for permitted workflows.
5. After each batch, run the repository's CI and inspect the actual results. Do not start another commit until the prior batch's required checks have completed. Fix failures at their cause and rerun checks.
6. Never use force pushes or overwrite concurrent work. Read the latest branch and file SHAs and use an expected-SHA update.
7. Keep changes focused and avoid over-engineering, speculative abstractions, and documentation that does not help implementation or operations.
8. Do not create preview deployments or deploy to production without an explicitly selected hosting provider, valid configuration, and the required owner authorization.
9. Do not claim local tests were run when no local checkout/runtime was available. Distinguish CI-verified behavior from code inspection.
10. Continue from the latest real state in GitHub, not from a stale chat summary. Update the backlog when a meaningful item is completed or its status changes.

## Definition of meaningful progress

A task is not complete merely because files or UI controls exist. Completion requires:
- the intended user workflow to work end-to-end;
- role and data access boundaries to be enforced server-side;
- meaningful positive and negative automated tests;
- type checking and production build to pass;
- relevant accessibility, localization, and responsive behavior to be checked;
- operational implications and failure states to be addressed;
- the backlog and documentation to reflect the verified state.

## Communication

The owner prefers implementation over repeated progress narration. Keep chat updates concise and factual. Do not repeat these standing instructions in chat; this file is their canonical record.
