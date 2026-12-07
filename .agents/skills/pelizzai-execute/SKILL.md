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

This gate always runs, because executing with a setup the user has not ratified reopens decisions that belong to them.

The normal case is that the task/planning branch already exists: `pelizzai-isolate`
created it **before** the spec/plan and recorded `base-ref`/`base-sha`. If an external plan
(PRD/issues) arrived without a branch, invoke it now before continuing.

With the plan approved and **before any product write**, the gate opens by re-presenting the
plan's technical decisions (item 0) and then ratifies the setup decisions
**one at a time**. In each turn, present real options, highlight the recommended one with a
one-line why, ask a single question, and wait. First read `pelizzai/profile.md`
(§Ratified execution defaults): a filled field = the recommendation already comes from project
policy; `<unset>` = compute the proportional default. `destination` **never** comes from the
profile — push/PR/publication are decided per task in `pelizzai-finish`.

```text
0. Technical decisions of the plan (bridge from the approved WHAT to the HOW)
   Decisions already ratified (spec/design/interview) appear as a one-line recap — what the user
   already decided is not re-asked. The cited origin must be locatable in the artifact — do the
   quick read to confirm; a non-corroborable origin (absent from the spec/design, or a "plan
   interview" with no record in this session) is treated as OPEN, not as a recap. If the plan
   marked "no material technical decisions", say so.
   Safety net: any decision on the list WITHOUT a recorded ratification origin does not pass as
   an item to rubber-stamp — present it here as a question with 2–3 options and the recommended
   one (one-line why) and wait for the choice before proceeding.
   Anchor: a technical decision without ratification does not pass the gate — it becomes a
   question with options and a recommendation, never a list item to rubber-stamp.

1. Isolation (only after 0)
   Recommended: <branch|worktree> — <why>.
   Alternative: <...>.
   Question: which isolation do you choose?

2. Mode (only after 1)
   Read [references/capabilities.md](references/capabilities.md) before recommending modes.
   Offer only feasible implementation modes; read-only review is a separate capability.
   Recommended: <mode> — <why>.
   Question: which mode do you choose?

3. Commits (only after 2)
   Options: granular · squash-final.
   Recommended: granular — preserves checkpoints; squash-final only if you ask for it.
   Question: which strategy do you choose?

4. Model and effort per role (only after 3; one question per role, in sequence)
   Ask only for roles this task will dispatch; in inline mode the session is the implementer
   and that role is not asked. Roles, options, and recommendations: task-cycle §8.
   The task review itself is not a choice (ONE independent dispatch, both verdicts, task-cycle
   §3) — only the model and effort it runs on are.
   Recommended: <model>/<effort> — <one-line why grounded in the role and the tasks' risk>.
   Question: which model and effort does <role> run on?
   The harness never switches models on its own; the bill is the user's. Record the answers as
   the `role-models` map in the state (source mode: in the native execution record): every
   dispatch reads that map, so a resumption never re-defaults it silently.
```

Rules: every option, recommendation, question, and confirmation of this gate is emitted in the
conversation's language (identifiers verbatim). The mode offers only options proven feasible by
the capability check; explain a relevant unavailable option once. **Squash-final only on explicit user request**. The plan's content (the
WHAT) was already approved at the previous edge; this gate ratifies the HOW without hiding
several decisions behind a single "ok". Silence and recommendation do not count as an answer. Do
not write code, move a worktree, squash, or record final decisions until steps 0–4 are complete.
Branch base and name were already ratified before the spec/plan by `pelizzai-isolate`.

Under a closed briefing (SUBAGENT-STOP / TEAM-MEMBER-STOP), do not produce route analyses or open
gates: apply the briefing and escalate to the coordinator whatever requires a decision.

**Policy already ratified.** Reuse explicit answers in this conversation and project policies
whose recorded scope covers this task. Recap their origin instead of asking again. A preference
without standing authorization is a recommendation; it cannot approve a new scope or external
effect. Ask only unanswered decisions or a material departure from the authorized policy. Step 4 is the
exception: `role-models-default` and earlier answers only pre-select the recommendation, and every
dispatched role is asked on every task (task-cycle §8).

If the signals diverge from the policy, explain the divergence in the recommendation. An override
does not change the profile; changing the policy requires separate confirmation before writing.
In source mode, use the native execution record as the task's memory, never as inherited
authorization.

