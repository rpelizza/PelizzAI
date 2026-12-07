# Shared team task record (`collaboration-mode: team`)

Single contract for multi-developer human collaboration across separate clones of a consumer
repository. Other skills (`pelizzai-onboard`, `pelizzai-router`, `pelizzai-isolate`,
`pelizzai-execute`, `pelizzai-resume`, `pelizzai-finish`, `pelizzai-team`) point here rather than
duplicating these rules.

## Applicability (solo and source-mode guard)

This contract applies **only** in a consumer repository whose `pelizzai/profile.md` explicitly sets
`collaboration-mode: team`.

- **`solo` mode (or field absent / `<unset>` / `<solo|team>`):** none of this contract runs — zero
  new files, zero extra Git lookups, zero extra steps. The `solo` workflow stays untouched.
- **Source mode** (see `pelizzai-onboard`): never create `pelizzai/` or any task record.

Why: single-developer projects should pay zero coordination overhead, and the source repo carries no
consumer runtime.

## Storage layout

`pelizzai/data/state.md` stays **local per developer and git-ignored** even in `team` mode. Putting
a single shared cursor under Git would make every developer's commits collide on one file.

Shared task state lives versioned on the task branch under `pelizzai/data/tasks/<slug>/`:

```text
pelizzai/data/tasks/<slug>/
├── task.md                                  fixed metadata + pointers to ratified decisions
├── <YYYYMMDD-HHMM>-claim-<uuid>.md          initial ownership claim (first commit of the branch)
├── <YYYYMMDD-HHMM>-phase-<uuid>.md          phase transition event
├── <YYYYMMDD-HHMM>-blocked-<uuid>.md        blocker event
└── <YYYYMMDD-HHMM>-handoff-<uuid>.md        structured handoff to another developer
```

