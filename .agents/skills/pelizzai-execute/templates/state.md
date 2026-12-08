# Task state — PelizzAI

> Cursor of the active task. Lives in `pelizzai/data/state.md` (repository or workspace root).
> Doctrine — who writes each field, the Delivery lifecycle (`delivered` → `done`), reconciliation,
> and history hygiene — lives in `pelizzai-execute` → references/state-cursor.md.
> Reference, don't duplicate: the fields live here, the process lives there.
> No active task = `slug: <none>`. `phase: blocked` = stuck, awaiting a human decision.

## Active task

- slug: <none>
- track: <feature | bug | tweak | refactor | infra | review>
- lane: <bounded | standard | exploratory>   # depth classified by the router, ratified at kickoff (high risk lands in `exploratory`; severity lives in `risk:`)
- phase: <brainstorm | plan | exec | review | delivered | done | abandoned | blocked>   # pelizzai-finish does NOT declare `done`: it seals `delivered` (content + destination executed); `done` is observed later against git; `abandoned` = archived without merge
- branch: <branch-name>
- base-ref: <exact ref used to create the branch, e.g. origin/main or refs/heads/trunk>
- base-sha: <full SHA resolved from base-ref before the first change>
- validated-head: <none | full SHA of the last content commit approved in the final validation>
- confirm: <none | observable condition to establish `done` — e.g. "base-ref contains validated-head (PR/branch integrated)" | "local delivery accepted by the user">
- destination: <none | the exact pelizzai-finish 2a choice: publish | publish + PR | keep local | discard/archive>
- kickoff: <pending | ratified YYYY-MM-DD>   # consolidated gate (plan content + isolation/mode/commits) ratified by the user
- isolation: <pending | branch | worktree>   # <pending> until ratification; never written as a silent default
- worktree-path: <none | path of the worktree, when isolation: worktree>
- execution-mode: <pending | team | subagents | inline>   # <pending> until ratification; offer only feasible modes; read-only review is independent
- commit-strategy: <pending | granular | squash-final>   # <pending> until ratification; squash-final only on the user's explicit request
- role-models: <pending | map below>   # model/effort per dispatched role, ratified at setup-gate step 4 (task-cycle §8); dispatches read THIS map — a pending/missing role after resumption means not ratified, ask again
  - implementer: <pending | n/a | model/effort>   # inline mode: the session executes, not asked
  - task-reviewer: <pending | n/a | model/effort>
  - final-reviewer: <pending | n/a | model/effort>   # final blind review, final validation dispatches, and the loop breaker (never below task-reviewer)
  - researcher: <pending | n/a | model/effort>
  - diagnoser: <pending | n/a | model/effort>
- effect: <read-only | write-local | external>
- risk: <low | medium | high>
- overlays: <none | comma-separated names>   # required cross-cutting skills, e.g. pelizzai-interface, pelizzai-security
- audience: <technical | layperson>
- spec: <pending | path of the spec | explicitly waived YYYY-MM-DD | not-applicable>
- plan: <pending | path of the plan in execution, e.g. pelizzai/plans/YYYY-MM-DD-<topic>.md>
- project: <none | path of this task's single Git repository>

## Progress

<!-- One line per task of the plan. A long report (QA, review, investigation, round decision)
     does NOT live here: write it to pelizzai/data/reports/<YYYY-MM-DD>-<slug>-<topic>.md (ignored)
     and leave only the link. Over ~60 lines? The harness proposes compacting once (advisory, never blocks).
     A lesson meant to outlive the task is marked `- lesson(evolve): <imperative>` —
     pelizzai-finish sweeps these at closeout (§1.6c); anything unmarked dies with the migration. -->

- T1 ✅ <sha|YYYY-MM-DD> — <note ≤1 line | → data/reports/<file>>
- review-rounds: <none | T<n>=<fix rounds so far>>   # written every fix round (task-cycle §5); the circuit breaker reads it here, never from memory; cleared on full approval
- next: <next concrete step>
- pending: <open items / doubts>
- lesson(evolve): <imperative worth promoting | none>

## History

<!-- Durable index of deliveries. On the `delivered` seal, the task's intact block migrates to
     pelizzai/data/history/<YYYY-MM-DD>-<slug>.md (or its -N variant) (VERSIONED), the cursor returns to the size of
     this template, and ONE line stays here — stamped with `done`/`abandoned` when observed. -->

- <YYYY-MM-DD> — state initialized (pelizzai-router / pelizzai-isolate / pelizzai-execute)
- <YYYY-MM-DD> <slug> — delivered [→ done | abandoned <YYYY-MM-DD>] — <outcome in ≤10 words> → data/history/<file>

_Last updated: <YYYY-MM-DD>_