**Teammate handoff (`collaboration-mode: team` only).** On resumption from a teammate handoff via
`pelizzai-resume`, recap items 0 (technical decisions) and 3 (`commit-strategy`) from the versioned
task record without re-asking, and ask only machine/account-local items 1 (`isolation`), 2
(`execution-mode`), and 4 (`role-models`) — see [team-record.md](../pelizzai-continuity/references/team-record.md).
Skipped in `solo` and source mode.

**Applying the isolation — invoke `pelizzai-isolate` (POST-ratification).** Only after EVERY step
of the gate has its answer — 0 through 4, where step 4 skips only the implementer in inline
mode (the session executes); applying anything before every dispatched role has its answer
would start Task 1 without a ratified model and effort. Then apply the choice through `pelizzai-isolate` §6: `branch` keeps
the current branch; `worktree` moves that **existing branch** (never a new one from the base) and carries the git-ignored cursor,
already holding the gate decisions, into the worktree, where that copy becomes the live one.
Both start implementation with a clean working tree. Worktree does not authorize concurrent
writers on paths that overlap — parallel writing inside the single worktree requires DISJOINT
PATHS (canonical rule in "Isolation and parallelism"). Any `squash-final` happens **before** final review/tests/`validated-head`;
`pelizzai-finish` never rewrites content or history after the seal.

**Record (only after completing the gate).** Write isolation/execution-mode/commit-strategy and the
marker `kickoff: ratified <YYYY-MM-DD>` to the consumer state (`pelizzai/data/state.md`) or, in
source mode, to the native execution record with the same keywords. With a worktree, these gate
decisions go to the main checkout's cursor BEFORE it is copied into the worktree; afterwards every
write goes to the worktree's live copy. On a real resumption with
values already ratified and recorded (`kickoff: ratified`), honor them without re-asking.
Writes/review/commit on the working tree are serialized.

---

## Prerequisites (gate)

Before the first task, confirm:

```text
[ ] Plan ratified at the edge: a plan generated by the harness received explicit approval of its
    CONTENT; a PRD/issues supplied by the user themselves already count as
    ratified. No plan → go back to pelizzai-plan.
[ ] Greenfield: the eight steps happened in this order — discovery → spec → spec stress-test →
    approval → plan → plan stress-test → approval → setup — or the user granted an explicit
    waiver. Ratifications (date + what was approved) live in the PLAN HEADER, not in cursor
    fields: this gate reads the artifact, not a field stamped by a hook.
[ ] Consumer: the catalog exists (zero domain skills is valid) and state was prepared.
    Source mode: do NOT create a consumer catalog/state; use the source repo's rules and the
    execution record.
[ ] The relevant domain skills were selected when the consumer has them.
[ ] `overlays` was inferred from the effect/surface and the cross-cutting skills are ready to
    apply/paste into executor and reviewer briefings.
[ ] The post-plan setup gate was conducted: the plan's technical decisions were re-presented and
    ratified (item 0) and isolation/execution-mode/commit-strategy RATIFIED
    by the user in sequential questions (no default applied without ratification; no <pending>;
    `kickoff: ratified`) and the isolation created via pelizzai-isolate AFTER the "ok".
[ ] NOT on a protected branch (real default/base-ref, main/master/develop/dev, or empty HEAD).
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

The package is built in every mode: a task executed without the project's domain skills is judged against rules the executor never saw.

Before final review/verification seals the delivery, reconcile authorized knowledge corrections
for territories actually verified by this task, following `pelizzai-evolve`'s project-memory
reference. Atlas/territory edits are part of the reviewed diff, not post-seal metadata. Keep
historical entries immutable and link superseding decisions. Source mode uses the native record.

Domain skills capture the project's patterns; cross-cutting skills/overlays capture a surface of
the change. **Every executor and reviewer receives the applicable ones** — the briefing of EACH
task (inline, subagents, or team) includes the applicable domain-skill package from the catalog,
not just the overlays. Recompute overlays from the real diff: UI includes
`pelizzai-interface`; a sensitive surface includes `pelizzai-security`; a new stable surface may
include `pelizzai-docs`. Persisting names in `overlays:` does not replace pasting
their gates into the briefing.

```text
1. Consumer: read `pelizzai/domain-skills.md`; source mode: use the source repo's rules/skills.
1.5. Consumer: read the **Active rules** of `pelizzai/data/learnings.md` (the short section only —
   the Incident log is consulted on demand, not loaded here) and PASTE them into the briefing of
   every task, exactly like the domain skills. Reading them yourself is not enough: in
   subagents/team the implementer has an isolated context, and a rule the coordinator read but
   did not paste never reaches the code. Most of them are about HOW YOU PROVE something works,
   which is what a task under time pressure gets wrong first. Source mode: no consumer runtime —
   use the repo's own rules and do not create `pelizzai/` for this.
