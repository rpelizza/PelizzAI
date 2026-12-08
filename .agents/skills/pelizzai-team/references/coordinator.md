# The coordinator — responsibilities, member count, living roster, operational flow

Depth behind `pelizzai-team` §The coordinator's role. SKILL.md keeps the HARD-GATE and the write
rule; this file holds the rest.

**Coordinator responsibilities:**

- Decompose the task into roles with clear boundaries (**disjoint** fronts/files to avoid conflict).
- Set the **number of members** from the decomposition (see "How many members" below) — not from a magic number.
- Write a **self-contained briefing** per member (SKILL.md § Per-member delegation protocol).
- Keep the **living roster** (who does what, why, state, dependencies, verification).
- Communication routing: monitor the mailbox (Teammates) or relay outputs between members in rounds (Subagents).
- Handle **member failures** (SKILL.md § Handling member failures).
- Verify the results adversarially (cross-check, refutation).
- Synthesize everything into a single delivery, resolving divergences.
- Receive the **material gaps** the members name and take them to the human via
  `pelizzai-interview` (gap mode) **before the front continues**; consolidating is not deciding.
  The ratified decision goes back into the plan and the briefing before re-dispatch (path:
  `pelizzai-execute` → `references/task-cycle.md` §0).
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