- **`task.md`** ([templates/team-task.md](../templates/team-task.md)): holds fixed task metadata —
  `slug`, `goal` (one line: what the task delivers — the board shows it), `track`, `lane`, `branch`, `base-ref`, `base-sha`, `owner` (the owner at creation only; later owners come from `claim`/`handoff` events), `kickoff`, `spec`, `plan`,
  `commit-strategy`, ratified decisions (by pointer to spec/plan/ADR and section, never pasted), and
  accepted risks (by pointer). In plan tracks the planning checkpoint commits it with
  `kickoff: pending` and `commit-strategy: pending`, because the post-plan gate ratifies them
  afterwards; after the gate, `pelizzai-execute` writes the ratified values into `task.md` and the
  edit travels in Task 1's commit by exact path, never in a metadata-only commit. In direct tracks
  (compact confirm, no gate) `task.md` is created already carrying the ratified values, in the
  checkpoint commit before Task 1 when one exists (for example a worktree's stamped history file),
  otherwise in Task 1's commit. `task.md` is the one editable file here:
  it is fixed metadata, while events stay immutable. A teammate reads `kickoff` and
  `commit-strategy` from `task.md`, never from a `phase` event.
- **Writing events** ([templates/team-event.md](../templates/team-event.md)): name every new file
  `<YYYYMMDD-HHMM>-<type>-<uuid>.md` with the UTC minute and a freshly generated UUID, including
  the initial claim. Two clones can then record the same event type in the same minute without
  coordinating filenames. Create the file exclusively; if the path is taken, generate another UUID.
- **Reading events:** the board, handoff, resume, and closeout flows include existing
  `<YYYYMMDD-HHMM>-<type>.md` and `<YYYYMMDD-HHMM>-<author>-<type>.md` files in place alongside
  UUID-named files. Read the event type and timestamp from the record. A UUID identifies an event
  and carries no precedence between handoffs.
- **Immutability:** once an event file is committed, never edit it; record changes by appending a
  new event file. Separate append-only files eliminate merge conflicts across clones and handoffs.
- **Git ignore:** `pelizzai/data/tasks/` is versioned and never added to `pelizzai/.gitignore`.

## Commit and push discipline

- **Exact paths only:** stage task records and events by exact path (`git add -- pelizzai/data/tasks/<slug>/...`), never `git add -A`.
- **First commit of the branch:** `task.md` and the initial `claim` event are created alongside the
  first write on the task branch and committed together with that first commit (the planning
  checkpoint in plan tracks; in direct tracks the checkpoint commit before Task 1 when one exists,
  e.g. a worktree's stamped history file, otherwise Task 1's commit) — avoiding empty setup commits.
- **Spikes stay off the board:** a throwaway spike in `team` mode creates no `task.md` and no
  `claim`, and the board (which lists only tasks that commit) never shows it. If the spike becomes
  implementation, that new task is born like any other, with `task.md` and the initial `claim` in
  its first commit. Why: a probe that commits nothing has nothing to coordinate or to leave behind
  in `tasks/`.
- **Subsequent events:** `phase` and `blocked` events travel in the next task commit on the branch.
  When no task commit is pending, the event is committed on its own, by exact path: stopping for a
  handoff or block on an already-clean working tree (so a remote push carries it), recommending a
  `claim` for immediate publication on resumption (step 7 of "Teammate resumption": committed on
  its own by exact path, before the confirmed push), and entering
  `review` — that phase begins after the last task commit, so its event is committed alone BEFORE
  final validation starts. Why: the event is then part of the validated content and the tree is
  clean at the seal; an untracked event would break that, and committing it afterwards would change
  the content after validation.
- **Early push for visibility:** with `commit-strategy: granular`, pushing the task branch after
  the initial `claim` or after a `handoff` lets other clones see the claim or pick up the baton.
  Recommend the push and wait for explicit confirmation — pushing is an external action and never
  runs automatically. With `squash-final` there is no early push: the final validation
  (`pelizzai-execute` → `references/final-validation.md`) stops `squash-final` on an already
  published branch, and a force push is never the way out. Closeout removes
  `pelizzai/data/tasks/<slug>/` before the destination, so the final push carries no active
  record: with `squash-final` and no earlier push the task never appears on the board at all. The
  harness tells the user once, when `squash-final` is ratified, that the task will stay off the
  board and that whoever needs visibility chooses `granular` at the gate. Why not force granular
  in team mode: the commit strategy is the user's decision, and the missing visibility is a cost
  they can accept knowingly.
- **Handoff under `squash-final`:** a handoff the receiver can only get through a push (another
  clone) conflicts with `squash-final`, because any push stops the final squash. The harness
  explains that and asks the user to switch the task to `granular` before the push. The switch is
  recorded in `task.md` (`commit-strategy`) and in the local cursor, and travels with the handoff
  commit. If the user declines, the task stays with the current owner until delivery: a cross-clone
  handoff is possible only with `granular`, because a handoff placed after the squash would sit
  outside the validated content and one inside the squash commit could not reach another clone
  before the final push. Pushing with only a warning, or banning handoffs under `squash-final`, are
  not options.

## Reading the board without a CLI

When `collaboration-mode: team`, inspect active tasks across remote branches using read-only Git
commands. Run this lookup:

1. in `pelizzai-router`, only for a request with a mutating effect, before classifying it: show the
   active tasks (slug, owner, branch, goal) and, only when active tasks exist, ask one short
   question — whether the request matches one of them (continue it, or pick it up via its handoff
   or wait for one, instead of opening a duplicate); and
2. whenever the user asks for the board ("board", "who is working on what", "active tasks") — a
   query that refreshes remote-tracking refs to show other clones' published work. Other read-only
   requests skip this lookup.

```bash
# 1. Refresh remote-tracking refs (read-only for the working tree and local branches)
git fetch --prune

# 2. List remote branches
git for-each-ref --format='%(refname:short) %(objectname:short)' refs/remotes

# 3. For each remote branch, list active task slugs (empty output means no active task)
git ls-tree --name-only <remote-ref> pelizzai/data/tasks/

# 4. Inspect task.md and the event records at this ref; report handoffs as described below
git ls-tree --name-only <remote-ref> pelizzai/data/tasks/<slug>/
git show <remote-ref>:pelizzai/data/tasks/<slug>/task.md
git show <remote-ref>:pelizzai/data/tasks/<slug>/<event-file>
```

If offline or without a configured remote, state the limitation explicitly and inspect the locally
cached remote refs (plus local branches) so the user knows the view may be stale.

Write the board report to the user in the conversation's language.

### Selecting the current handoff

Follow the active task's history from its initial claim through the inspected refs, including both
sides of merges. Find event additions in that task directory for all supported filename formats.
Read each record at its introduction with `git show <introducing-commit>:<path>` and select type
`handoff`. This preserves both original records when concurrent legacy handoffs used the same
path and only one survives in the tip's tree. Count a shared commit/path pair once. Check the
parent trees: inheriting a parent's file at a merge is not a new addition. The event's `head-sha`
identifies the work being handed over; the commit adding the event establishes its position.

Keep every handoff that no other handoff provably supersedes. B supersedes A when their introduction
commits are distinct and `git merge-base --is-ancestor <A> <B>` succeeds. When candidates live on
separate refs, compare them without integrating anything: fetch the refs and run
`git merge-base --is-ancestor <A> <B>` across them. A board query never merges or changes the
working tree. Two files added in one
commit have equal standing; divergent commits can also leave several candidates. Missing history
or a Git error leaves unproven comparisons open. Neither timestamps nor the listing order decide.

With one candidate, report it on the board and use it for resumption. When the history may be
incomplete (a shallow clone) or the ancestry search failed, say so to the user before resuming
with a single candidate: a handoff that supersedes it may be out of sight (same limitation notice
as for an offline board above). With several, show each
event's path, introduction SHA if known, sender, and recipient on the board.

On resumption this selection runs over ALL candidates, whoever they are addressed to, BEFORE the
recipient filter below. Filtering first would let each of two people, handed different handoffs
addressed to each of them by divergent branches, see a single qualifying candidate and take over
in parallel. While more than one candidate remains and no `chosen-handoff` claim settles it,
nobody takes over: the user chooses first, before the cursor is written or its pending items are
acted on. Only the settled handoff then goes through the qualifying test (next paragraph); if it
fails, the no-qualifying-handoff conduct under "Teammate resumption" applies. Use only the
selected event's instructions.

**Recording the user's choice.** A `claim` carrying `chosen-handoff` whose introduction commit
descends from the candidates settles the selection on the named handoff, for the board, the
double-claim check, and resumption alike; without it those readers would keep seeing divergent
candidates. After the user picks one of several divergent handoffs, record the
choice as a new `claim` event that names the new `owner` and the chosen handoff in a
`chosen-handoff: <event file> @ <introduction-commit-sha>` field: the path alone is ambiguous,
because two divergent legacy handoffs may share one, so selection reads the pair. The claim must be
committed on a tip that contains both handoffs; reaching that tip (integrating the refs) is part of
the resuming task, never of a board query. Its introduction commit then descends from both handoffs, so by
the ancestry rule above it supersedes them and later resumes do not ask again. There is no
separate `resolve` event type, since a claim already means "someone took this over".

The order is fixed so each step can run as written: (a) the user chooses; (a2) the chosen handoff
must pass BOTH qualifying tests below — (1) no superseding claim, including one found on the
remote after `git fetch` (the same check as step 1 for an `unassigned` handoff), and (2) the
recipient test (`to` is the person resuming or `unassigned`) — and step 1's handling of a local
`state.md` that holds another task applies before any write; otherwise the
no-qualifying-handoff conduct under "Teammate resumption" applies, with zero writes (a later claim
would still disqualify the handoff, so recording the pick would name an owner the record contradicts); (b) the
`chosen-handoff` claim is committed alone, by exact path, on the tip that contains both handoffs;
(c) only then is the cursor written and the pending items taken, following steps 2–7 of "Teammate
resumption" for the chosen handoff. Committing the claim first is what lets the board, the double-claim check, and
every later resume see the settled choice; step 7 does not create it a second time.

**Qualifying for the person resuming.** A candidate handoff qualifies only when (1) no later `claim`
supersedes it, by the same ancestry rule: a claim whose introduction commit descends from the
handoff's introduction commit means someone already took it over, and (2) its `to` is the person
resuming or `unassigned`. For the claim's own author resuming that handoff, a claim carrying `chosen-handoff` does not count
under (1): it records their pick, so the chosen handoff keeps qualifying for the steps of
"Teammate resumption". For anyone else it supersedes the handoff like any claim, since it names the
new owner (consistent with the pre-takeover check on an `unassigned` handoff in step 1). A handoff
that fails either test does not authorize taking the task over;
the conduct under "Teammate resumption" for a task without a qualifying handoff applies. Why: a
handoff is the owner's consent to transfer, and it is addressed to someone, or to anyone.

**The current owner is never made to wait.** The latest applicable `claim`/`handoff` defines the
owner: a `handoff` makes its `to` the owner (no one, while it is `unassigned`) and its sender
stops being owner. When the person resuming is the owner by creation (`task.md`) or by a `claim`
of their own, the task is theirs: they continue normally, with no wait for a handoff, and the
local cursor may be rebuilt. A `chosen-handoff` claim counts as that own claim only once steps 4–6
have finished — evidenced only by the explicit marker in this task's local cursor,
`resumed: <handoff>@<sha> steps 4-6 done <date>` (registered in `pelizzai-execute` →
`references/state-cursor.md`; step 2 preserves this line), written only after steps 4–6 have
finished (the step-4 items alone prove nothing, and neither does a later task commit, which can
happen before the interview and the comparison); until then its author
is still mid-resumption. Without the marker, first check steps 2–4: if the cursor was not rebuilt,
the pending items were not recorded, or step 4's local confirmations (`isolation`, `execution-mode`,
`role-models`; machine- and account-dependent) are not recorded in the cursor, run the missing ones,
then steps 5–6; an interrupted resume otherwise continues at steps 5–6, so the `decide: human`
interview and the Git comparison are never skipped. Afterwards later resumes do not repeat steps
2–7. Ownership through a handoff is different: the shortcut applies only
after "Selecting the current handoff" has settled on a single handoff, and a person who is owner
only because a handoff names them in `to`, with no claim of their own after it (a `chosen-handoff`
claim does not count until steps 4–6 have finished), has not taken the task over yet — they go through steps 2–7 of "Teammate resumption" (inheriting decisions, the step 6
comparison, the step 7 claim), which already allow the rebuild. Two divergent handoffs to different
people therefore never let both continue. The wait for the owner's `handoff` applies only when
someone ELSE is the current owner.

