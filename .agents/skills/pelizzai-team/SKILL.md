---
name: pelizzai-team
description: "Coordinate a team of agents. Use for 'agent team', 'parallel agents', 'multi-lens review', or work with independent roles or competing hypotheses that gains from real parallelism. Runs natively or via subagents. Not for one workstream that only reports — that is pelizzai-subagents."
---

# PelizzAI Team

## Goal

Coordinate **multiple agents working as a team** on a single task, with a **coordinator** who understands each member's role, delegates correctly, tracks progress, verifies the results, and synthesizes them into a single delivery.

This skill works in **two modes** and picks the right one automatically:

- **Teammates Mode** — uses Claude Code's native **Agent Teams** feature (real, independent teammates that talk to each other). Available only in Claude Code and only when the feature is enabled.
- **Subagents Mode** — when Agent Teams is not available, assembles an equivalent team with **subagents** (the `Agent`/`Task` tool), with the coordinator supplying the coordination and communication infrastructure.

The coordination and delegation protocol is **the same in both modes**; only the execution mechanics change.

**Announce on start**, in the conversation's language: that you are using the PelizzAI Team skill to coordinate a team of agents.

<TEAM-MEMBER-STOP>
If you were assigned as a **member** of a team (a teammate or a subagent executing a subtask), **do not invoke this skill** to create a sub-team. There are no nested teams. Execute your subtask, **apply the domain skills pasted into your briefing** (they prevail over generic patterns) and the global layer `pelizzai-preferences`, and return the deliverable in the format agreed in your briefing. **Do not commit** — consolidation (commit) belongs to the coordinator, after the reviews; leave the work in the working tree.

A member **produces artifacts** (spec, report, diff) as a **deliverable for the coordinator** — it does not run, on its own, flows that require user approval (`pelizzai-discovery`, `pelizzai-plan`). Those flows belong to the coordinator / the main session.

Under a closed briefing (TEAM-MEMBER-STOP/SUBAGENT-STOP), do not produce route analyses or open gates: apply the briefing, **flag in your return** (`DONE_WITH_CONCERNS`/`NEEDS_CONTEXT`) if no domain skill covered your task's stack, and escalate to the coordinator whatever requires a decision.

You **do not decide product gaps**. If a requirement, scope, UX, architecture, data, security, cost,
or acceptance criterion is not written in the briefing, the plan, or the spec, **name the
gap** — what is missing, what it changes in the delivery, and 2–3 options you see, with the one you
recommend — and return `NEEDS_CONTEXT`. Do not fill it in by convention, default, Context7, or
"reasonable inference", even when the choice looks obvious and reversible, and do not talk to the
user directly: the coordinator is who takes the gap to the human.
</TEAM-MEMBER-STOP>

---

## Core principle

> A team is only justified when the work can be split into fronts that advance **in parallel**, with **low coupling** between them and a **real gain** in coverage, speed, or diversity of perspectives. Otherwise, a single session or a single subagent delivers faster, cheaper, and with less coordination risk.

Teams multiply token cost and add coordination cost. Use the **smallest** team that solves the task, and only when the parallelism pays for those costs.

---

## Priorities

1. Explicit user instructions.
2. Mandatory system and environment rules (permissions, security).
3. Project-, workspace-, or repository-specific rules.
4. This skill and its coordination protocol.
5. Implementation preferences.

---

## When to use / when not to use

| Use a team when…                                                               | Do NOT use a team when…                                              |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Multi-perspective review (security, performance, tests) in parallel            | The task is sequential: each step depends on the previous result     |
| Investigation with **competing hypotheses** (debate to refute theories)        | Two or more members would need to edit **the same file**             |
| New modules/features with **distinct owners** and clear boundaries             | There are many step-by-step dependencies between the parts           |
| Cross-layer coordination (frontend, backend, tests), each layer with an owner  | The task is trivial, local, and reversible                           |
| Broad research with several independent fronts                                 | One source/direct contract already answers, no need to parallelize   |
| Broad-coverage audits (sweeping many files under distinct criteria)            | The parallelism gain does not cover the token and coordination cost  |

In the right-hand column, prefer a **single session** (sequential/trivial task) or a **single subagent** via `pelizzai-subagents` (isolated work that only needs to report back).

