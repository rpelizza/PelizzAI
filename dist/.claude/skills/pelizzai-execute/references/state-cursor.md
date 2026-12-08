# State cursor — consumer and source mode

Depth behind `pelizzai-execute` §State and resumption: where the cursor lives, who writes it, and
how progress is recorded. The common invariants stay in SKILL.md.

**Consumer:** the cursor lives in `pelizzai/data/state.md` (template in
[templates/state.md](../templates/state.md)) — the template carries the fields; the doctrine is this
section. The cursor is **local per dev and git-ignored**: advance it with a plain file write after
each task; it is never staged and never committed — not with the task, not for `phase: blocked`,
not at the closure. The closure commit carries the history file, any ratified knowledge files,
and, in team mode, the deletion of the active task directory. After compaction, trust the state + `git log` (never
post-compaction memory, which re-dispatches an already completed task) and rebuild from the
state, the `plan:` file, and Git — printing the resume block first, per `pelizzai-continuity`
→ "After a compaction". A missing cursor is rebuilt by `pelizzai-resume`.

**Who writes the cursor.** The file is created by the first among `pelizzai-router` /
`pelizzai-isolate` / this skill that needs to write — writing is enough, **there is no
commit just to initialize it**: it is a local file, outside every commit. Then:
`pelizzai-router` (initial route decisions), `pelizzai-isolate` (branch/base-ref/base-sha/
isolation/worktree-path), this skill (`kickoff: ratified`, cursor/progress, and the
`delivered`→`done` reconciliation), and `pelizzai-finish` (`delivered` seal + `confirm:`).
A new task never inherits the previous one's decisions: reconcile the previous delivery and then
overwrite lane/kickoff/audience/spec/plan/isolation/execution-mode/commit-strategy/overlays/confirm
with the placeholders. The policy ratified in `pelizzai/profile.md` is not inheritance — it
pre-selects the recommendation the new task re-shows.

**Shared task events (`collaboration-mode: team` only).** When a consumer's `pelizzai/profile.md`
explicitly sets `collaboration-mode: team`, `pelizzai/data/state.md` still stays local per dev and
git-ignored; while the task is active, phase changes and blocks (`phase: blocked`) append an immutable event
file of type `phase` or `blocked` under
`pelizzai/data/tasks/<slug>/`, traveling in the next task commit by exact path (never `git add -A`);
with no task commit pending (e.g. entering `review`), the event is committed alone before final
validation. At `delivered`, the closure records the delivery in history and removes the active
task directory in the same metadata commit; there is no new event file to write there. See
[team-record.md](../../pelizzai-continuity/references/team-record.md#closeout-pelizzai-finish). In `solo` mode (or
when `collaboration-mode` is absent) and in source mode, never create `pelizzai/data/tasks/` or
event files.

**Source mode:** the cursor lives in the native plan/execution record. Advance it after each
commit, read the native plan for pending tasks, and rebuild from the record + Git; do not look
for/create state, a consumer plan file, or a cursor commit. Missing state is the contract, not a
divergence.

**Progress hygiene (consumer).** Record **one line per task** of the plan under `## Progress`
(`T<n> ✅ <sha|date> — short note if any`); long reports (QA, review, investigation, round
decisions) go to `pelizzai/data/reports/<YYYY-MM-DD>-<slug>-<topic>.md` (ignored) with the link
in the state, never pasted into the cursor's body. A lesson meant to outlive the task is marked
`- lesson(evolve): <imperative>` — `pelizzai-finish` sweeps these at closeout; an unmarked lesson
dies with the migration. In team mode, a resumed `chosen-handoff` claim is marked
`- resumed: <handoff>@<sha> steps 4-6 done <date>` once steps 4–6 of the teammate resumption
finish (`pelizzai-continuity` → `references/team-record.md`); resume preserves this line when it
merges fields. A cursor rebuilt for a renamed delivered branch carries `delivered-ref: <branch>`
(`pelizzai-resume`), which reconciliation reads in place of the recorded `branch` and removes once it finishes. At
`pelizzai-finish` §2b the cursor also records `destination:` (the exact 2a choice) for an
interrupted closeout. When `state.md` exceeds ~60 lines, propose
compacting once (advisory, same model as the cadence; it never blocks): the whole template is
~50 lines, so that threshold already exposes a bloated cursor. Apart from migrating an intact
block to `history/` (lossless), any condensation of content is propose-confirm.