## Double-claim detection (D12)

In `pelizzai-isolate`, right after deriving `<type>/<slug>` and before `git switch -c`, in `team`
mode, check whether another remote branch already contains an active
`pelizzai/data/tasks/<slug>/` directory (the exact slug only exists at this point; the router's
board question at opening covers the looser "same goal" overlap).

When a double claim is found, stop and warn the user with concrete evidence from Git:

- ownership: if several handoffs remain candidates, list each one and leave ownership unresolved.
  Otherwise report the owner from the latest applicable `claim`/`handoff`: `task.md` holds only
  the owner at creation, and the latest applicable `claim` or `handoff` defines the current one
  (a `handoff` makes its `to` the owner — there is no owner while it is `unassigned` — and its
  sender stops being the owner); with no handoff, the latest claim still applies,
- the remote `branch` holding the active record, and
- recent activity (timestamp, type, and one-line summary). When handoffs are unordered, summarize
  each candidate; their activity dates do not establish ownership.

Ask how to proceed with real options and a recommendation:

1. **Coordinate a handoff** — pick up the teammate's branch via its handoff, or wait for one, so work does not duplicate.
2. **Continue in parallel** — open a separate branch/slug with explicit awareness of the overlap.
3. **Switch task** — pick another unblocked task while the existing claim finishes.