**Bridge to the bug track (`pelizzai-diagnose`):** a bug fix always runs **inline** — never parallelize the fix. What a team can take on is the **investigation** (Phases 1–3), with competing hypotheses in **read-only** roles, and only when ≥3 fixes have already failed or the hypotheses are independent of each other; the team investigates and reports, and Phase 4 (failing test + fix) returns to the main session.

---

## The two execution modes

| Dimension       | Teammates Mode (native)                                    | Subagents Mode (fallback)                                          |
| --------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Availability    | Claude Code with Agent Teams enabled                      | A callable and authorized delegation API                         |
| Communication   | Teammates use native messaging/mailbox                    | Inspect the API: direct messaging or coordinator-routed reports   |
| Coordination    | Shared task list + teammate self-coordination             | Coordinator plus any demonstrated runtime coordination tools     |
| Context         | Each teammate has its own window and persists in session | Inheritance and persistence depend on the API; verify both        |
| Token cost      | Measure actual context, model and activity                | Measure actual context, model and activity; do not assume cheaper |
| Best for        | Work that requires **dialogue/debate** among the members   | Parallel work where only each front's **result** matters           |

**Two-layer choice rule:** first **capability** (does the feature exist?), then **need** (do the members really need to talk to each other?). If members only need to report, consider Subagents Mode; claim a cost advantage only when comparable measurements support it.

---

## Capability detection and mode choice

Before assembling the team, determine the mode:

```text
1. Is the platform Claude Code?
   - No (Codex, Gemini CLI, Copilot CLI, etc.) → Subagents Mode (or the platform's subagent mechanism).
   - Yes → continue.

2. Is Agent Teams enabled? (heuristic — confirm what you can)
   - The feature is turned on with the env var CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1.
   - Check, in this order: the env var in the environment; then the "env" block of the project's
     settings.json (.claude/settings.json). Never read the user's global configuration
     (~/.claude/settings.json) to detect it — it may hold secrets/keys the skill has no reason to
     see; if the project sources do not confirm the capability, treat detection as indeterminate.
   - Enabled → Teammates Mode is POSSIBLE.
   - Disabled → Subagents Mode.

3. Do the members need to talk to each other (debate, mutual refutation, live hand-off)?
   - Yes, and the feature is enabled → Teammates Mode.
   - No → Subagents Mode (cheaper), even with the feature enabled.

Indeterminate detection: if the capability cannot be confirmed, state the limitation and recommend
Subagents as the more available/cheaper fallback. Ask whether the user accepts the fallback; do not
swap the ratified mode on your own.
```

**If the user explicitly asked for teammates but the feature is disabled:** explain how to enable it and offer the fallback. Do not enable it on your own without confirmation.

Detection never reads the global `~/.claude/settings.json`; if the user wants the flag there, they add it themselves (a safe merge would require reading it).

```json
// .claude/settings.json
{
	"env": {
		"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"
	}
}
```