2. Read `overlays:` in the state/execution record and complement from the observed effect/surface.
3. Inline: load domain + overlays. Subagents/Team: PASTE their operational points into the briefing.
4. Propagate the same package to the reviewer; they must judge UI/security/docs requirements too.
5. Priority: explicit request and project rules > domain skills > applicable overlays >
   generic preferences/reasoning. A material conflict goes up to the coordinator.
6. If a task's surface touches a stack with NO covering domain skill (the catalog exists but does
   not cover it), record ONE "domain skill gap" in the state/execution record and flag it in the
   task report (a member returns `DONE_WITH_CONCERNS`); do NOT block execution or create a skill
   mid-task. The coordinator accumulates the gaps and forwards them to the adoption-driven axis of
   `pelizzai-skill-lab` at closeout, in a single grouped proposal — never a gate per task.
```

In the consumer, a missing catalog goes back to `pelizzai-onboard`. In source mode, absence is the
contract — the domain-skill proposal gate does not run; domain rules, if any, live in the native
execution record. When the plan arrived via PRD/issues (without passing through
`pelizzai-plan`/`pelizzai-discovery`) and the stack is not covered by the consumer's
catalog, the post-plan setup gate pulls the proactive domain-skill proposal
(recommend-and-ratify; owner: `pelizzai-router`/
`pelizzai-plan`/`pelizzai-onboard`) before Task 1 — this skill does not re-specify it,
only guarantees that that path does not skip it.

---

## The three execution modes

There is no universal ranking; use the least coordination that preserves quality.

| Mode                 | Skill              | When                                                                       |
| -------------------- | ------------------ | ---------------------------------------------------------------------------- |
| **team**             | `pelizzai-team`    | Fronts with dependencies that require coordination and exchange during execution |
| **subagents**        | `pelizzai-subagents` | Independent tasks that only need to **report**; one fresh subagent per task, isolated context, per-task review |
| **inline**           | —                  | Small/sequential plan where delegating would cost more than executing |

```text
Isolation and parallelism (as the user ratified at the gate). The shared working tree does NOT
isolate agents from each other — this rule serializes, not Git:
- isolation: branch → ONE integration working tree, ONE writer at a time. The coordinator applies
  the writes serially; parallelism stays with what does not write (investigation, reading, review,
  decomposition). Before the per-task review, quiesce writers and generate
  `review-package --working-tree`, which must represent only the task under review.
- isolation: worktree → fronts write in parallel INSIDE the task's single worktree, as long as
  they touch DISJOINT PATHS. Disjointness is the CONDITION, not advice: a real conflict proves
  the pair was not disjoint — replan the decomposition instead of forcing it.
  Never one worktree per agent.
- Review with parallel writing in progress (worktree): the working tree contains WIP from OTHER
  fronts. (a) scope the package to the paths of the front under review; (b) instruct the reviewer
  to IGNORE changes outside them (they are not "extras" of this task — they belong to another
  front); (c) for the test evidence, run the front's subset or quiesce the others before the full
  suite — an intentional RED from another front does not fail this task.
