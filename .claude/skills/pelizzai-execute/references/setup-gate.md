# Sequential post-plan setup gate — detail

Depth behind `pelizzai-execute` §Sequential post-plan setup gate. SKILL.md keeps the invariants
(the gate always runs; one decision per turn; no product write before steps 0–4 are complete;
destination never from the profile). Read this file when you run the gate.

This gate always runs, because executing with a setup the user has not ratified reopens decisions
that belong to them.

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
   Read [capabilities.md](capabilities.md) before recommending modes.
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

**Saved defaults: one compact confirmation, and an offer to save.** This section owns the
contract; project defaults live in `pelizzai/profile.md` §Ratified execution defaults, written by
`pelizzai-onboard` or by the offer below, and never by an override.

- *Compact line.* When steps 1–3 and the roles this task dispatches all have a saved default, steps
  1–4 collapse into ONE confirmation that lists every value, each role with its model/effort, so the
  user sees what they ratify — e.g. "Use the project defaults — isolation: branch · mode: subagents
  · commits: granular · models: implementer X/high, task-reviewer Y/max, …? Confirm, or name the
  item to change." Confirming is the explicit answer to steps 1–4 and the per-role ratification of
  task-cycle §8; naming an item reopens only that item as the usual single question. When only some
  items are saved, ask the unsaved ones first, one at a time in gate-step order, and only then
  confirm the saved values in the compact line, last, so the user sees the whole setup before
  ratifying it; changing one item then reopens it under "A changed item has consequences". The
  compact line is the user's ratification, not the harness's: silence still does not count.
- *Never covered by defaults.* Item 0 (the plan's technical decisions) runs first and keeps its own
  handling; destination stays per task in `pelizzai-finish`.
- *Capabilities caveat.* A saved mode the capability check ([capabilities.md](capabilities.md))
  proves infeasible here is not offered silently: the line says so, names the cause once, and
  recommends a feasible mode in its place; that item is then answered like any unsaved one. A
  saved `worktree` still goes through the worktree feasibility check (`pelizzai-isolate`,
  capabilities.md) before the line offers it; if infeasible, the line says so and recommends
  `branch`, same pattern.
- *A changed item has consequences.* If the changed item alters which roles are dispatched (mode)
  or which modes are feasible (isolation), each affected item is asked one at a time (newly
  dispatched roles per task-cycle §8) before the gate closes.
- *Stale-defaults signal.* Before the compact line (or before asking unsaved items), read
  `Overrides since then` from `pelizzai/profile.md` §Ratified execution defaults. Absent field,
  placeholder `<n>`, or non-integer → treat as 0. When the value is **≥ 3**, recommend once that
  the saved policy looks stale and offer to revisit the defaults (one confirmation); never
  auto-apply a change. Declining the revisit leaves the counter as-is and continues the gate.
  Check the threshold once at entry against the profile in this checkout. An increment from
  2 to 3 on an unmerged task branch leaves the base at 2.
  Parallel branches can record the same increment and Git can merge them as one. Use the
  merged profile as stored for this advisory signal; there is no cross-branch tally.
- *Offer to save.* After the user's answers, if any of isolation/mode/commits/role-models is unsaved
  or differs from the saved default, offer ONE confirmation to save the answers as project defaults.
  It is separate from the task's own answers, never automatic. On yes, write those fields, set
  `Ratified on` to today and reset `Overrides since then` to 0. On a decline:
  - if at least one answered field **differed from a value already saved** in the profile
    (not merely filling an `<unset>` that had no prior default), write **only**
    `Overrides since then` as previous + 1 (keep `Ratified on` and every default intact);
  - otherwise leave the profile untouched.
  Answering differently for this task without a yes to save is the override; filling `<unset>`
  for the first time and then declining is not. Both a save and a counter-only increment are
  persistent edits on the task branch. Follow [pelizzai-isolate §6](../../pelizzai-isolate/SKILL.md)
  to checkpoint the profile or carry the gate edit into the first content commit in branch mode.
- *Explicit delegation.* Defaults never auto-confirm a new task unless the user explicitly delegates
  applying the policy; then steps 1–3 are recapped and step 4 (models) is still confirmed per
  task-cycle §8.
- *Source mode.* There is no `pelizzai/profile.md`: no defaults exist, there is nothing to save, and
  the native execution record is the task's memory, never a policy store — the gate runs item by item.
- *Resumption.* `kickoff: ratified` still honors recorded values without re-asking.

Rules: every option, recommendation, question, and confirmation of this gate is emitted in the
conversation's language (identifiers verbatim). The mode offers only options proven feasible by
the capability check; explain a relevant unavailable option once. **Squash-final only on explicit user request**; in `collaboration-mode: team`, when it is chosen,
tell the user once that, with no earlier push, the task will not appear on the board at all (closeout removes its record before the final push), and that `granular` is the choice for visibility (team record,
"Commit and push discipline"). The plan's content (the
WHAT) was already approved at the previous edge; this gate ratifies the HOW without hiding
several decisions behind a single "ok". Silence and recommendation do not count as an answer. Do
not write code, move a worktree, squash, or record final decisions until steps 0–4 are complete.
Branch base and name were already ratified before the spec/plan by `pelizzai-isolate`.

