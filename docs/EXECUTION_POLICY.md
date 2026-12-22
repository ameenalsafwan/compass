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


## Mandatory session completion gate

A successful CI run for one commit is a verification checkpoint, not an instruction to stop the work session.

- Do not end a session merely because a commit was created, a single feature slice was completed, or its CI passed.
- After the current batch passes all required checks, immediately select the next highest-value, independently actionable item from the approved backlog and continue implementation in the same session.
- Continue through multiple coherent batches where execution capacity permits. For each batch: inspect current state, implement the complete safe slice, add meaningful tests, update the backlog, commit without force, and wait for all required CI checks to finish before starting the next commit.
- If CI fails, fix the root cause and rerun it; do not treat a failed or pending check as completion.
- Stop only when a genuine external dependency, missing owner decision, permission boundary, unavailable execution capability, or hard session/tool limit prevents responsible progress. Record the exact blocker and the next concrete action in the repository backlog or execution log.
- Before ending, leave the repository in a coherent state, with no unverified claims and with the next task obvious from the backlog. Do not ask the owner to prompt continuation again.


## Visibility-independent development and batched environment verification

This is a standing execution rule approved by the project owner. It applies to every future COMPASS work session and must be followed without requiring the owner to repeat it.

1. **Keep development moving.** Do not let a GitHub repository visibility or permission check block work that is independent of that check. Continue implementation, refactoring, documentation, static analysis, unit tests, integration tests that can run locally, type checking, and other safe validation.
2. **Separate environment-dependent checks.** Maintain an explicit list of checks that genuinely depend on repository visibility or GitHub access. Defer only those checks, not the underlying development or all testing. Do not label a deferred check as passed or a feature as fully verified.
3. **Batch the deferred checks.** Group visibility-dependent checks into a dedicated verification phase. Prepare their prerequisites and test cases in advance, execute them together when the required visibility is available, record the actual results, fix failures, and rerun affected checks.
4. **Default to private.** Keep the repository Private during normal development. Change it to Public only when a specific, documented check cannot be performed otherwise, for the shortest practical period, then restore Private immediately after the check and verify the resulting visibility. Never change visibility merely for convenience or leave it Public by default.
5. **Respect the current state.** Before any visibility change, inspect the live repository setting and the exact requirement. Do not assume the repository is private or public based on an earlier chat or stale status note. Do not change visibility automatically when no specific need exists.
6. **Work in substantial independent batches.** When one task is blocked by an environment dependency, move to the highest-value independent backlog item instead of waiting. Keep batches coherent, tested, documented, and committed without overwriting concurrent work.
7. **Preserve quality gates.** This strategy is not permission to skip tests, weaken CI, reduce scope, or lower engineering quality. Run every available local and CI check at the appropriate point. Keep a visible deferred-check list and close it before declaring the affected work fully complete.
8. **Record and report accurately.** Update the backlog/status when checks are deferred or completed. Distinguish local verification, CI verification, and visibility-specific verification. Report the exact blocker and next action only when progress is genuinely blocked.

**Operational sequence:** inspect current repository state and backlog → implement the largest safe independent batch → run all available local checks → commit and verify CI → continue with the next independent batch → execute the consolidated visibility-dependent verification phase when necessary → restore and verify Private visibility.

The owner should not need to repeat this direction. Re-read and apply this section at the start of every work session.