## Structured handoff event (C14)

Handing off a task to another person in `team` mode writes a new `handoff` event under
`pelizzai/data/tasks/<slug>/` using [templates/team-event.md](../templates/team-event.md). Because
the user already ratified `collaboration-mode: team` in `pelizzai/profile.md`, writing this
versioned event on the task branch is authorized without a separate router detour (pushing the
branch afterward still requires confirmation).

Every `handoff` event carries these mandatory fields:

| Field | Content |
| --- | --- |
| `from` | developer handing off (handle or name) |
| `to` | receiving developer (handle/name, or `unassigned` if open for pickup) |
| `branch` | exact task branch name |
| `base-sha` | full SHA of the branch's initial base |
| `head-sha` | full SHA of the commit being handed off |
| `phase` | current phase (`brainstorm`, `plan`, `exec`, `review`, `blocked`, …) |
| `ratified-decisions` | pointers to spec, plan, ADRs, and key ratified choices (never pasted) |
| `pending` | open work and questions; mark every unresolved human decision with `decide: human` |
| `off-git-state` | non-Git prerequisites (env var names, fixtures, services, DB state) with **zero secrets** — state where to obtain credentials, never values |
| `first-resume-command` | exact first step/command for the receiver to resume safely |

Why `decide: human`: the receiving agent cannot tell from code alone whether an open point is a
mechanical TODO or an unmade product decision. Marking human decisions explicitly ensures the
receiver stops and opens `pelizzai-interview` instead of guessing.