- Under any isolation, review, stage, commit, and cursor are serialized by the coordinator.
```

**Tie-breaker:** team when members need to talk/negotiate dependencies; subagents when each unit
only needs to report; inline when the work is short and serial. Parallelism alone does not
require team.

Record the mode in the consumer `state.md` or the native execution record
(`execution-mode: team | subagents | inline`).

---

## Flow

```mermaid
flowchart TD
    PL[Plan approved on the planning branch] --> GATE[Sequential post-plan gate:\none decision per turn,\nrecommendation + ratification]
    GATE --> DOM[Load domain + overlays]
    DOM --> PRE[Pre-flight: sweep plan for contradictions]
    PRE --> CY[Adaptive cycle per task\nref: task-cycle.md]
    CY --> T[Implement with per-artifact strategy\n+ domain + overlays]
    T --> RV[Task review\none dispatch, two verdicts]
    RV --> Q{Approved by both?}
    Q -- No --> FX[Fix and re-review\ncircuit breaker: 5 rounds/task]
    FX --> RV
    Q -- Yes --> CM[Coordinator advances the local cursor AND consolidates\na single task commit, cursor not included]
    CM --> MORE{More tasks?}
    MORE -- Yes --> CY
    MORE -- No --> OV[Overlays that may write\nsecurity + frontend + docs]
    OV --> CONS[Freeze history\nsquash-final if chosen]
    CONS --> VAL[Final review + suite + checklist]
    VAL -- Fix --> OV
    VAL -- Approved --> VC[pelizzai-verify]
    VC -- Fix --> OV
    VC -- Approved --> SEAL[validated-head = HEAD]
    SEAL --> FIN[pelizzai-finish\nseals phase delivered + destination]
    FIN --> done([Delivered in delivered\ndone observed at the next opening])
```

OODA is useful as **macro control** when there is feedback and mutable state: observe evidence,
orient against the DoD, decide, and act. It is not the mandatory reasoning of every task. The
briefing selects the technique that attacks the problem (decomposition, RCA, hypothesis,
comparison, verification); OODA only coordinates iterations when a real loop exists.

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
5. Both verdicts approved? The COORDINATOR stages the task's EXACT paths, advances the cursor
   (never staged), inspects `git diff --cached`, and commits (granular: definitive; squash-final:
   wip). Never use `git add -A`.
```

---

## Team mode

Use `pelizzai-team` when fronts need to coordinate dependencies. The lead delegates briefings
with domain + overlays and synthesizes. Investigation is always parallelizable; writing follows
the ratified isolation (under `branch`, serial application by the coordinator; under `worktree`,
fronts with disjoint paths write in parallel inside the task's single worktree). Review, cursor,
and commit are serialized by the coordinator in every case.

## Subagents mode

Use `pelizzai-subagents`. One **fresh subagent per task**, dispatched by the coordinator, with isolated context. The coordinator routes, dispatches the one review at the task's recorded depth, and consolidates. Continuous execution between tasks; no per-task pause.

## Inline mode

For a small, sequential plan, the coordinator executes in its own session following the same
cycle. Inline is an adequate choice, not an inferior fallback.

In any mode, "go all the way" authorizes executing the ratified plan **without asking permission
at every task**; it does not authorize filling product gaps — a material gap interrupts the loop
(task-cycle §0). Record `phase: blocked`/a pending item when the front cannot continue without
the answer.

---

## Context hygiene

The general rule (phases, boundaries, handoff versus compaction) lives in `pelizzai-continuity` (`references/phase-boundaries.md`). In plan execution, apply it like this:

```text
- Safe zone: ~120k tokens. Beyond that quality degrades — plan the phase boundaries
  BEFORE you get there, not when the window is already full.
- Design → plan are born in one uninterrupted window; each task executes in fresh context
  (pasted briefing — which the team/subagents modes already guarantee).
- NEVER compact in the middle of a phase or task: close the phase (review ✅ + cursor + commit)
  and compact at the edge.
- Handoff forks; compact continues: to change direction or open another front, dispatch with a
  new briefing; to continue the SAME work with a full window, compact at the phase edge.
```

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
- Starting on a protected branch (main/master/develop/dev) — forbidden, no exceptions.
- Plan: content and stress-test are approved before setup.
- Post-plan setup: isolation, execution mode with **options
  filtered by the capability check**, commit strategy (**squash-final only on explicit
  user request**), and the model and effort of each dispatched role (step 4; the implementer is
  not asked in inline mode) are asked ONE PER TURN,
  always with a recommendation, and ratified before Task 1 — the task review itself is never a
  question (one independent dispatch, both verdicts, in every lane). Branch base and name were
  already ratified before planning.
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
  human via `pelizzai-interview` in gap mode, then resume. The fixed path lives in
  [task-cycle §0](references/task-cycle.md#0-autonomy-between-tasks-and-the-material-gap-stop);
  filling the gap by default or "reasonable inference" is a violation.

Under a closed briefing (SUBAGENT-STOP / TEAM-MEMBER-STOP), do not open gates or policy recaps:
apply the briefing and escalate to the coordinator whatever requires a decision.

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
