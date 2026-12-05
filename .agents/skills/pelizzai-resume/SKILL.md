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
and the main checkout's copy may lag (provisional arrangement, see `pelizzai-isolate` §5). Missing
state in source mode is normal. Separate:

| Class | Example | Conduct |
| --- | --- | --- |
| wrong directory | record points to a valid worktree, but the command ran in the main repo | switch to the correct path; zero writes |
| lagging cursor | Git/commits are coherent and the record lost progress | reconcile only the record, with evidence |
| recoverable WIP | dirty working tree on the correct branch | preserve and resume; no reflexive stash |
| divergent identity | branch/path/base do not match and the WIP's origin is uncertain | human decision after inventory |
| risk of loss / rewritten history | commits vanished, refs changed, dirty orphaned worktree | preserve refs/WIP and escalate |

If it is a directory false alarm, fix the context and return to the router without touching the record.

**Delivery in `delivered` on resumption.** If state shows `phase: delivered`, the task was sealed and
its destination executed, leaving only the observation of `done` — this is **not** WIP divergence.
Apply the same reconciliation as `pelizzai-execute` (`references/delivery-seal.md`, "Reconciliation of the previous delivery"):
check `confirm:` against git (read-only) — does `base-ref` contain `validated-head`? PR merged?
branch integrated? (local delivery: does the user accept?). Observed → stamp the `## History` index
line with `done <YYYY-MM-DD>` + 1-line evidence and record `phase: done` — the full block
already migrated to `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` at the `delivered` seal, so
there is no block to move here; writing metadata in `pelizzai/` is valid on any branch, but the commit waits for
the new task branch (never on a protected one). Failed (PR closed without merge) → do not record
`done`; report and propose resuming the branch or archiving as `abandoned`. No working file is moved
in this observation. Source mode: the same observation applies to the native execution record,
without creating `pelizzai/` or `history/`.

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

Under a closed briefing (SUBAGENT-STOP / TEAM-MEMBER-STOP), do not produce route analyses or open gates: apply the briefing and escalate to the coordinator whatever requires a decision.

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
- consumer: a cursor-only recovery is a local file write — the cursor is git-ignored, so it is never
  staged and produces no commit;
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
- Destructive operation without confirmation and a return point.
- Preserving validated-head after the content changed.
```

## Integration

Called by router/`pelizzai-isolate`/`pelizzai-execute` when the record and Git diverge. Uses
`pelizzai-isolate` for safe rescue and returns the work to the lifecycle; `pelizzai-finish` only
enters after new content is consolidated and sealed.