## Teammate resumption (`pelizzai-resume` + `pelizzai-execute`)

When another developer checks out the task branch in a different clone and runs `pelizzai-resume`
(or starts a session on that branch):

1. **Detect teammate handoff:** `collaboration-mode: team` in `pelizzai/profile.md`, the branch
   contains `pelizzai/data/tasks/<slug>/` with a `handoff` event that qualifies for the person
   resuming (see "Qualifying for the person resuming" above), and local `pelizzai/data/state.md` is
   missing or points to another task. When the person resuming is the current owner, none of the
   waiting below applies (see "The current owner is never made to wait", which limits this to an owner
   by creation or by their own claim, after the handoff selection has settled): continue the task
   and rebuild the cursor from `task.md` and Git as in step 2, even with no handoff on record. An
   active task owned by someone ELSE **with no qualifying
   `handoff`** (none at all, superseded by a later `claim`, or addressed to another person) is not
   taken over: report, in the conversation's language, the current owner (latest applicable
   `claim`/`handoff`), the branch, and the latest event, perform **zero writes** (no cursor, no copy to `handoffs/`, no `claim`), and stop
   until the owner publishes a versioned `handoff`. Only that event carries the pending items, the
   off-Git state, the first resume command, and the owner's consent to the transfer;
   reconstructing without it would invent them. Before taking over a handoff addressed to
   `unassigned`, run `git fetch` (read-only) and check whether a `claim` for the task already
   exists on the remote: a claim that descends from the handoff (other than your own `chosen-handoff`
   claim) means someone took it first, so the handoff no longer qualifies. When none exists, recommend publishing your own claim right away
   (step 7) — the push stays confirmed per task — and if the user declines, state once that
   another clone may take the same handoff and duplicate the work. Under `squash-final`, the
   "Handoff under `squash-final`" rule above applies (switch to `granular` before the push). When a handoff qualifies and local
   `state.md` holds another unfinished task, confirm with the user and copy it to
   `pelizzai/data/handoffs/` (git-ignored) before overwriting it — resume never deletes.
