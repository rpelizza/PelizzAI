---
name: pelizzai-execute
description: "Implement an approved plan. Use for 'execute the plan', 'implement this plan', 'go ahead and code it', 'run the tasks' once a plan exists and is approved. Not for writing the plan — that is pelizzai-plan."
---

# PelizzAI Execute

## Goal

Execute an approved plan with **per-task discipline**: each task gets the test/validation
strategy suited to its artifact, passes the spec + quality lenses in one review whose depth follows the task's risk, and only then is
consolidated. At the end, overlays that may write run before the content is sealed by
review, suite, and checklist. The skill keeps resumable state and prevents integrating content
different from what was validated.

**Announce on start**, in the conversation's language: that you are using the PelizzAI Execute skill to execute the plan, task by task.

<TEAM-MEMBER-STOP>
If you are a **member** (teammate/subagent) in charge of **one task**, implement only yours:
follow the declared test strategy, the domain skills, and the cross-cutting skills/overlays
pasted into the briefing; respect `pelizzai-preferences` and return `DONE`, `DONE_WITH_CONCERNS`,
`BLOCKED`, or `NEEDS_CONTEXT`. A decision that is not in the briefing/plan/spec is **not yours to
fill**: name the gap and return `NEEDS_CONTEXT`. Do not orchestrate or commit. See
`references/task-cycle.md`.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP; this block is the same rule under its own marker): open no gate and no policy recaps; escalate to the coordinator whatever requires a decision.
</TEAM-MEMBER-STOP>

---

## Core principle

> Execute only the approved plan, with human gates at the **edges** (post-plan setup, destination,
> completion) and autonomy **between the tasks**: a mechanical step already covered by the
> spec/plan asks no permission — don't stop to ask "should I continue?" at every task. The
> autonomy is of execution, never of decision: a material gap in requirements, scope, UX,
> architecture, data, security, cost, or acceptance stops the work and goes to the human via
> `pelizzai-interview`, never to a default. No task is consolidated without evidence and review.

---

## Sequential post-plan setup gate (runs before Task 1)

This gate always runs, because executing with a setup the user has not ratified reopens decisions
that belong to them. With the plan approved and **before any product write**, it ratifies the HOW
(the WHAT was approved at the previous edge) **one decision per turn**, in this order — each with
real options, the recommended one with a one-line why, a single question, and a wait:

```text
0. Technical decisions of the plan — what was already ratified is a one-line recap; any decision
   without a recorded origin becomes a question with 2–3 options, never a list item to rubber-stamp.
1. Isolation (branch | worktree), only after 0.
2. Execution mode — only options proven feasible by the capability check, only after 1.
3. Commits (granular | squash-final), only after 2.
4. Model and effort per dispatched role, one question per role, only after 3 (task-cycle §8).
```

Invariants of the gate:

- The normal case is that the task branch already exists (`pelizzai-isolate` created it before the
  spec/plan and recorded `base-ref`/`base-sha`); an external plan (PRD/issues) that arrived without
  one invokes it now.
- First read `pelizzai/profile.md` (§Ratified execution defaults): a filled field is where the
  recommendation comes from; `<unset>` = the proportional default. `destination` **never** comes from
  the profile — push/PR/publication are decided per task in `pelizzai-finish`.
- With saved defaults, steps 1–4 become one compact confirmation line that names every value and
  each role's model/effort, and after the answers the gate offers to save them as project defaults;
  item 0 and destination are never covered (setup-gate.md → "Saved defaults").
- Silence and recommendation do not count as an answer. **Squash-final only on explicit user
  request.** Step 4 is ratified on every task: profile defaults and earlier answers only pre-select
  the recommendation, and the user's answer — per role, or the confirmed compact line — is what
  ratifies it (the task review itself is never a question — one independent dispatch, both
  verdicts).
- No code written, worktree moved, squash done, or final decision recorded until steps 0–4 are
  complete. The isolation is applied through `pelizzai-isolate` §6 only after EVERY step has its
  answer, and any `squash-final` happens **before** final review/tests/`validated-head`.
- Only after completing the gate, record isolation/execution-mode/commit-strategy/`role-models`
  and `kickoff: ratified <YYYY-MM-DD>` (consumer `pelizzai/data/state.md`; source mode: the native
  execution record). On a real resumption with `kickoff: ratified`, honor the recorded values
  without re-asking.
- Every option, recommendation, question, and confirmation is emitted in the conversation's
  language (identifiers verbatim).

Read [references/setup-gate.md](references/setup-gate.md) when you run the gate: the full step
texts, the policy-already-ratified rule, the teammate handoff, how the isolation is applied, and
what the record holds.

