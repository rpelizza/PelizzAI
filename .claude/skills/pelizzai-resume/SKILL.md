---
name: pelizzai-resume
description: "Continue where work left off. Use after an interruption, crash, orphaned worktree, wrong directory, or when Git and the task record disagree — 'continue where we stopped', 'where were we'. Reconciles read-only; never stashes without confirmation, resets, or deletes. Not for saving context — that is pelizzai-continuity."
---

# PelizzAI Resume

## Purpose

Rebuild reality without losing work and without turning every divergence into a Git menu.

**Announce**, in the conversation's language: that you are using the PelizzAI Resume skill to reconcile the record with Git without losing WIP.

## 1. Read-only diagnosis

Do not write or move WIP until the divergence is classified:

```bash
git rev-parse --show-toplevel
git status --short --branch
git branch --show-current
git worktree list --porcelain
git log --oneline -10
git stash list
```

Read `project`, `branch`, `base-ref`, `base-sha`, `validated-head`, `confirm`, `isolation`,
`worktree-path`, `phase`, the progress, and `next` from the consumer `state.md` or the native
execution record. While a worktree exists, the cursor copy inside `worktree-path` is the live one
and the main checkout's copy may lag (see `pelizzai-isolate` §5). Only
when `collaboration-mode: team` is set in the consumer's `pelizzai/profile.md`, also inspect
`pelizzai/data/tasks/<slug>/task.md` and its event files on the branch (ignored in
`solo`/absent mode and source mode; full contract in
[team-record.md](../pelizzai-continuity/references/team-record.md)). When resuming an active team
task with handoffs, apply [the handoff selection rule](../pelizzai-continuity/references/team-record.md#selecting-the-current-handoff)
before any cursor write or continuation, including when the same task already has a local cursor.
The selection runs over all candidates BEFORE the recipient filter; while several remain with no
`chosen-handoff` claim settling it, nobody takes over: ask the user which one to use and wait. Only
then does the qualifying test apply to the settled one (a `chosen-handoff` claim does not
disqualify its own author resuming it; for anyone else it supersedes like any claim — team record); if it fails, the "teammate task without
handoff" row applies. The current owner (the latest applicable `claim`/`handoff` names the person
resuming, by creation or by their own claim, once the handoff selection has settled) is never made
to wait: they continue their own task normally
([team record](../pelizzai-continuity/references/team-record.md), "The current owner is
never made to wait"). Missing state in source mode is normal. Separate:

| Class | Example | Conduct |
| --- | --- | --- |
| wrong directory | record points to a valid worktree, but the command ran in the main repo | switch to the correct path; zero writes |
| lagging cursor | Git/commits are coherent and the record lost progress | reconcile only the record, with evidence — merge into the existing cursor, never replace it |
| teammate handoff | (`team` mode only) branch carries `pelizzai/data/tasks/<slug>/` with a qualifying `handoff` event (not superseded by a later `claim`, `to` is you or `unassigned`); local `state.md` is missing or belongs to another task | select the handoff as below, then reconstruct local `state.md` with the inherited decisions and confirm machine/account-local items |
| teammate task without handoff | (`team` mode only) active task owned by someone else (current owner per the team record: latest applicable `claim`/`handoff`) and no qualifying `handoff` — none, superseded, or addressed to another person | report owner, branch, and latest event, in the conversation's language; zero writes; wait for the owner's versioned `handoff` ([team record](../pelizzai-continuity/references/team-record.md), "Teammate resumption") |
| recoverable WIP | dirty working tree on the correct branch | preserve and resume; no reflexive stash |
| divergent identity | branch/path/base do not match and the WIP's origin is uncertain | human decision after inventory |
| risk of loss / rewritten history | commits vanished, refs changed, dirty orphaned worktree | preserve refs/WIP and escalate |

If it is a directory false alarm, fix the context and return to the router without touching the record.

**Teammate handoff (`collaboration-mode: team` only).** When a consumer with `collaboration-mode:
team` lands on a branch carrying `pelizzai/data/tasks/<slug>/` with a qualifying `handoff` event while local
`pelizzai/data/state.md` is missing or belongs to another task (if another unfinished local task is
active in `state.md`, confirm before overwriting it and copy it to `pelizzai/data/handoffs/`
(git-ignored) first — resume never deletes), reconstruct local `pelizzai/data/state.md`
from `task.md`, the selected `handoff`, and Git. Inherit task decisions without re-asking (`slug`,
`track`, `lane`, `branch`, `base-ref`, `base-sha`, `spec`, `plan`, technical decisions, accepted
risks, progress, `commit-strategy`, and `kickoff: ratified <YYYY-MM-DD>` so writegate Rule B
recognizes the ratified kickoff). Base: see "Original base" below. Hand off to confirm only machine/account-local items —
`isolation`, `execution-mode` (filtered by local capabilities), and `role-models` — and route any
pending item marked `decide: human` to `pelizzai-interview` (see
[team-record.md](../pelizzai-continuity/references/team-record.md)). Propose the handoff's
`first-resume-command` and pending items as the next step only after comparing them with the
work after the handoff's `head-sha`, proposing just what is not yet done, and say
so in the conversation's language (team record, "Teammate resumption", step 6); that holds when a
local cursor of the same task already exists too — keep it and merge only proven fields. Without a
qualifying handoff, do not reconstruct unless the person resuming is the current owner: see the
"teammate task without handoff" row. Skipped in `solo` and source mode.

**Missing local cursor (consumer, any mode).** `state.md` is local and git-ignored, so a new
clone or a lost file leaves it absent — or holding another task's cursor, which is copied to
`pelizzai/data/handoffs/` (git-ignored) after confirmation before anything is written; resume never
deletes. Rebuild it from artifacts, never from memory, as a local file write with no commit (for
another person's team task without a qualifying handoff: see the "teammate task without handoff"
row — no rebuild):

- **Original base** — recover the exact `base-ref` and full `base-sha` recorded at isolation, for
  example in the team's `task.md`. In team mode compare `base-sha` between `task.md` and the
  handoff event (the handoff has no `base-ref`; take `base-ref` from `task.md`). If either value is
  missing or the sources disagree, ask the user to
  confirm it before using the review range. A later merge can move the merge base, and a SHA
  alone does not identify the original ref.
- **Git** — `branch`; `slug` from the branch name or the plan; `isolation`/`worktree-path`
  from `git worktree list`; the commits exclusive to the branch as evidence of progress, and
  `phase` from that evidenced progress (never from a summary).
- **Plan/spec header** — `spec:`/`plan:` paths, `track`/`lane` when the plan states them
  (otherwise `pending`), and the **Approvals** block. Progress `T<n> ✅` only where a commit
  evidences the task; an unmatched task stays pending, and a doubtful match goes to the user
  rather than being guessed.
- **`pelizzai/data/history/`** — a file for this slug (with its `-2`, `-3` suffix if the seal wrote one) means the task was already delivered and
  migrated only if the `branch` and `base-sha` recorded inside the file (the migrated state block
  carries both) match this task's. If that recorded identity is missing, the file is not proof.
  `git log <base-sha>..HEAD -- <path>` (with `base-sha` from the plan header or the team record) is
  complementary evidence only, never enough on its own: a file merged in from another delivery, or
  touched by this task's first reconciliation commit, also shows up there. A file inherited unchanged from the base
  belongs to an earlier delivery that reused the slug and date, and does not mean "already
  delivered". When it is this task's: follow "Delivery in `delivered`" or "Stale cursor short of `delivered`" below
  instead of rebuilding a live task. If only the recorded `branch` differs (the branch was renamed
  after delivery, `pelizzai-isolate` §6) while `base-sha` matches, do not decide alone: show the user
  the rename evidence (reflog or the delivery record) and ask whether it is this task's delivery;
  `git log` alone never settles it. When no rename evidence exists (a fresh clone has no reflog),
  show the data available, say the evidence is missing, and still leave the decision to the user
  without presuming the identity. On a confirmed match, rebuild only the closed fields from the
  history block (`slug`, `branch`, `base-ref`, `base-sha`, `validated-head`, `phase: delivered`,
  `confirm:`, `destination:`) plus its `## History` index line pointing to the confirmed history path (suffix
  included), so the reconciliation route can run, never an active task. After a rename, keep the
  recorded name as identity evidence and record the confirmed current branch separately in the
  rebuilt cursor (`delivered-ref: <current-branch>`), which reconciliation uses to read the file
  (`git show <delivered-ref>:<path>`) even after the next branch is created. If the block carries
  no destination (`confirm:` empty or `<none>`), ask the user which destination the delivery had,
  derive the matching observable `confirm:` condition (`pelizzai-finish` §2b step 2), and write it
  into the rebuilt cursor before reconciling.
- **Team record** (`collaboration-mode: team`) — already covered by the teammate-handoff
  paragraph above: point there, do not duplicate it. Without a qualifying handoff there is no
  rebuild when someone else owns the task (see the "teammate task without handoff" row); the
  current owner may rebuild their own cursor.

A ratification is carried over **only when an artifact records it** — a plan's Approvals line, the
team `task.md` — and is never inferred from the code existing, the branch name, or a summary: a
guessed ratification would let writes proceed that the user never approved. What no artifact
records stays `pending` and is asked again: in `solo` the rebuilt cursor comes back with
`kickoff: pending` (the marker lives only in the local cursor), so the route is shown and
re-confirmed in the compact confirm before the next product write; likewise `execution-mode`,
`commit-strategy`, and `role-models`. `validated-head` is never rebuilt from Git: `<none>` means
the final validation runs again. Source mode has no cursor to rebuild — reconcile the native
execution record the same way.

A **lagging** cursor of the same task is not this case: it stays in the "lagging cursor" class,
which merges the evidenced fields into the existing cursor and never replaces it, preserving its
`lesson(evolve):` lines, `pending` fields, and links to `data/reports/`.

**Delivery in `delivered` on resumption.** Entry condition: the state (source mode: the native record) shows `phase: delivered`; then tell the cases apart. Consumer only: when this delivery's history file is not yet committed on the delivered branch (no §2b closure commit), or a closure commit whose §3 destination never ran or stopped partway (for `publish + PR`, a confirmed push with no PR yet), or whose §3 finished but the §4 cursor/report copy-back is still pending (Interrupted closeout (e): worktree delivery via preserved `worktree-path`; lag includes the `## History` index line, absent reports, or a report present with different content — post-closure collision renames the report, rewrites links in the versioned history file, and commits a metadata correction, never a second seal; when main holds another task B, a finished copy of A must not re-apply, but a still-pending first copy confirms, sides B aside, then runs §4; never overwrite a `done`/ahead cursor — reports-only if that is what lags), the closeout was interrupted: follow `pelizzai-finish` → `references/consumer-closure.md`, "Interrupted closeout", which re-enters idempotently (keeps an uncommitted history file intact, never re-copies from a deflated cursor, re-ratifies a lost §1.6 allowlist, runs only the pending §3 step for the recorded `destination:`, and runs §4 only when the copy-back is still pending by that check), and only then reconcile. Source mode goes straight to the native-record reconciliation. When none of those interruptions apply, the task was sealed and its destination and copy-back finished, so this is not WIP divergence. Follow `pelizzai-execute` `references/delivery-seal.md`, "Reconciliation of the previous delivery", which owns the check (`confirm:` against git, read-only), the `done` stamp, the failed-delivery case, and the source-mode variant; do not restate it here.

**Stale cursor short of `delivered`.** If the phase is earlier than `delivered`,
`validated-head` is a full SHA (a `<none>`/missing value never enters this path), and `base-ref`
already contains it (branch merged or deleted, release cut), the delivery bypassed
the closeout — this is not WIP divergence either, and resuming work on top of an integrated
cursor is the failure. Apply `pelizzai-execute` → `references/delivery-seal.md` §Stale cursor:
propose-and-confirm the atomic recovery — lossless migration, the `pelizzai-finish` §1.6
proposals from the migrated block, and the `done` stamp, all landing in the same metadata
commit on the new task branch.

## 2. Inventory the WIP

Before proposing any mutation, show:

```text
tracked staged/unstaged
untracked (names, without reading secrets)
commits exclusive to the branch
relevant stashes
worktrees/refs that still point to the content
```

Do not treat unknown files as belonging to the task. Discover their origin/scope before including
them in a commit or stash.

## 3. Choose the smallest recovery

Use a safe default when unambiguous:

- cursor provably lagging and no identity conflict → update only the evidenced fields — EXCEPT
  the stale cursor short of `delivered` (§1): a full-SHA `validated-head` already contained in
  `base-ref` makes that branch MANDATORY, with its atomic recovery — never a field-only update
  that frees the cursor past the migration and the write-back;
- active record points to a valid worktree → run from there;
- `teammate handoff` in `collaboration-mode: team` (clean working tree, valid `task.md` and a
  qualifying handoff selected under §1, no conflicting unfinished local task in `state.md`) →
  reconstruct local `pelizzai/data/state.md` inheriting task decisions and hand off to confirm only
  `isolation`, `execution-mode`, and `role-models` (and close any `decide: human` pending items via
  `pelizzai-interview`);
- `teammate task without handoff` → stop, zero writes, report owner/branch/latest event in the
  conversation's language;
- coherent WIP **outside** a mid-plan resumption (standalone tweak/bug on the right branch) →
  resume in place.

**Mid-plan resumption with WIP always opens the recovery gate.** Reopening a plan midway with a
dirty working tree is a structural decision: do not silently resume in place just because the WIP
looks coherent. Present the return point and the options, with the recommended one pre-selected:

```text
Recovery gate — plan "<name>" resumed midway (answer "ok" or pick another option):
Return point: <proposed rescue ref/branch | "waivable: resuming in place does not move the WIP">
1. [recommended] Resume in place — continues from where it stopped; does not move the WIP.
2. Return to the last sealed state (validated-head <sha>) — preserves the WIP at the return point; the reset itself is run by you from the manual instructions (§4).
3. Review the diff before deciding — full WIP inventory (§2), then choose again.
4. Discard the WIP — destructive; requires explicit confirmation and a return point first (§4), then you run it from the manual instructions — this skill does not.
```

Outside a mid-plan resumption, ask only when there are materially different paths; do not show
inapplicable options. Discard, stash, abort, reset, deletion, or worktree removal are never chosen
autonomously.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

## 4. Return point before risk

If the selected route will move, hide, rewrite, or discard WIP:

1. obtain explicit confirmation of the operation and its scope;
2. prefer a rescue branch/ref when the commits already exist;
3. for an arbitrary working tree, use a **named** stash only after listing staged/unstaged/untracked
   and confirming it will not capture unrelated/sensitive files;
4. record the name/SHA and the restore command before continuing.

Never use `reset --hard`, branch `-D`, worktree `--force`, or `git clean -f`. If the user truly
wants an operation blocked by the guardrails — including discarding the WIP or returning to the last
sealed state by reset — deliver a diagnosis and manual instructions for the user to run; do not
bypass the hook.

## 5. Reconcile the record

Update only proven fields. A cursor-only recovery makes no commit; before any commit that WIP
makes necessary:

- be on a safe, non-protected branch; if needed, use `pelizzai-isolate` without losing the
  rescue ref;
- consumer: a cursor-only recovery (including reconstructing local `pelizzai/data/state.md` from a
  teammate handoff in `collaboration-mode: team`) is a local file write — the cursor is git-ignored,
  so it is never staged and produces no commit; a `claim` event updating `owner` in `team`
  mode (required when the handoff's `to` is `unassigned`, otherwise optional) travels in the next task commit per
  [team-record.md](../pelizzai-continuity/references/team-record.md);
- source mode: update only the native execution record; do not create state or a cursor commit;
- if legitimate WIP will also be consolidated, return it to the normal lifecycle for
  review/proof/commit; do not mix unreviewed content into a “recovery commit”.

In the consumer, add the divergence, evidence, and recovery to the History. In source mode, record
the same summary in the native mechanism. Validate against Git again. If you cannot persist safely,
preserve the return point and escalate; do not invent a commit on a protected branch.

## 6. Resume

Return to the router with:

```text
confirmed reality
return point (if any)
reconciled record or the reason for not changing it
exact next step
limitations/pending decision
```

If the task was sealed and any content changed, invalidate `validated-head` and go back to review +
Verification. Resume never calls `pelizzai-finish` with a stale seal.

## Red flags

```text
- Automatic stash just because the working tree is dirty.
- A full menu for a simple wrong-directory run.
- Mixing an unrelated file into the checkpoint/commit.
- Reconciling state/execution record from memory, without Git.
- Carrying a ratification into a rebuilt cursor that no artifact records.
- Destructive operation without confirmation and a return point.
- Preserving validated-head after the content changed.
```

## Integration

Called by router/`pelizzai-isolate`/`pelizzai-execute` when the record and Git diverge. Uses
`pelizzai-isolate` for safe rescue and returns the work to the lifecycle; `pelizzai-finish` only
enters after new content is consolidated and sealed.
