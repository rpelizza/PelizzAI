# Per-member briefing template

For each member, deliver a **self-contained briefing**. Do not rely on context inheritance. In
plan execution, use `task-brief.*` only with a compatible persistent Markdown plan; a native plan
uses pasted content. Handoffs live in the consumer's gitignored path, or in temp in source mode.

```text
Briefing for [member name] — role: [role named by AREA, e.g., backend-implementer]

- Objective: [a single, clear outcome]                                (HARD-GATE 1)
- Global mission and this front's role: [the team's goal in one sentence
  + why this subtask exists and how it contributes]                   (HARD-GATE 2)
- In scope: [what is included]
- Out of scope: [what is out — avoids overlap with other members]
- Own fronts/files: [disjoint set; who else does NOT touch here]
- Required context: [paths, contracts, decisions already made, spec links,
  project conventions — everything, because the member has not seen this conversation]
- Relevant local rules/skills: assemble a SPECIALIST — paste the **COMPLETE** package of domain
  skills for the role's **AREA** (rules in "The domain-skill package" below — this template is
  their single owner)
- Global layer: apply `pelizzai-preferences`; on
  conflict, the DOMAIN SKILLS pasted above and the project rules PREVAIL over them
- Dependencies: [what needs another member; what can start now]        (HARD-GATE 3)
- Reasoning: suggested primary technique: [see role-catalog.md]
- Delivery contract: [EXACT format of the return — e.g., list of findings with
  severity and file:line; diff + test output; report with sections X/Y/Z]  (HARD-GATE 4)
- Success criterion: [how the member itself knows it finished correctly]
- Verification: [how and by whom the result will be checked — e.g., cross-check by
  another member; refutation round; test reproduction by QA]           (HARD-GATE 5)
- Commit (writing roles): do NOT commit; leave the work in the working tree —
  the coordinator consolidates after the reviews
- Safe harbor: it is always OK to stop and say "this is too hard for me" — bad work is
  worse than no work; you will not be penalized for escalating (report BLOCKED)
- Material gap (canonical sentence, in the briefing TEXT): if a requirement, scope, UX,
  architecture, data, security, or acceptance item is not written in this briefing, the plan, or
  the spec, STOP, NAME the gap (what is missing + what it changes + 2–3 options with the
  recommended one), return `NEEDS_CONTEXT`, and declare it also under `Deviations from plan:`.
  You do not fill it in by default and you do not talk to the user — the coordinator is who takes
  the decision to the human, via `pelizzai-interview` (gap mode)
- Restrictions/prohibitions: [do not touch X; do not run Y; do not publish; read-only]
```

## The domain-skill package (single owner of the pasting rule)

Every briefing and every reviewer slot that depends on the project's patterns carries the package;
`pelizzai-subagents`, `pelizzai-execute`, `pelizzai-review` and `references/role-catalog.md` point
here instead of restating it. In plan execution the procedure that builds the package (catalog
read, `overlays:`, the Active rules of `learnings.md`) is `pelizzai-execute` →
`references/skill-package.md`.

```text
- Source: the `pelizzai/domain-skills.md` catalog in a consumer; the source repo's rules/skills in
  source mode.
- Paste the OPERATIONAL POINTS, not just the names: the member (or reviewer) has an isolated
  context and never inherits yours — a rule you read but did not paste never reaches the work.
- COMPLETE package of the role's AREA, not only the skills that seem to apply to the specific
  task. In doubt whether a catalog skill belongs to the area, include it: the cost of including
  is lower than the cost of ignoring a project rule. The area defines the package; it does not
  widen the files the member may write (fronts stay disjoint by file).
- No covering skill for the area — two roles, two conducts:
  * MEMBER (implementer/investigator): the briefing says so, and the member flags the gap in the
    return: `DONE_WITH_CONCERNS` when coverage is missing but the task can proceed;
    `NEEDS_CONTEXT` when the missing coverage leaves a decision the briefing does not settle (gap
    rule, `pelizzai-interview`). Execution does not stop for a coverage gap alone and nobody creates a skill mid-task. The
    coordinator accumulates the gaps for one proposal at closeout (`pelizzai-execute` →
    `references/skill-package.md`).
  * REVIEWER slot (`{DOMAIN_SKILLS}` of the `pelizzai-review` templates): write `none`, and the
    reviewer says in its verdict that no domain skill covered the area.
- Priority when sources conflict: explicit request and project rules > domain skills > applicable
  overlays > generic preferences/reasoning; a material conflict goes up to the coordinator.
```

**Why each field matters:**

- _Global mission and this front's role_ gives the member the framing the history would have given — without it, they decide boundaries blind.
- _Own fronts/files_ prevents the anti-pattern of two members overwriting the same file.
- _Delivery contract_ lets the coordinator **synthesize** without reinterpreting heterogeneous formats.
- _Success criterion_ (the member's self-check) is distinct from _Verification_ (how the coordinator/another member checks the result) — the two fields do not substitute for each other.
