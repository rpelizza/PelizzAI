---
name: pelizzai-plan
description: "Write the implementation plan for a ratified spec, PRD, or design. Use for 'make the plan', 'break it into tasks', 'plan the implementation'. The plan must be executable with zero repo context and approved before any code. Not for implementing it — that is pelizzai-execute."
---

# PelizzAI Plan

## Goal

Produce the plan that an executor with **zero context** on this repository executes without asking
a single question: each task's files, the contracts to honor, the proof of the result, and the
exact commands. Assume a good engineer who knows little of this toolset, this domain, and the
house conventions — whatever the plan lacks becomes a material gap that STOPS execution and goes
back to the user via `pelizzai-interview`. Every question execution has to ask is a failure of
the plan, never a license to guess.

Zero context is about **complete context**, not about transcribing the future code: the plan
records ratified decisions, contracts, and criteria (see *Plan depth*), not the whole implementation.

**Announce**, in the conversation's language: that you are using the PelizzAI Plan skill to turn the requirements into an executable plan.

In a consumer, the plan is **always materialized** at `pelizzai/plans/YYYY-MM-DD-<topic>.md`
(unless a different location is explicitly requested); it is the durable artifact execution reads.
In source mode, record the plan in the native execution record in a **discoverable and verifiable**
way (tasks and the requirement→task map stay traceable) and **offer to
materialize** it as a file at the repo's native path when the user wants durability; never create
consumer `pelizzai/` runtime in the source repo. The task/planning branch must already exist;
state is mandatory only in the consumer.

## Preconditions

```text
- Goal and acceptance criteria were made explicit or ratified by the user.
- The branch was opened by pelizzai-isolate before the spec/plan.
- Source mode follows the source repo's rules without `pelizzai/` runtime; a consumer uses catalog/profile.
- Library/API facts that may have changed were verified in Context7 for the observed version;
  current official documentation is the fallback when the tool is unavailable.
- Greenfield has an APPROVED spec, ratified stack/architecture/infrastructure ADRs and the
  design-edge domain skills decision (Discovery §9). Send a missing decision back to that edge.
  A spec waiver does not exist there; standard/exploratory has an
  approved spec or the user's explicit waiver on record (spec: explicitly waived <date>). A
  waiver exists only at N1: an N2 risk signal needs the spec, or a user-approved downgrade
  to N1 before any waiver (Discovery §Choosing depth).
- For an incoming spec, use the ratified depth (Discovery §Choosing depth). For an N2 spec,
  check that the review record and the user's approval exist and that the design is unchanged
  since their recorded revision (Discovery §7, §8). A missing, outdated or unfavorable
  review record returns to Discovery §7; when the record is a current `Ready for user approval`
  verdict or recorded exception and only the approval is missing or outdated, present the current design and ask the user for approval, in the conversation's language,
  without repeating the review. An `Issues found` verdict returns to Discovery §7 even with no revision, unless every
  finding has a recorded user acceptance; then, if the design is unchanged since the recorded
  revision and no ADR the spec cites was superseded or reverted (Discovery §8), only the approval is checked (a changed design returns to Discovery §7; with no
  revision, the next case applies). Any other record with no revision
  (the user declined the draft commit) cannot be checked: present the current design to the user and, in the conversation's
  language, offer a fresh review or the explicit acceptance of the gap; accepting the gap does not
  approve the design, so either way ask for explicit approval of the final text. A fresh review
  runs per Discovery §7, findings resolved and material revisions re-reviewed; the approval
  covers only the final text it presents. Without a revision these decisions hold only for this planning run; a later run asks
  again. Specs with legacy headings remain usable.
```

If the technical question still cannot be stated precisely, go back to `pelizzai-discovery`. If the
question is precise but the answer depends on evidence, create a short investigation or prototype
task with an output and a stop criterion.

## Plan depth

Use the lane recorded by the router:

| Lane | Shape of the plan |
| --- | --- |
| `bounded` | 1–a few compact tasks; paths, contract, acceptance, proof, and command. Do not force an interview when the user already specified the change. |
| `standard` | vertical tasks, explicit interfaces and dependencies; detail wherever an executor could choose wrong. |
| `exploratory` | risks, decisions, migration/rollback, and bounded discovery tasks; do not invent certainty or premature implementation. |

Include complete code/config only when it is itself the fragile contract (schema, format,
template, non-obvious call). For ordinary implementation, names, interfaces, invariants, and short
examples are more durable than copying the future code into the plan.

In greenfield, include a usage/development documentation slice (for example a README with setup,
run, tests, and MVP limits) as the standard recommendation. The user may adjust or waive it when
approving the plan; the LLM does not remove documentation to speed up implementation.

## Decompose into vertical slices