**Policy already ratified.** Reuse explicit answers in this conversation and project policies
whose recorded scope covers this task. Recap their origin instead of asking again. A preference
without standing authorization is a recommendation; it cannot approve a new scope or external
effect. Ask only unanswered decisions or a material departure from the authorized policy. Step 4 is the
exception: `role-models-default` and earlier answers only pre-select the recommendation, and every
dispatched role is ratified on every task (task-cycle §8) — individually, or through the compact
confirmation above, which names each role's model/effort.

If the signals diverge from the policy, explain the divergence in the recommendation. An override
keeps the saved defaults and `Ratified on` intact and, when the user declines the save offer after
such a difference, only increments `Overrides since then` (see *Offer to save*); changing the
saved policy itself still requires the separate save confirmation above. In source mode, use the
native execution record as the task's memory, never as inherited authorization.

**Teammate handoff (`collaboration-mode: team` only).** On resumption from a teammate handoff via
`pelizzai-resume`, recap items 0 (technical decisions) and 3 (`commit-strategy`) from the versioned
task record without re-asking, and ask only machine/account-local items 1 (`isolation`), 2
(`execution-mode`), and 4 (`role-models`) — see [team-record.md](../../pelizzai-continuity/references/team-record.md).
Skipped in `solo` and source mode. When `task.md` still holds `commit-strategy: pending` (the
handoff happened before the gate), step 3 is asked, not recapped.

**Applying the isolation — invoke `pelizzai-isolate` (POST-ratification).** Only after EVERY step
of the gate has its answer — 0 through 4, where step 4 skips only the implementer in inline
mode (the session executes); applying anything before every dispatched role has its answer
would start Task 1 without a ratified model and effort. Then apply the choice through `pelizzai-isolate` §6: `branch` keeps
the current branch; `worktree` moves that **existing branch** (never a new one from the base) and carries the git-ignored cursor,
already holding the gate decisions, into the worktree, where that copy becomes the live one.
The clean-tree check follows §6, including its branch-only exception for a pending profile edit.
Worktree does not authorize concurrent
writers on paths that overlap — parallel writing inside the single worktree requires DISJOINT
PATHS (canonical rule: [capabilities.md](capabilities.md) → "Isolation and parallelism"). Any `squash-final` happens **before** final review/tests/`validated-head`;
`pelizzai-finish` never rewrites content or history after the seal.

**Record (only after completing the gate).** Write isolation/execution-mode/commit-strategy and the
marker `kickoff: ratified <YYYY-MM-DD>` to the consumer state (`pelizzai/data/state.md`) or, in
source mode, to the native execution record with the same keywords. With a worktree, these gate
decisions go to the main checkout's cursor BEFORE it is copied into the worktree; afterwards every
write goes to the worktree's live copy. In `collaboration-mode: team`, also write the ratified
`kickoff` and `commit-strategy` into `pelizzai/data/tasks/<slug>/task.md`, which the planning
checkpoint committed with both `pending` (in the worktree's copy when there is one). Make that edit only after
the isolation is applied and its clean-tree check has passed, so that it is Task 1's own
change: it travels in Task 1's commit by exact path, never in a metadata-only commit. `task.md` is
editable fixed metadata; events stay immutable. On a real resumption with
values already ratified and recorded (`kickoff: ratified`), honor them without re-asking.
Writes/review/commit on the working tree are serialized.
