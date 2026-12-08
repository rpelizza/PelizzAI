# Delivery seal and reconciliation

What happens to the cursor at the EDGES of a delivery: when it is sealed, and when the next task
is opened on top of one already delivered.

**Do not read this during the tasks.** Nothing here fires between Task N and Task N+1 of the same
plan — it fires at closeout, and again the first time a new task opens after a `delivered` seal.

**Migration at the `delivered` seal (the cursor slims down at closeout, not at the next opening).**
The executor is `pelizzai-finish`; the boundary is defined here. When writing
`phase: delivered`, the task's **intact block** migrates to
`pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` (VERSIONED) and the state returns to template
size, with ONE index line under `## History`. Intact block (**migration boundary**, identical
for `done` and `abandoned`) = all fields of this task's `## Active task` + its
`T<n>`/`next`/`pending` lines from `## Progress`, with the `data/reports/` links copied verbatim.
Order of operations (lossless → verifiable):

```text
1. Copy the intact block to pelizzai/data/history/<YYYY-MM-DD>-<slug>.md — a faithful copy, nothing rewritten.
   If that path already exists in the base (`origin/<base>` after a fetch, or `refs/heads/<base>`
   when there is no remote) or on the branch (an earlier delivery with the same slug
   and date), write `<YYYY-MM-DD>-<slug>-2.md`, then `-3`, and so on. "This delivery's history
   file" everywhere means the path the seal actually wrote (the index line records it).
2. Split `## Active task` in two disjoint sets. KEEP the real values of the ten fields the
   destination and the later observation still read — slug, phase: delivered, branch, base-ref,
   base-sha, validated-head, commit-strategy, worktree-path, confirm, and destination — they hold the
   delivery's identity until the `delivered → done` observation frees them (see below). EVERY
   other `## Active task` field returns to its template placeholder. Writing placeholders over
   any of the ten is destructive: reconciliation loses the delivery.
3. Remove the migrated T<n>/next/pending lines from `## Progress` (they return to placeholders).
4. Insert under `## History`: `- <date> <slug> — delivered — <result ≤10 words> →
   pelizzai/data/history/<file>`.
```

The migration is only complete after (1)–(4) and is lossless → automatic; CONDENSING the block's
content (instead of copying it faithfully) is destructive, falls outside the automatic rule →
propose-confirm only.

**Reconciliation of the previous delivery (`delivered` → `done`).** When opening the next task
(here) or resuming (`pelizzai-resume`/session-start), if the state carries `phase: delivered`,
observe the delivery BEFORE overwriting the cursor. The block is already in `history/`; the
reconciliation only stamps the outcome:

```text
- Read `confirm:` and verify it against git (read-only): does `base-ref` already contain
  `validated-head`? Was the PR merged/closed? Was the branch integrated? (Local delivery: does
  the user accept it?)
- Observed → stamp the `## History` index line (`— done <YYYY-MM-DD> — <one-line evidence>`),
  write `phase: done`, and append the same observation to the corresponding `pelizzai/data/history/`
  file. Only then free slug/branch/base-*/validated-head/confirm for the new task.
- Failed (PR closed without merge, branch discarded) → do NOT stamp `done`. Report it and propose
  resuming the delivery branch or archiving it as `abandoned` — the decision is the user's.
  Archiving as `abandoned` uses the SAME lossless migration: the block already migrated at the
  seal, and the index line gets `— abandoned <YYYY-MM-DD> — <reason ≤10 words>`.
