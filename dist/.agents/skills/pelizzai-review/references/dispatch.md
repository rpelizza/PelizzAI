# How to dispatch the reviewer — slots, packages, degradation

Depth behind `pelizzai-review` §How to dispatch the reviewer. SKILL.md keeps the invariant (an
independent reviewer, always; a declared degradation, never silent); this file holds the slots the
coordinator fills and the helper commands.

Templates: per task [task-reviewer.md](task-reviewer.md); on the final range
[spec-reviewer.md](spec-reviewer.md) and [code-reviewer.md](code-reviewer.md). The independence and
degradation rules are in SKILL.md. Fill in with:

```text
- Description: what was built.
- Requirements/Plan: what it should do (task text or plan path in pelizzai/plans/).
- Implementer's report: the author's claims (tests run, proof, plan deviations). It goes to the
  task reviewer (whose template forms the spec verdict BEFORE reading it) and to the final range's
  quality/evidence lens. NEVER to the final range's blind spec lens — that one judges the code
  against the contract, without the narrative.
- Diff to review:
  - Per task → generate `review-package --working-tree`. The package contains,
    separately, `git diff --cached`, `git diff`, and the content of the untracked files. Do not use a range:
    the task has not been committed yet, and an empty range would hide all the work.
  - Final review → generate `review-package <base-sha> <HEAD_SHA>` and use the committed range.
    `base-sha` comes from the consumer `state.md` or the native execution record; do not rediscover the base.
- DOMAIN SKILLS for the area (pasted; the pasting rule is owned by `pelizzai-team` →
  `references/briefing-template.md` "The domain-skill package"). They fill the `{DOMAIN_SKILLS}` slot **of both
  templates**: the blind spec lens receives diff + spec/plan + domain skills; the quality/evidence lens
  receives the same skills plus the report. In a consumer, also paste the applicable acceptance
  criteria of `pelizzai/data/verification-standard.md` into the `{VERIFICATION_STANDARD}` slot of
  every dispatched template (`task-reviewer.md` per task; `spec-reviewer.md` and
  `code-reviewer.md` on the final range) — the reviewer judges against what "correct" means HERE, not against taste (see
  `pelizzai-evolve`); a criterion read but not pasted never reaches the reviewer. File absent:
  write `none — standard absent`, propose creating it from the `pelizzai-evolve` template, and ask
  the reviewer to flag the gap. Source mode:
  write `none — source mode`. A domain skill promised but not pasted is a blind lens
  without a contract. With no coverage for the area, write `none` and ask the reviewer to say so in
  its verdict (the reviewer-slot half of the owner's no-coverage rule; members flag the gap in
  their return instead).
- Lenses: the lens files whose signal is in the diff (§Lenses by signal), pasted into the
  `{LENSES}` slot of `task-reviewer.md` / `code-reviewer.md`; `none — no signal` otherwise.
- Re-review rounds only: the fix delta, separate from the rest (§Re-review of a fix).
- Final range only: the risk register for the `{RISK_REGISTER}` slot of `code-reviewer.md` — the
  file in a consumer, the pasted entries of the execution record in source mode, or `none`.
- Cross-cutting skills/overlays recorded in the state/execution record (pasted) — frontend, security,
  documentation, or any other applicable constraint is also part of the review contract.
```

Use `pwsh scripts/review-package.ps1 --working-tree` or
`sh scripts/review-package.sh --working-tree`. The helper writes a unique name into the consumer's
gitignored handoff dir, or into the system temp in source mode; pass that file to the reviewer. The
`<BASE> <HEAD>` mode is used in the delivery's final review; outside the lifecycle, only when the
user explicitly asked for a standalone range.

