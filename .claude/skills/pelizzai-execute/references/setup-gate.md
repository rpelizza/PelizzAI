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

Rules: every option, recommendation, question, and confirmation of this gate is emitted in the
conversation's language (identifiers verbatim). The mode offers only options proven feasible by
the capability check; explain a relevant unavailable option once. **Squash-final only on explicit user request**. The plan's content (the
WHAT) was already approved at the previous edge; this gate ratifies the HOW without hiding
several decisions behind a single "ok". Silence and recommendation do not count as an answer. Do
not write code, move a worktree, squash, or record final decisions until steps 0–4 are complete.
Branch base and name were already ratified before the spec/plan by `pelizzai-isolate`.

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
(`execution-mode`), and 4 (`role-models`) — see [team-record.md](../../pelizzai-continuity/references/team-record.md).
Skipped in `solo` and source mode.

**Applying the isolation — invoke `pelizzai-isolate` (POST-ratification).** Only after EVERY step
of the gate has its answer — 0 through 4, where step 4 skips only the implementer in inline
mode (the session executes); applying anything before every dispatched role has its answer
would start Task 1 without a ratified model and effort. Then apply the choice through `pelizzai-isolate` §6: `branch` keeps
the current branch; `worktree` moves that **existing branch** (never a new one from the base) and carries the git-ignored cursor,
already holding the gate decisions, into the worktree, where that copy becomes the live one.
Both start implementation with a clean working tree. Worktree does not authorize concurrent
writers on paths that overlap — parallel writing inside the single worktree requires DISJOINT
PATHS (canonical rule: [capabilities.md](capabilities.md) → "Isolation and parallelism"). Any `squash-final` happens **before** final review/tests/`validated-head`;
`pelizzai-finish` never rewrites content or history after the seal.

**Record (only after completing the gate).** Write isolation/execution-mode/commit-strategy and the
marker `kickoff: ratified <YYYY-MM-DD>` to the consumer state (`pelizzai/data/state.md`) or, in
source mode, to the native execution record with the same keywords. With a worktree, these gate
decisions go to the main checkout's cursor BEFORE it is copied into the worktree; afterwards every
write goes to the worktree's live copy. On a real resumption with
values already ratified and recorded (`kickoff: ratified`), honor them without re-asking.
Writes/review/commit on the working tree are serialized.