---

## Prerequisites (gate)

Before the first task, confirm:

```text
[ ] Plan ratified at the edge: a plan generated by the harness received explicit approval of its
    CONTENT; a PRD/issues supplied by the user themselves already count as
    ratified. No plan → go back to pelizzai-plan.
[ ] An N2 spec in scope still passes pelizzai-plan's N2 precondition (review record and
    approval current for the spec as it is now); otherwise route as that precondition says.
[ ] Every ADR the spec or the plan cites is still `accepted`, with or without a spec; one whose
    `Status` reads superseded or reverted goes back to pelizzai-plan to refresh the affected
    task cards and get the plan approved again.
[ ] Any spec in scope (N1 or N2): if its design differs from the revision in the plan header
    (differences only in the administrative lines Discovery §8 lists do not count), go back to pelizzai-plan to
    refresh the affected task cards and get the plan approved again. With revision `none`, or a
    legacy header with no revision, there is nothing to compare: show the current spec and ask the user, in the conversation's
    language, to confirm it is the text the plan was approved on; if they do not confirm it, go back to
    pelizzai-plan as above. A spec edit during
    execution is an emergent decision: stop and take it to the user the same way.
[ ] Greenfield: the steps happened in this order — discovery (design stress) → spec → N2 spec
    review (or its recorded exception, Discovery §7) → approval → foundation ADRs and domain skills decision (Discovery §9) → plan → plan
    stress-test → approval → setup; there is no spec waiver in greenfield. Ratifications (date + what was approved) live in the PLAN HEADER, not in cursor
    fields: this gate reads the artifact, not a field stamped by a hook.
[ ] Consumer: the catalog exists (zero domain skills is valid), or the user's refusal of the
    bootstrap is recorded (references/skill-package.md), and state was prepared.
    Source mode: do NOT create a consumer catalog/state; use the source repo's rules and the
    execution record.
[ ] The relevant domain skills were selected when the consumer has them.
[ ] `overlays` was inferred from the effect/surface and the cross-cutting skills are ready to
    apply/paste into executor and reviewer briefings.
[ ] The post-plan setup gate ran to completion (above): item 0 re-presented and ratified,
    isolation/execution-mode/commit-strategy RATIFIED in sequential questions (no default applied
    without ratification; no <pending>; `kickoff: ratified`), isolation applied via
    pelizzai-isolate AFTER the "ok".
[ ] NOT on a protected branch per `pelizzai-isolate`, plus the `base-ref` name, or empty HEAD.
[ ] Consumer only: the cursor is not tracked by Git (`git ls-files --error-unmatch
    pelizzai/data/state.md` must fail). If it succeeds, stop before the first write and offer the
    "already tracked" exit of `pelizzai-onboard` (untrack with the user's confirmation) — a tracked
    cursor would make `pelizzai-finish` block every closeout, so this is cheaper to fix now.
[ ] In a consumer, the state exists at pelizzai/data/state.md (if not, instantiate from the template and fill
    slug/track/lane/phase/project/branch/base-ref/base-sha/kickoff/isolation/execution-mode/
    commit-strategy/overlays/spec/plan before Task 1; `validated-head: <none>`,
    `kickoff: pending` until ratification; writing the file is enough — there is no setup-only
    commit) and it was validated against git (branch: `git branch --show-current`; worktree:
    `git worktree list` or the command run INSIDE the worktree-path).
```

In the consumer, the `pelizzai/` directory follows the harness pattern and state lives in
`pelizzai/data/state.md`. In source mode, state lives only in the native execution record.

---

## Build the skill package (all three modes)

The package is built in every mode: a task executed without the project's domain skills is judged
against rules the executor never saw. **Every executor and reviewer receives the applicable domain
skills AND overlays** — the briefing of EACH task (inline, subagents, or team) pastes them (rules:
`pelizzai-team` → `references/briefing-template.md` "The domain-skill package"), together with
the **Active rules** of `pelizzai/data/learnings.md` (consumer). Recompute overlays from the real
diff: UI includes `pelizzai-interface`; a sensitive surface includes `pelizzai-security`; a new
stable surface may include `pelizzai-docs`. Persisting names in `overlays:` does not replace pasting
their gates into the briefing.

Read [references/skill-package.md](references/skill-package.md) when you assemble it (the six steps,
the knowledge-correction reconciliation before the seal, the domain-skill-gap record, and the
source-mode and missing-catalog branches).

---

## The three execution modes

There is no universal ranking; use the least coordination that preserves quality.

