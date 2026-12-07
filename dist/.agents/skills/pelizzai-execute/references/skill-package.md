# Build the skill package (all three modes)

Depth behind `pelizzai-execute` §Build the skill package. The pasting rule itself (operational
points not names, the complete AREA package, in doubt include, and the no-coverage conduct of
member and reviewer) is owned by `pelizzai-team` → `references/briefing-template.md` "The
domain-skill package"; this file is the coordinator's procedure for assembling what gets pasted.

The package is built in every mode: a task executed without the project's domain skills is judged
against rules the executor never saw.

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
   use the repo's own rules and do not create `pelizzai/` for this. Consumer with no
   `pelizzai/data/learnings.md` (for example the bootstrap was declined): the briefing states "no
   active rules" and the request proceeds without creating the declined artifacts.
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

In the consumer, a missing catalog goes back to `pelizzai-onboard`, unless the user already
refused that bootstrap in this task (recorded in the consumer state): onboard says declining does not
block the request, so proceed without a catalog package and do not reopen the gate. In source mode, absence is the
contract — the domain-skill proposal gate does not run; domain rules, if any, live in the native
execution record. When the plan arrived via PRD/issues (without passing through
`pelizzai-plan`/`pelizzai-discovery`) and the stack is not covered by the consumer's
catalog, the post-plan setup gate pulls the proactive domain-skill proposal
(recommend-and-ratify; owner: `pelizzai-router`/
`pelizzai-plan`/`pelizzai-onboard`) before Task 1 — this skill does not re-specify it,
only guarantees that that path does not skip it.