```

Metadata writes in `pelizzai/` are allowed on any branch; a commit still requires a task branch.
That is why the reconciliation **reads** on the current branch (even a protected one) and
**writes** the reconciled metadata. The cursor is local and git-ignored, so its `done` stamp is
never committed; the observation appended to the versioned history file is **committed in the
first commit of the NEW task branch** — never a commit on a protected branch. A stamp that a spike
parked under `pelizzai/data/handoffs/` (`pelizzai-experiment`, close out) is copied back to its
tracked path first, in every path that opens that commit (quick-fix, diagnose, branch, worktree). The history file
this reconciliation appends to lives on the delivered branch until it is integrated; worktree
removal is gated on that in `pelizzai-finish` §4. The next task's branch is created from the
fetched base (`pelizzai-isolate` §3), so it carries the integrated history file. When
reconciliation runs on a checkout that lacks it (a fetch does not update the main checkout), it
reads the file from the remote-tracking base (`git show origin/<base>:<path>`) and appends the
observation in that task's own first commit, never writing to the base. A file at the same path
in the base is used only if it passes the identity test: the `branch` and `base-sha` recorded inside
it match this delivery's, or it names this delivery's `validated-head`. Then the observation goes on
top of the base's version, keeping the entries already integrated there; a stale checkout copy is
never committed over it. If the path holds ANOTHER delivery's record (two deliveries sealed the same
`<date>-<slug>` before either was integrated), keep both: in that task's first commit this
delivery's record moves to the next free suffix and gets the observation there, and the observation
is never appended to the other record; alongside that commit, point this delivery's `## History` index
line (in the git-ignored cursor, edited locally and never staged) to the suffixed path. With NO remote for the
base, the next branch is created from the local base and the file is read with
`git show <base>:<path>`. With a remote and a delivery merged only locally (not pushed), the next
branch starts from `origin/<base>` (`pelizzai-isolate` §3), which lacks the file: report "waiting
for push" and do not stamp `done` until the merge reaches `origin/<base>`. A keep-local delivery
(`confirm: local delivery accepted by the user`) is never integrated, so its file exists only on the
delivered branch: reconciliation reads it with `git show <delivered-branch>:<path>` (the cursor's `delivered-ref`, when
resume recorded one after a rename; reconciliation removes `delivered-ref` once it finishes, so it
serves only the delivery that created it), appends the
observation in the next task's first commit, and stamps `done` once the user confirms acceptance,
with no base integration required (an archive or discard is stamped `abandoned` under the index-line
rule above, which needs no file read). If that kept-local branch is merged after the next task
integrated the observation, the history file conflicts (add/add): resolve it by the same identity
test, keeping this delivery's copy WITH the observation, and keep any other delivery's record too,
never dropping one. If the kept-local branch is integrated first, keep the observation when
integrating the next task. If the file is absent for any other reason (a failed fetch is
allowed; with no remote, not in the local base), report it and do not stamp `done`. Source mode: the same observation applies
in the native execution record, without creating `pelizzai/` or `history/` runtime.

**Stale cursor — the delivery bypassed the closeout.** A cursor whose phase is EARLIER than
`delivered`, whose `validated-head` is a full SHA (a `<none>`/missing value never enters this
path), and whose `validated-head` is already contained in `base-ref`
(`git merge-base --is-ancestor <validated-head> <base-ref>`) means the content was integrated
outside `pelizzai-finish` — merged by hand between sessions, or the closeout was skipped. Do not
overwrite it as WIP and do not open the new task over it. Propose-and-confirm the closure
recovery as ONE atomic movement, in this order:

```text
1. Run the SAME lossless migration (the block never migrated).
2. Present the `pelizzai-finish` §1.6 candidates read from the migrated block — baseline rows,
   incident candidates, marked lessons: they never ran, and this observation is their last exit.
   A declined proposal is recorded in the history file; no knowledge file is touched for it.
3. Stamp the `## History` index line and `phase: done` with the git evidence, and append the
   same observation — date + one-line git evidence — to the migrated
   `pelizzai/data/history/<file>` file, exactly as the normal reconciliation
   does: the versioned record carries the integration evidence, not only the cursor. The
   integration is already observed, so this is the reconciliation's stamp — not a seal, and not
   a `delivered` this recovery would invent: `pelizzai-finish` never ran for this delivery.
4. Commit the history file and the knowledge files the user ratified in the SAME metadata
   commit — on the new task branch, as always (never a commit on a protected branch); the cursor
   is local and never part of it. Only then
   free slug/branch/base-*/validated-head/confirm for the new task.
```

Source mode: the same observation applies to the native execution record, with no `pelizzai/`
write-back. A stale cursor left "in delivery" makes every next opening read a task that no
longer exists.

In both modes, validate the branch with `git branch --show-current` and the worktree via
`git worktree list`/a command run inside the recorded path. A material divergence calls
`pelizzai-resume` in the corresponding mode; it preserves WIP before reconciling.

---