> Windows + PowerShell environment (this user's case): even with Agent Teams enabled, **split-panes** mode requires tmux or iTerm2 and does **not** work in Windows Terminal, the VS Code integrated terminal, or Ghostty. On Windows, use the **in-process** display mode (the default). This does not prevent teammates — only the pane visualization.

```mermaid
flowchart TD
    A[Task that calls for a team] --> B{Is a team worth it?}
    B -- No --> Z[Single session or pelizzai-subagents]
    B -- Yes --> C[Decompose into roles and contracts]
    C --> D{Claude Code with Agent Teams enabled?}
    D -- No --> S[Subagents Mode]
    D -- Yes --> E{Do members need to talk to each other?}
    E -- Yes --> T[Teammates Mode]
    E -- No --> S
    T --> R[Roster + briefings + delegation]
    S --> R
    R --> V[Adversarial cross-check]
    V --> Y[Synthesis and conclusion]
```

---

## The coordinator's role

The coordinator is the **team lead** (Teammates Mode) or the **main session** (Subagents Mode). It
**orchestrates**: decomposes, delegates, crosses the lenses, and consolidates. It **never** implements a front
on its own, nor dispatches itself as the review's **blind spec lens** — it has already seen the
members' report and reasoning, so it cannot judge blind; the blind lens is always an independent
reviewer. In both modes, the rule is the same and non-negotiable:

<HARD-GATE>
Do not delegate a subtask to a member until you can answer, for **each** member:

1. **What** they will do (a single, clear objective).
2. **Why** this front exists and how it contributes to the global goal.
3. **What they depend on** (other members, files, decisions already made).
4. **What they deliver** (exact format of the return).
5. **How the result will be verified** (by whom and how).

If you cannot answer these five items for a member, **the decomposition is not ready yet** — go back and decompose further before delegating.
</HARD-GATE>

The five HARD-GATE items have a permanent home: each one maps to a briefing field and a roster column (see the mapping below). If the roster cell is empty, that member's decomposition is not ready yet.

**Write rule — applies to teammates and subagents:** the task's branch or worktree has a single
integration working tree. Worktree isolates the task from the main repo and does **not isolate agents
from each other** — what serializes writes is this rule, not Git. What concurrent writing may do
depends on the isolation ratified in the setup gate:

- `isolation: branch` — **one writer at a time**. The coordinator integrates contributions serially;
  implementers writing at the same time in the same working tree collide. Parallelism stays with
  what does not write: investigation, reading, review, and decomposition.
- `isolation: worktree` — fronts write in parallel **inside the task's single worktree**, as long as
  they touch **disjoint paths**. Disjointness is the **condition**, not advice: if a real conflict
  appears, the pair was not disjoint — replan the decomposition instead of forcing it. Never one
  worktree per member; it is one per task.

In both cases, review, stage, commit, and cursor remain serialized by the coordinator, and members
**do not commit**.

**Coordinator responsibilities:**

- Decompose the task into roles with clear boundaries (**disjoint** fronts/files to avoid conflict).
- Set the **number of members** from the decomposition (see below) — not from a magic number.
- Write a **self-contained briefing** per member (see the protocol below).
- Keep the **living roster** (who does what, why, state, dependencies, verification).
- Communication routing: monitor the mailbox (Teammates) or relay outputs between members in rounds (Subagents).
- Handle **member failures** (see its own section).
- Verify the results adversarially (cross-check, refutation).
- Synthesize everything into a single delivery, resolving divergences.
- Receive the **material gaps** the members name and take them to the human via
  `pelizzai-interview` (gap mode) **before the front continues** — one question at a time, with
  2–3 options and the recommended one. The coordinator groups and orders the gaps by dependency, but
  **consolidating is not deciding**: it chooses neither on its own nor for the member. The ratified
  decision goes back into the plan and the briefing before re-dispatch.
- Collect the domain-skill gaps flagged by the members and consolidate them into a **single** proposal at closeout (feeding the adoption-driven axis of `pelizzai-finish`); never create a skill mid-task. That is a different lane: a domain-skill gap does **not** stop the front; a material gap does.
- Decide on completion and shut down the members.

### How many members

The number of members is **not arbitrary**: it is the number of **disjoint fronts** (or competing lenses/hypotheses) that survive decomposition (`Structured Decomposition`) and actually advance in parallel, capped by cost. One front per member; if two fronts share files or depend on each other serially, they **merge** into one member. The 3-to-5 range is typical, **not** a quota to fill.

### Living roster

Keep — and update — a table of the team's state. It is the coordinator's mental model of **who does what** and mirrors the five HARD-GATE items:

```text
| Member       | Role                     | Front / why                   | Own files                 | Depends on | Deliverable          | Verification             | State        |
| ------------ | ------------------------ | ----------------------------- | ------------------------- | ---------- | -------------------- | ------------------------ | ------------ |
| researcher   | Investigate hypothesis A | cause of the early disconnect | logs/, src/net/ (read)    | —          | cause report         | cross-check w/ refuter   | in progress  |
| backend      | /sessions endpoint       | persist the user session      | src/api/sessions.*        | —          | diff + tests         | reproduction by QA       | pending      |
| sec-reviewer | Audit authentication     | session/token risk            | (read) src/auth/          | backend    | findings w/ severity | coordinator review       | blocked      |
```

HARD-GATE → roster mapping: item 1 → Role/Front; item 2 → Front / why; item 3 → Depends on; item 4 → Deliverable; item 5 → Verification.

In Teammates Mode, this roster mirrors the **shared task list** (which has the same states: pending, in progress, completed, with dependencies). In Subagents Mode, the roster is **your** list — there is no native shared list.

---

## Coordinator reasoning

The coordinator reasons deliberately through the planning and delegation phase. Recommended pipeline:

```text
Structured Decomposition   (split into cohesive roles, contracts, and dependencies)
→ Plan and Execute         (order, assign, define checkpoints)
→ [delegation to the members]
→ Evidence Synthesis       (cross and reconcile heterogeneous/conflicting deliverables),
                           with Verification (including cross-check via independent runs) as auxiliary
```

- Use **Constraint Satisfaction** when there are hard requirements, compatibility, security, or prohibitions that all members must respect.
- For investigation, the coordinator runs **Root Cause Analysis** and distributes **competing hypotheses** among the members (each one defends/refutes a theory).
- Load the dominant technique and only auxiliaries that fill distinct gaps; do not distribute
  techniques by quota or as decorative roles.

Each **member** reasons too: the briefing names the technique that serves their subtask (see the delegation protocol).

---

## Team composition: role catalog

Choose roles with boundaries that do not overlap; give each lens/hypothesis its own member. Implementation roles are SPECIALISTS by area (named by area, carrying the complete domain-skill package of that area), with fronts still disjoint by file.

Read [references/role-catalog.md](references/role-catalog.md) when you choose the roles (the catalog of roles, mandates, and suggested reasoning techniques).

---

## Per-member delegation protocol

For each member, deliver a **self-contained briefing**: the member has not seen this conversation and context is never inherited. It carries the objective, the front's role in the global mission, scope and out-of-scope, disjoint own files, required context, the **COMPLETE** domain-skill package of the role's area, the dependencies, the delivery contract, the success criterion, the verification, the no-commit rule, the safe harbor, the material-gap sentence (name the gap and return `NEEDS_CONTEXT`), and the restrictions — each HARD-GATE item maps to a briefing field.

Read [references/briefing-template.md](references/briefing-template.md) when you write a member's briefing (the template with the HARD-GATE mapping and why each field matters).

---

## Teammates Mode (native)

Use when Agent Teams is enabled **and** the members need to talk to each other. The lead names the teammates, populates the shared task list, and routes through the mailbox; the coordinator compensates for the feature's experimental limitations (no `/resume` for in-process teammates, lagging task status, slow shutdown).

Read [references/teammates-mode.md](references/teammates-mode.md) when you create or run teammates (enabling, creating and naming members, task list, `SendMessage`, plan approval, model/effort, display, hooks, shutdown, and the limitations to compensate).

---

## Subagents Mode (fallback)

Use when Agent Teams is not available, or when the members only need to report (no dialogue). Here **the coordinator is the entire infrastructure** that Agent Teams would provide natively: the roster is **your** list, communication is routed by you in rounds, and each round or verifier is a NEW SPAWN with no memory.

Read [references/subagents-mode.md](references/subagents-mode.md) when you assemble or run the team in this mode (agent API and write capability, parallelism, simulated communication rounds, adversarial verifiers, file-conflict rules). To delegate to a **single** isolated subagent (not a team), use the sibling skill `pelizzai-subagents`.

---

## Handling member failures

Applies to both modes. The coordinator never concludes silently with a front left open.

```text
- A member fails or returns outside the contract:
  → inspect its status; re-brief with stricter instructions or reduce the scope.
- A member stalls or takes longer than expected:
  → use available status/messaging tools to distinguish slow work from termination.
  → interrupt/shut down when appropriate and verify the prior writer has stopped.
  → only then replace or reassign its writable territory; never spawn a second writer
    merely because the first is slow. Without termination evidence, keep the territory owned.
- A front proves unviable:
  → the coordinator replans the decomposition or redistributes the front to another member
    (it neither forces nor ignores) — it never implements the front itself.
```

Anchor the recovery in *critique and refine* (fix a failed deliverable) and *plan and execute* (replan when the decomposition does not hold).

---

## Verification and synthesis

Member results are **not** truth until they are cross-checked.

- **Cross-check:** confront deliverables that overlap; conflicting findings trigger a refutation round (Subagents Mode) or a debate via `SendMessage` (Teammates Mode).
- **Adversarial verification:** prefer that **another** member (or a dedicated verifier) try to take down a conclusion, rather than the author confirming it.
- **Cross-check via independent runs (Verification):** when several members reach the same result through independent paths, the convergence increases confidence — but it does not replace a real test/source.
- **Per-task review (one dispatch, both verdicts):** every implementation deliverable goes through the `pelizzai-review` task review — ONE independent reviewer whose template forms the **spec verdict** against the contract BEFORE reading the member's report, then the **quality/evidence verdict** verifying the claims with fresh proof. The coordinator dispatches the reviewer — it never grades its own delivery —, crosses the two verdicts and, on conflict, decides with its own evidence or escalates. The truly blind spec lens runs on the final range, in its own dispatch. What is proportional is each rubric's **depth**, never the review's existence.
- **Evidence gate:** before accepting an **implementation** deliverable, apply `pelizzai-verify` — check the **git diff** and run the test commands yourself, or accept output + exit code from **whoever ran the check** (the quality/evidence lens, an independent reviewer — never the author); the member's report, including output the member pasted itself, is never evidence.
- **Synthesis:** cross the deliverables with `Evidence Synthesis` and produce **one** delivery, making clear what is consensus, what was resolved divergence, and what remains open.
- **Deadlock:** if the confrontation does **not** converge, the coordinator does **not** force an artificial consensus: it decides by the task's dominant criterion (invoking `Decision Making`) and, when the choice belongs to the user or the impact is high, **escalates via `pelizzai-interview`** — naming the gap, with the positions turned into 2–3 real options, the recommended one, and each one's trade-off.

Apply the **effort budget**: verification depth is proportional to the change's risk.

---

## Budget and sizing

```text
- The number of members is DERIVED from the decomposition (one disjoint front = one member), not a quota.
- 3 to 5 members cover most flows; ~5 to 6 tasks per member keeps everyone productive.
- Token cost scales ~linearly with the number of members (Teammates is the most expensive).
- Grow the team size only when the work actually gains from more simultaneous fronts.
- Three focused members usually outperform five scattered ones.
```

---

## Anti-patterns

```text
- Assembling a team for a sequential, trivial, or single-source task.
- Two members editing the same file (guaranteed overwrite).
- A vague briefing, or assuming the member has the conversation history.
- Delegating a writing role to a read-only agentType (Explore/Plan do not edit).
- Assuming continuity across agents without checking the API; reusing an author's context for a supposedly blind review.
- The coordinator starting to implement instead of delegating, waiting, and synthesizing.
- The coordinator dispatching itself as the blind spec lens (it has already seen the report) — the blind lens is always an independent reviewer.
- Handing the implementer's report to the blind spec lens, or assembling a member without the complete package of domain skills for its area.
- A member filling in, by default, convention, or "reasonable inference", a product decision that is not in the briefing/plan/spec, instead of naming the gap and returning `NEEDS_CONTEXT`.
- The coordinator deciding the material gap (on its own or for the member) instead of taking it to the human via `pelizzai-interview` — consolidating the gaps is not deciding them.
- Accepting findings without adversarial verification.
- In Subagents Mode, expecting the members to coordinate on their own (they do not talk to each other).
- Using split-panes on Windows / Windows Terminal / the VS Code terminal / Ghostty.
- Leaving a task "in progress" blocking dependencies, without confirming completion (Teammates).
- Creating more members than the truly parallelizable work supports.
- Enabling Agent Teams in the user's `settings.json` without confirmation.
- Shutting the team down before validating the completion criteria, or concluding with tasks/the roster still open.
```

---

## Operational flow at a glance

```text
1. Assess whether a team adds real value. If not, use a single session or `pelizzai-subagents`.
2. Decompose — *structured decomposition* — into roles, contracts, and disjoint fronts.
3. Derive the number of members from the fronts and detect capability; choose the mode (Teammates vs. Subagents).
4. Build the roster (the 5 HARD-GATE items per member) and write a self-contained briefing.
5. Delegate (spawn), in parallel when independent, with user confirmation.
6. Track the roster; monitor the mailbox (Teammates) or route outputs in rounds (Subagents).
7. Handle member failures; do not conclude with an open front.
8. Verify adversarially (cross-check / refutation) and synthesize with Evidence Synthesis.
9. Resolve divergences (or escalate the deadlock); conclude when the criteria are met and shut down the members.
```

---

## Integration

**Combines with:**

- `pelizzai-preferences` — the global layer instructed in each member's briefing (domain skills prevail).
- `pelizzai-subagents` — lightweight delegation to **one** isolated subagent (no team).
- `pelizzai-router` / `pelizzai-execute` — where the `team` mode arrives from (setup gate); `pelizzai-execute` defines the per-task cycle each front follows.
- `pelizzai-interview` — destination of the material gaps named by the members: the coordinator consolidates them and takes them to the human before the front continues.
- `pelizzai-verify` — the evidence gate before accepting an implementation deliverable.
- `pelizzai-discovery` / `pelizzai-plan` — where the team's task usually comes from.