Each task delivers an observable end-to-end result. Do not split "all the tests" from "all the
implementation". A task is a unit that can be approved or rejected without forcing the same
decision on its neighbor; a one-task plan is valid.

```text
- Follow the existing structure; do not use the plan to restructure the repo without a requirement.
- Name paths and interfaces that are already known; mark a glob/folder only when discovering the
  right file is an explicit part of the task.
- Declare dependencies between tasks and avoid false parallelism in a shared working tree.
- A durable/asynchronous task favors contract and acceptance; do not freeze a perishable line number.
```

## Technical decisions in this plan

Every plan carries the mandatory section `## Technical decisions in this plan`: the **numbered**
list of the material technical decisions that surface when turning the spec/design into a plan —
chosen library or pattern, data format, interface contract, migration strategy, local architecture
trade-off. Each item states, in one line: **what** was decided, **where it was ratified**, the
**rejected alternative**, and the **why**.

**A material technical decision the harness settled on its own does not enter the list as a fait accompli
— it becomes a question.** While assembling the plan, separate:

- **Already ratified** (fixed in the spec, the design, or a previous interview): record it with its
  origin (`ratified in the spec` / `in the design` / `in the interview of <date>`) — and the origin
  must be locatable in the cited artifact, not a label of convenience. At the gate it is only a
  recap — what the user already decided is not re-asked.
