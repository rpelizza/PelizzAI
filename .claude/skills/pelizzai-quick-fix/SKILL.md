---
name: pelizzai-quick-fix
description: "Make a local, low-risk tweak with no spec or plan. Use for 'change this text', 'swap the color', 'rename the button', a constant, a field on an existing screen, or an obvious config. Not for broken behavior (pelizzai-diagnose) or open design trade-offs (pelizzai-discovery)."
---

# PelizzAI Quick Fix

## Goal

A lean path for trivial changes. It avoids the cost of design + plan when there is no architecture
decision to make — **without** giving up an isolated branch, verification, and closeout.

**Announce at start**, in the conversation's language: that you are using the PelizzAI Quick Fix skill for this one-off tweak.

> **Principle:** trivial ≠ sloppy. Skip the design, not the discipline.

## Criteria without hard counts

It is a `quick-fix` when the change:

```text
- goal and acceptance are unambiguous;
- the change is local, cohesive, reversible, and low-risk;
- it does NOT create a public surface — a new route, command, endpoint, API, or config — nor
  changes a business rule or decides architecture (a button, field, or label on an existing
  screen is NOT a public surface: it is a tweak);
- proof and rollback are direct;
- the expected diff is small enough that a formal review would add no material signal
  (~1 file and <~50 lines are the typical scale signals, not hard limits).
```

Lines and files help detect growth, but they never decide alone. Clear acceptance is an ENTRY
criterion of the quick-fix, never a reason for promotion. Promote only when something new appears:
a NEW public surface/contract with clear acceptance → `bounded` lane and a compact plan; a real
design decision or uncertainty → `standard`/`exploratory` and proportional discovery. In doubt
between tweak and bounded, recommend `tweak` at kickoff — promoting later is cheap; a plan to swap
a button is not. Something **broken** goes to `pelizzai-diagnose`.

## Process

`pelizzai-router` computes the recommendations for this tweak; this head skill is the sole emitter
of the setup. A tweak uses the **compact one-line confirm** — not the post-plan gate's question
menu. `pelizzai-isolate` discovers the base and proposes the name WITHOUT a stop of its
own (a base with no unambiguous candidate still stops there); the head skill presents everything
in one line, with the decisions visible and named, and waits:

`Kickoff: quick-fix on branch <type>/<slug> @ <base-ref> (<short-sha>) — isolation: branch · mode: inline · commits: granular. Ok? (overrides: worktree · subagents/team · squash-final · different name/base)`

When the route will dispatch a subagent, its model and effort travel inside this same line (`subagent <role>: <model>/<effort>`, recommended one first, no extra stop) and are recorded per `pelizzai-execute` → `references/task-cycle.md` §8; an inline route adds nothing. If the diff later promotes the tweak to an independent review, the reviewer's model and effort are asked in one line before that dispatch, with the same record.

The line is emitted in the conversation's language — the template above fixes the STRUCTURE and
the technical identifiers (branch, refs, decision names stay verbatim), not the prose around them.

One "ok" ratifies base, name, and the three decisions at once; a named override adjusts only that
item and keeps the rest. **Silence is not an ok:
without the affirmative answer, HOLD THE TURN — no branch, no edit.** "The user already told me to
skip the process" is the rationalization this line exists against: what they waived was spec and
plan, which the tweak never had; the one-line confirm is the part that cannot be waived by
implication. A run with nobody to answer stops here by design. Only then is the branch
created. Do not scatter this line across separate questions: the one-decision-per-turn menu
belongs to the post-plan gate of the tracks with a plan. Under a closed briefing (SUBAGENT-STOP / TEAM-MEMBER-STOP),
open no gates: apply the briefing and escalate to the coordinator whatever requires a decision.

```text
1. Branch — pelizzai-isolate discovers the base and proposes `<type>/<slug>`; ratification
   happens in the compact confirm above and only after it is the branch created (never on a
   protected branch). With the `worktree` override, the branch is created with `git switch -c`,
   the stamp of the previous delivery's reconciliation lands on it, and `pelizzai-isolate` §6 moves it to the
   worktree — never a `git worktree add -b` from the base.
2. Local rules — in a consumer, check `pelizzai/domain-skills.md` AND the **Active rules** of
   `pelizzai/data/learnings.md` (the short section only; the Incident log is not read here); in
   source mode, use the repo's own rules/skills. Follow only those applicable to the area.
3. Record the ratification (after the compact confirm's "ok") — write the marker `kickoff: ratified <YYYY-MM-DD>`
   (with `isolation`/`execution-mode`/`commit-strategy` ratified) BEFORE the first product write;
   this head skill is its sole owner in the `tweak` track (`pelizzai-router` §5). Without the marker, in a consumer with
   the writegate installed, its Rule B (defined in `pelizzai-onboard` `references/hooks.md`) blocks the write.
4. Change + minimal verification — every changed line must trace directly to the request
   (a line without a trace is scope creep: remove it or escalate). Choose the bucket honestly:
   - Testable behavior (constant, condition, return value): pelizzai-tdd — smallest failing test first, then the change.
   - Behavior-preserving refactor (rename/extract/inline): do NOT fabricate a RED — ensure characterization/a green suite first, refactor in a small step, and run the same proof after.
   - Config/IaC/migration: use validate/plan/dry-run and check compatibility/rollback; unit tests only for separable logic.
   - UI/CSS/visual state: mandatorily apply pelizzai-interface and use the proportional visual
     proof defined there; TDD enters only if there is behavior.
   - Documentation, label, or copy: lint/links/build-render or proportional static inspection; nothing to unit-test.
   Do not self-classify a behavior change as "cosmetic"/"config" to skip the test.
5. Prove the working tree — run the proof selected above and, when there is executable code, the
   project's relevant suite. Fix before consolidating.
6. Commit the **content** with exact paths (plus the `pelizzai/data/history/` file stamped by the
   previous delivery's reconciliation, if one is still uncommitted — on a worktree it was already
   checkpointed by `pelizzai-isolate` §6) and a definitive message
   `<type>(<scope>): <description>`. A quick-fix already produces a single content commit (plus, on a worktree, the §6 checkpoint of the
   history stamp); do not create
   WIP nor leave a squash for `pelizzai-finish`.
7. Seal and close — run `pelizzai-verify` against that HEAD, record
   `validated-head` only after success, and invoke `pelizzai-finish`: a consumer adds
   only the metadata closure (the task's history file; the cursor stays local);
   source mode closes the execution record without a closure file/commit.
```

> The tweak track skips formal review only while it stays low-risk, cohesive, and without a new
> surface/rule. The adequate proof + Verification cover the closeout. If the diff reveals risk,
> promote the lane and apply `pelizzai-review` before consolidating.

---

## Red flags

```text
Never: treat as quick-fix something that creates a new surface or changes a business rule; promote
       to bounded/plan just because the acceptance is clear (clear acceptance is an entry
       criterion, not a promotion trigger); scatter the compact confirm across separate questions;
       skip the isolated branch ("it's just a tiny bit of text" — the protected-branch gate applies
       all the same); skip the verification; insist on the light path after the change has grown
       (escalate to feature).
```

---

## Integration

**Routed by:** `pelizzai-router` (track `tweak`).

**Uses:** `pelizzai-isolate`, local rules/skills, `pelizzai-tdd` only for behavior, `pelizzai-interface` as the mandatory overlay
for UI, `pelizzai-verify`, and `pelizzai-finish`.

**Escalates to:** `pelizzai-plan` for bounded, `pelizzai-discovery` when there is a
design decision or uncertainty, or `pelizzai-diagnose` when it is a bug.