| Mode                 | Skill              | When                                                                       |
| -------------------- | ------------------ | ---------------------------------------------------------------------------- |
| **team**             | `pelizzai-team`    | Fronts with dependencies that require coordination and exchange during execution |
| **subagents**        | `pelizzai-subagents` | Independent tasks that only need to **report**; one fresh subagent per task, isolated context, per-task review |
| **inline**           | —                  | Small/sequential plan where delegating would cost more than executing |

**Tie-breaker:** team when members need to talk/negotiate dependencies; subagents when each unit
only needs to report; inline when the work is short and serial. Parallelism alone does not require
team. Record the mode in the state/execution record (`execution-mode: team | subagents | inline`).

The shared working tree does NOT isolate agents from each other — the rule serializes, not Git:
under `isolation: branch` there is ONE writer at a time; under `worktree`, fronts write in
parallel inside the task's single worktree only on DISJOINT PATHS (never one worktree per agent);
under any isolation, review, stage, commit, and cursor are serialized by the coordinator. Detail,
including review with parallel writing in progress, and each mode's mechanics:
[references/capabilities.md](references/capabilities.md) → "Execution modes" and "Isolation and
parallelism". In any mode, "go all the way" authorizes executing the ratified plan **without asking
permission at every task**; it does not authorize filling product gaps (task-cycle §0).

The flow diagram and the OODA note: [references/flow.md](references/flow.md).

---

## Pre-flight

Before Task 1, read the plan looking for internal contradictions or conflicts with domain/review
skills. If there are investigable technical facts, investigate. If there is a human decision,
present the highest-impact one with a recommendation and ask one question at a time. If it is
clean, proceed.

---

## Per-task cycle

The detailed protocol — self-sufficient briefing, per-artifact strategy, one review at the
risk's depth with two lenses, circuit breaker, and commit as a gate — lives in
**[references/task-cycle.md](references/task-cycle.md)**; read it before dispatching the first
task. What the coordinator holds in mind:

```text
1. Check the task's Ready (DoR) checklist, then brief: PASTE the full task text + domain skills +
   overlays + the evidence strategy, with the test command SCOPED to the task's paths (task-cycle
   §1). Answer questions BEFORE the work starts.
2. The member applies the per-artifact strategy and does NOT commit. A decision the plan does not
   cover: the member names the gap and returns `NEEDS_CONTEXT`; the coordinator takes it to the
   user via `pelizzai-interview` gap mode (task-cycle §0).
3. Task review: ONE independent dispatch with both verdicts and the per-task Definition of Done
   (task-cycle §3). The truly blind spec lens runs on the final range only.
4. Failed? Re-dispatch the fix to the implementer (never by hand) and RE-REVIEW scoped to the fix.
   Circuit breaker: 5 rounds per task, then the breaker adjudicates; overflow → record
   `phase: blocked` and escalate with an actionable message (task-cycle §5).
5. Both verdicts approved? The COORDINATOR stages the task's EXACT paths, inspects
   `git diff --cached`, and commits (granular: definitive; squash-final: wip). Never use
   `git add -A`. Only after the commit succeeds does it advance the cursor (never staged): if the
   commit fails, the task stays pending, so the cursor never claims work Git does not hold.
```

---

## Context hygiene

The general rule (phases, boundaries, handoff versus compaction) lives in `pelizzai-continuity`
(`references/phase-boundaries.md`). In plan execution: the safe zone is ~120k tokens, so plan the
phase boundaries BEFORE the window is full; each task executes in fresh context (the pasted
briefing, which the team/subagents modes already guarantee); and NEVER compact in the middle of a
phase or task — close it (review ✅ + cursor + commit) and compact at the edge.

---

## State and resumption

Common invariants:

```text
- `phase: done`/an empty slug means no active task; a new task does not inherit state decisions
  from the previous one (accidental carryover). The project policy ratified in
  `pelizzai/profile.md` is not inheritance: it pre-selects the recap's recommendation, re-shown
  and ratifiable at each new task.
- `phase: delivered` = delivery sealed + destination executed, awaiting the observation of `done`
  (see Reconciliation of the previous delivery). `pelizzai-finish` closes in `delivered`, never in `done`.
- `base-ref`/`base-sha` are the initial snapshot and are never recalculated at the end.
- a content change invalidates `validated-head`; it is only born after the final validation.
- `project` is exactly one repo; another repo gets another execution record.
- branch/worktree, HEAD, and the record's progress must agree with Git.
```