- **Still open** (emerged now, while decomposing): **do not write the choice as decided.** Before
  closing the plan, take it to the user via `pelizzai-interview`, with
  **2–3 real options + the recommended one marked and a one-line why** (the intelligence lies in
  building the good options and grounding them in repo/Context7 evidence; the decision is the
  user's). Only once ratified does it enter the list, with origin `ratified in the plan interview`.

The plan only closes when **every** material decision is ratified — no weighty technical choice
travels hidden in the middle of an N-task plan to be rubber-stamped along with it. **This close is
the single ratification boundary.** The post-plan gate's item 0 is a SAFETY NET against a
ratification that failed to get recorded, never a second boundary: an unratified decision surfacing
there means this close failed its own contract — ratify it right there and amend the plan before
Task 1, so the artifact and the record agree.

**A ratified decision with architectural weight also becomes an ADR** — chosen pattern or library
with a rejected alternative, a boundary/contract that future work must honor, a durable rejection.
Trigger `pelizzai-domain-modeling` (its §Effect and persistence gate and `templates/adr.md`) right after the
ratification, while the why is fresh; a decision that only lives in a plan file stops being
findable the day the plan is archived. Cite the ADR's ID on that decision's line, so Execute's
prerequisite can check it.

When the plan is purely mechanical and introduces no material technical decision, write explicitly
`no material technical decision — purely mechanical plan`. Never leave the section empty or omit
it: the absence of decisions is itself a claim to ratify.

This list is what the post-plan setup gate presents — the ratified ones as a recap, and any
decision with no ratification origin as a question with options right there, before the "ok". A
decision that does not fit in one clear line signals a missing human decision (go back to the
design or to `pelizzai-interview`), not that the line should grow.

During execution the **operational deviation test** applies:
if the decision is not written in the plan or the spec, it is not approved — present it before implementing.
An emergent technical decision interrupts the task and returns to the user **as a question with
2–3 options and the recommended one** (with a one-line why); it is never filled in silently or
handed back as an open question without options. Agreeing with the recommendation costs one word.

Whether it surfaces while planning or during execution, a decision that brings an N2 risk signal,
or materially changes an approved N2 design (Discovery §8), re-scores the depth: per Discovery §Choosing depth, it goes into the spec, through the N2 review (or the exception Discovery §7 records)
and the user's approval before implementation. In an existing project the user may approve a
downgrade, which waives only the N2 review; the spec and affected cards are still updated and approved.

## Applicable skills

**In a consumer, read the Active rules of `pelizzai/data/learnings.md` BEFORE choosing approaches**
(the short section only; the Incident log is consulted on demand) and, with them,
`pelizzai/data/verification-standard.md` — what *correct* means here grounds each task's
validation strategy (see `pelizzai-evolve`). A rule read after the approach is picked can only be
an audit; read before, it removes an approach from the table. If either file is absent, note it,
propose creating it from the corresponding template, and continue without blocking. Source mode:
use the repo's own rules; never create `pelizzai/` for this.

- In the header: the catalog's domain skills that apply to the whole plan, or `none`.
- In each task: that slice's domain skills and the **Cross-cutting harness skills** it requires,
  or `none`. This per-task block is what reaches the executor in the briefing — the overlay does
  not live only in the header.

Mandatory overlays by surface:

| Surface | Overlay |
| --- | --- |
| page, component, CSS, layout, visual state, UX | `pelizzai-interface` |
| auth, authorization, untrusted input, SQL, upload, secrets, sensitive data | `pelizzai-security` |
| human documentation that is part of the delivery | `pelizzai-docs` |

Do not list a skill for a remote possibility. UI never swaps `pelizzai-interface` for Playwright,
browser, or screenshots; those are just tools of the overlay.

## Strategy per task

Fill in **Implementation and validation strategy**:

| Effect | Primary strategy | Evidence |
| --- | --- | --- |
| automatable behavior/regression | TDD red→green on the public contract | RED observed, GREEN, focal test |
| preserving/legacy refactor | characterization | same green proof before/after |
| config, IaC, schema, migration, script | validate | parser, fixture, plan/dry-run, and applicable rollback |
| visual/interaction UI | visual + functional | app running, states/viewports, accessibility |
| docs, prompt, policy, static artifact | static/scenario | lint, render, link/schema/grep, or real consumption |

Mixed tasks combine strategies. Do not fabricate RED for CSS, Markdown, or configuration just to
make the plan uniform.

**Behavioral tasks carry Given/When/Then scenarios.** A task that changes observable behavior
lists one scenario per behavior the user can observe, plus one per condition or failure path that
changes the result. The scenario is the shared contract of three readers: the plan states it, the
implementer turns it into a RED test named and structured after it under TDD/regression (`pelizzai-tdd` owns RED and
`kills:`; otherwise the strategy's proof, per `pelizzai-execute` → `references/task-cycle.md` Definition of Done item 1), and the reviewer checks it as a line of the checklist — so none of them has to guess
what "works" means. Config, docs, style, and characterization tasks keep their static/validate
strategy and need no scenarios; do not invent Given/When/Then for them. A scenario that cannot be
written without deciding behavior the spec does not state is a decision gap: take it to
`pelizzai-interview`, not into the plan.

```text
Scenario: <one observable behavior>
  Given <starting state>
  When <action or event>
  Then <observable result>
```

The review shape is fixed, not planned: per task, ONE independent dispatch with both verdicts
(spec, then quality/evidence); the truly blind spec lens runs on the final range. What the plan
records per task is the review DEPTH the risk demands — which checks the reviewer should actually
run — never a profile choice.

## Document

Use [templates/plan.md](templates/plan.md) and keep only the applicable fields. The header carries
the **Approvals** block — discovery, spec, domain skills, and the plan itself, one line each with
the ratification date: it is the historical record of the human decision, and `state.md` keeps
only the task cursor. No marker is filled by inference. Each task contains:

```text
result + out of scope
files/interfaces
domain skills + overlays
dependencies/constraints
scenarios (Given/When/Then) when the task is behavioral
implementation and validation strategy
review depth
Ready (DoR) checklist
sufficient steps and commands
observable completion criterion — discriminating when the strategy is TDD/regression — and
rollback when applicable
```

The **Ready (DoR) checklist** is the plan's promise that the task can be dispatched without a
question; the fields are in the template's task block. The coordinator checks it before dispatch
(`pelizzai-execute` → `references/task-cycle.md` §1); "done" is defined there too (§3, Definition
of Done), so the plan does not restate it.

**Observable is not discriminating.** "The two tests are green" satisfies observability and
proves nothing: a test nobody has seen fail against the defect contracts green, the reviewer
demands discrimination, and the difference returns as a review round. When the task's strategy is
TDD/regression, the completion criterion must name HOW the test is proven to detect the defect and
what it kills (`kills: <wrong implementation rejected>`) — the means and the `kills:` line are
defined in `pelizzai-tdd` (§1 RED). This puts the seal's bar in the contract the executor reads,
instead of leaving it to be discovered at the end.

Defects: `TBD`, "handle edge cases" without naming them, nonexistent commands, an API recalled
without a current source, placeholders, a horizontal task, proof that does not observe the effect,
a TDD/regression task whose criterion is satisfiable by "tests green" alone,
a behavioral task with no scenarios or with an incomplete Ready checklist,
or a requirement created by the LLM without ratification.

## Verify the plan

Before presenting the plan for approval:

1. Read coverage from the task cards. Check that each requirement, business rule, invariant,
   applicable NFR and scenario has an owning task, each NFR's owner names its verification
   method and expected evidence, and each task traces back to approved scope. Use headings for legacy specs and the
   ratified request for an authorized no-spec track. Report gaps before approval.
2. Confirm interfaces/naming between tasks and dependencies.
3. Confirm overlays and the proof strategy per artifact.
4. Hunt for placeholders and guessed commands.
5. Re-read the plan as someone who has never seen this repository: is there any question left the
   artifact does not answer?
6. Confirm the lane did not receive more ceremony than its risk.
7. **Stress-test and expose the material gaps** of the plan: actively hunt for unhandled cases,
   missing validation, undefined state/error, missing authorization, and spec↔plan↔task
   contradictions.
8. Check the Ready (DoR) checklist of **every** task: behavioral tasks have scenarios, each
   scenario traces to the specific requirement or criterion it proves (the ratified request
   when there is no spec), and no task carries an open decision.

List residual assumptions **new to the plan**, without re-litigating the approved design. Every
material gap leaves the edge resolved, accepted by the user, or converted into an investigation.
When it requires a human decision, use `pelizzai-interview` and ask one question at a time,
with a recommendation. `bounded` uses a compact stress pass; `standard` uses a focal stress pass;
`exploratory`/greenfield requires a full stress pass. Context7 can confirm API and version, but
cannot close a requirement, UX, business rule, or acceptance. Do not reopen an approved design
without new evidence.

Present the plan and the stress result at the edge — `bounded`: a summary of the tasks;
`standard`/`exploratory`: the requirement→task map. Ask **one approval question about the plan's
content** and wait. Only then move on to setup; approval of the WHAT and decisions about the HOW
are not compressed into a single answer.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

## Handoff

**Domain skill coverage check (safety net).** Before forwarding to the setup gate, verify: does
the plan's stack have coverage in the `pelizzai/domain-skills.md` catalog? If not — or if the
catalog is absent — invoke the **proactive domain skills gate** of `pelizzai-onboard` to propose
the set for the decided stack (grounded in Context7); the decision is the user's and happens
**BEFORE Task 1**. This catches flows that reached the plan without passing through
`pelizzai-discovery`. In source mode there is no consumer catalog: the check falls to the
source repo's domain skills and never creates `pelizzai/` runtime. Under a closed briefing
(see `pelizzai-core` SUBAGENT-STOP), do not open this gate: flag the coverage gap to the coordinator.

In the consumer, update the `plan:` field in state and confirm the materialized path
(`pelizzai/plans/YYYY-MM-DD-<topic>.md`); content approval is recorded in the header of the plan
itself (`Plan: approved on YYYY-MM-DD`), not in state. In source mode, hand the native
plan/execution record to `pelizzai-execute` in a discoverable way. Branch/base are already
set; **forward to the post-plan setup gate** of `pelizzai-execute` only after content
approval. The gate ratifies the **how** in sequential decisions — isolation (keep the branch or
convert to a feasible worktree), mode (only feasible options), commits, and the model and effort of each dispatched role;
branch base and name were already ratified by `pelizzai-isolate` BEFORE the spec/plan, and the
task review itself is never a question. `pelizzai-plan` carries recommendations, not decisions:

```text
isolation: branch recommended; worktree only if requested/justified — taken to the gate
execution-mode: inline recommended; subagents/team for real independence or coordination — taken to the gate
commit-strategy: granular recommended; squash-final only with a trade-off/request — taken to the gate
```

Do not apply isolation, mode, or commits as a decision without the user's ratification at the
sequential gate; the plan informs and the gate ratifies before Task 1. If the user asked for **the
plan only**, do not execute code: validate the artifact, consolidate/seal the planning delivery,
and keep it local unless an external destination is requested.

**Session boundary.** The approved plan is a phase boundary — it runs on zero repo context, so
execution rarely needs this session's reasoning. At the closing
gate, alongside the setup recommendations, offer the choice: **continue executing here, or start a
fresh session seeded with the plan's path** (a handoff only if the work must travel) — recommend the fresh session when the
planning conversation is long, and continuing when the remaining room clearly fits the execution.
The decision tree is `pelizzai-continuity` → `references/phase-boundaries.md`.

## Red flags

```text
- Writing the plan before the task branch.
- Forcing discovery/interview on a clear bounded lane.
- Planning greenfield before spec approval and the ratified foundation decisions.
- Skipping stress and plan approval to start implementing.
- Duplicating in the plan all the code execution should write.
- Omitting a detectable frontend/security overlay.
- Universal TDD — or planning a review "profile": the per-task review shape is fixed (one dispatch, both verdicts).
- Team/worktree out of harness preference, without concrete gain.
- Using Context7 to decide requirements or acceptance criteria.
- A giant plan covering subsystems that should be separate tasks/projects.
- Omitting the `## Technical decisions in this plan` section or leaving it empty instead of
  declaring `no material technical decision — purely mechanical plan`.
- Forwarding to the setup gate with a stack uncovered by the catalog, without invoking the
  proactive domain skills gate of `pelizzai-onboard`.
```

## Integration

Combines with `pelizzai-discovery` when there was design, `pelizzai-interview` for focal stress of a material residual assumption,
`pelizzai-interface`/`pelizzai-security` as overlays, and `pelizzai-execute` for execution.

## Final instruction

Plan the contract, the proof, and the boundaries at the lane's depth. Leave the implementation to
execution and do not turn clarity into ceremony.