2. **Reconstruct local `pelizzai/data/state.md`:** write the git-ignored local cursor from `task.md`,
   the `handoff` selected under [Selecting the current handoff](#selecting-the-current-handoff),
   and Git (`git log`, branch, SHAs). This is a plain local file write
   and creates no commit. When a local cursor of the same task already exists, keep it: merge only
   the fields that Git or the versioned record prove, never replace it (it may hold progress,
   `lesson(evolve):` lines, and report links the record does not have).
3. **Inherit task decisions without re-asking** (recap concisely from the versioned record):
   `slug`, `track`, `lane`, `branch`, `base-ref`, `base-sha` (base comparison: "Original base" in
   `pelizzai-resume`), `spec`, `plan`, technical decisions,
   accepted risks, completed progress (`T<n>`), `commit-strategy`, and `kickoff: ratified <YYYY-MM-DD>`
   (so writegate Rule B recognizes the ratified kickoff and does not block authorized product edits).
4. **Confirm only machine/account-dependent items** — these never transfer across clones or users:
   - `isolation` (`branch` vs `worktree`, and local `worktree-path`),
   - `execution-mode` (filtered by the receiving machine's demonstrated capabilities), and
   - `role-models` (each dispatched role's model/effort belongs to the receiving user's account).
   In `pelizzai-execute`, the setup gate recaps items 0 and 3 without re-asking and asks only
   items 1, 2, and 4 (item 3 is asked too when `task.md` still holds `commit-strategy: pending`).
5. **Surface open human decisions:** any item marked `decide: human` in the handoff goes to
   `pelizzai-interview` before dependent work runs.
6. **Propose the first step:** read `first-resume-command` and the `pending` items from the
   selected handoff, but compare them first with the work done after the state the handoff describes
   (`git log <head-sha>..HEAD` and `git diff <head-sha>..HEAD`): propose only what that work does
   not already show done. When `head-sha` is not an ancestor of HEAD (history rewritten), say so
   and compare with the user instead of trusting the range. Comparing from `head-sha` rather than from the introduction commit keeps
   the introducing commit itself in scope; it may already have run the command or closed a pending
   item, and proposing them again would redo finished work.
   This holds with a freshly built cursor and with a pre-existing local cursor of the same task
   alike (step 2). Say in the conversation's language what was skipped as already done.
7. **New claim:** after local setup is confirmed, append a new `claim` event recording the new
   `owner` (travels in the next task commit; pushing stays a confirmed recommendation — but a claim
   recommended for immediate publication is committed on its own, by exact path, first, since a push
   carries only what is committed). It is
   **required** when the handoff's `to` is `unassigned`: nothing else names who took it, so without
   it a second person could take the same handoff, and a later claim is what supersedes it. It is
   also required after the user chose among divergent handoffs (with `chosen-handoff`, see
   "Selecting the current handoff"), even with a named `to`; that claim already exists, committed
   before step 2, so it is not created again here. Otherwise, with a named `to`, the
   claim is optional, since the handoff already says who took over.

## Closeout (`pelizzai-finish`)

At closeout in `team` mode (`pelizzai-finish` §2b — see
[consumer-closure.md](../../pelizzai-finish/references/consumer-closure.md)):

1. Consolidate the task's current `owner` (latest applicable `claim`/`handoff`) and a concise handoff summary (who opened, who picked up, and the
   handoff chain from `pelizzai/data/tasks/<slug>/`) into `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` (or its `-N` variant)
   alongside the migrated cursor block.
2. Remove the active task folder in that same closure metadata commit:
   `git rm -r -- pelizzai/data/tasks/<slug>/`.
3. Why: keeping `pelizzai/data/tasks/` restricted to active tasks ensures new branches cut from
   `main` never inherit delivered task directories, while the complete event log remains permanently
   accessible in `git log`.
4. The closure pre-commit and post-commit guards permit **deletion only (`D`)** under
   `pelizzai/data/tasks/<slug>/` — no edits or additions under `tasks/`, and never another slug.

## Deferred to scripts (out of scope for text-only contract)

The following items remain intentionally deferred until script tooling returns to scope:

- `pelizzai board` CLI (automated aggregation of remote task records);
- generated views for hot files such as the domain-skills catalog and review ledger;
- hook checks validating event naming and immutability;
- session-start board nudge;
- cleanup of a claim on a remote branch abandoned without `finish`: it stays on the board until a
  script or board cleanup exists. Meanwhile the board shows each claim's last event date so the
  human decides whether it is stale.