The consumer cursor (`pelizzai/data/state.md`) is **local per dev and git-ignored**: advance it
with a plain file write after each task; it is never staged and never committed. After
compaction, print the resume block (`pelizzai-continuity` → After a compaction), trust the
state + `git log`, never memory. In source mode the cursor lives in the native plan/execution
record; missing state is the contract, not a divergence. Read [references/state-cursor.md](references/state-cursor.md) when you create or advance the
cursor, record progress, or rebuild after compaction (who writes it, progress hygiene).

**At the delivery edges** — sealing `delivered`, and opening the next task on top of a delivered
one — the cursor migrates and the previous delivery is reconciled. That contract lives in
[references/delivery-seal.md](references/delivery-seal.md); it fires at closeout, never
between two tasks of the same plan.

## Loop until delivery (adaptive control)

The loop uses evidence and the Definition of Done. OODA may coordinate the macro-loop, but local
reasoning is selected by the situation. As long as the next action is mechanical and covered by
the plan, iterate without asking. On material doubt, stop and use `pelizzai-interview` in gap
mode; do not turn uncertainty into yet another automatic lap.

---

## Human gates (edges) and mechanical autonomy between the tasks

```text
GATES (recommend-and-ratify; never apply a structural decision in silence):
- Plan: content and stress-test are approved before setup.
- Post-plan setup (above): every decision ratified one per turn before Task 1.
- Starting on a protected branch (`pelizzai-isolate`) — forbidden, no exceptions.
- External destination: push / PR / worktree discard and removal require a PER-TASK decision;
  without an external request, `pelizzai-finish` keeps it local by default. `destination` is never
  inherited from profile policy.
- Completion.

AUTONOMY (without asking at every step):
- Between the tasks of an ALREADY APPROVED plan, continuously execute the mechanical,
  verifiable steps covered by the ratified contract: do not ask "should I continue?" at the end
  of each task, and do not request permission for every reversible local command.
- Stop only for: a real BLOCKED you cannot resolve, a MATERIAL GAP, evidence that invalidates
  the plan, or the plan complete.
- A MATERIAL GAP (a requirement, scope, UX, architecture, data, security, cost, accepted-risk, or
  acceptance decision the spec/plan did not make) stops the work: name the gap and take it to the
  human via `pelizzai-interview` in gap mode (which owns the no-fill rule), then resume. The fixed
  path lives in
  [task-cycle §0](references/task-cycle.md#0-autonomy-between-tasks-and-the-material-gap-stop).

Do not run a "hands-free" mode: it removes the human gates at the edges (setup, final validation),
and those are where the user's decisions are protected.
```

---

## Final delivery validation (coordinator/lead)

When the tasks are finished, the coordinator validates the whole delivery in a fixed order that
is a contract: (1) overlays that may write (security, interface, docs) on `base-sha..HEAD`;
(2) freeze the commit strategy (`squash-final` consolidates **now**, never in `pelizzai-finish`);
(3) validate the frozen candidate — full checks run by the coordinator, final review on
`base-sha..candidate-head`, requirement-by-requirement re-read, `pelizzai-verify`; any fix
invalidates the candidate and reopens the final review; (4) write `validated-head` and hand off to
`pelizzai-finish`. No code, config, or doc may change after the seal.

Read [references/final-validation.md](references/final-validation.md) when the last task is
consolidated and you start the final validation.

---

## Reasoning

- Known sequence: *Plan and Execute*; dependencies: *Structured Decomposition*.
- Unexpected failure: hypothesis + *Root Cause Analysis*; decision between alternatives: *Decision Making* (comparison; search with pruning and backtracking for interdependent paths).
- Continuous feedback and mutable reality: OODA as a macro controller, not as a local ritual.
- Before consolidating and sealing: *Verification* with artifact evidence.

---

## Integration

**Combines with:**

- `pelizzai-plan` — produces the plan on the already-open task branch.
- `pelizzai-isolate` — creates the branch before the plan and applies the post-plan isolation.
- `pelizzai-tdd` — discipline for executable behavior; other strategies live in the task-cycle.
- `pelizzai-team` / `pelizzai-subagents` — modes used per topology; inline is a legitimate peer.
- `pelizzai-review` — per-task review (spec + quality) and the final branch review.
- `pelizzai-loop` — OODA when a real loop exists, Definition of Done, and stopping on doubt.
- `pelizzai-interview` — the mandatory destination of the material-gap stop during execution.

- `pelizzai-verify` / `pelizzai-finish` — completion with gates.
- `pelizzai-onboard` — the `pelizzai/` directory pattern and the domain-skill catalog.

Invoke only the skills required by the task's effect, risk, domain, and overlays; do not turn the
whole catalog into a checklist.
