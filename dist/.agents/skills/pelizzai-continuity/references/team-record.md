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
- **Source mode** (sentinel `scripts/pelizzai-source-repo.txt`, the sole criterion): never create
  `pelizzai/` or any task record.

Why: single-developer projects should pay zero coordination overhead, and the source repo carries no
consumer runtime.

## Storage layout

`pelizzai/data/state.md` stays **local per developer and git-ignored** even in `team` mode. Putting
a single shared cursor under Git would make every developer's commits collide on one file.

Shared task state lives versioned on the task branch under `pelizzai/data/tasks/<slug>/`:

```text
pelizzai/data/tasks/<slug>/
├── task.md                                  fixed metadata + pointers to ratified decisions
├── <YYYYMMDD-HHMM>-claim.md                 initial ownership claim (first commit of the branch)
├── <YYYYMMDD-HHMM>-phase.md                 phase transition event
├── <YYYYMMDD-HHMM>-blocked.md               blocker event
└── <YYYYMMDD-HHMM>-handoff.md               structured handoff to another developer
```

- **`task.md`** ([templates/team-task.md](../templates/team-task.md)): holds fixed task metadata —
  `slug`, `track`, `lane`, `branch`, `base-ref`, `base-sha`, `owner`, `kickoff`, `spec`, `plan`,
  `commit-strategy`, ratified decisions (by pointer to spec/plan/ADR and section, never pasted), and
  accepted risks (by pointer).
- **Event files** ([templates/team-event.md](../templates/team-event.md)): one append-only file per
  event, named `<YYYYMMDD-HHMM>-<type>.md` in UTC, where `<type>` is `claim`, `phase`, `blocked`, or
  `handoff`.
- **Same-minute collision:** if `<YYYYMMDD-HHMM>-<type>.md` already exists on the branch, include an
  ASCII lowercase author handle — `<YYYYMMDD-HHMM>-<author>-<type>.md` — instead of overwriting.
- **Immutability:** once an event file is committed, never edit it; record changes by appending a
  new event file. Separate append-only files eliminate merge conflicts across clones and handoffs.
- **Git ignore:** `pelizzai/data/tasks/` is versioned and never added to `pelizzai/.gitignore`.

## Commit and push discipline

- **Exact paths only:** stage task records and events by exact path (`git add -- pelizzai/data/tasks/<slug>/...`), never `git add -A`.
- **First commit of the branch:** `task.md` and the initial `claim` event are created alongside the
  first write on the task branch and committed together with that first commit (the planning
  checkpoint in plan tracks, or Task 1's commit in direct tracks) — avoiding empty setup commits.
- **Subsequent events:** `phase` and `blocked` events travel in the next task commit on the branch.
  When stopping for a handoff or block on an already-clean working tree with no code commit pending,
  stage and commit the single event file by exact path so a remote push carries it.
- **Early push for visibility:** pushing the task branch after the initial `claim` or after a
  `handoff` lets other clones see the claim or pick up the baton. Recommend the push and wait for
  explicit confirmation — pushing is an external action and never runs automatically.

## Reading the board without a CLI

When `collaboration-mode: team`, inspect active tasks across remote branches using read-only Git
commands. Run this lookup:

1. automatically (read-only) before classifying a new task in `pelizzai-router`; and
2. whenever the user asks for the board ("board", "who is working on what", "active tasks") — a
   `read-only` query that creates no state and opens no branch.

```bash
# 1. Refresh remote-tracking refs (read-only for the working tree and local branches)
git fetch --prune

# 2. List remote branches
git for-each-ref --format='%(refname:short) %(objectname:short)' refs/remotes

# 3. For each remote branch, list active task slugs (empty output means no active task)
git ls-tree --name-only <remote-ref> pelizzai/data/tasks/

# 4. For each active slug, inspect task.md and the latest event file
git ls-tree --name-only <remote-ref> pelizzai/data/tasks/<slug>/
git show <remote-ref>:pelizzai/data/tasks/<slug>/task.md
git show <remote-ref>:pelizzai/data/tasks/<slug>/<latest-event>.md
```

If offline or without a configured remote, state the limitation explicitly and inspect the locally
cached remote refs (plus local branches) so the user knows the view may be stale.

## Double-claim detection (D12)

Before opening a task branch for `<slug>` in `team` mode, check whether another remote branch
already contains an active `pelizzai/data/tasks/<slug>/` directory.

When a double claim is found, stop and warn the user with concrete evidence from Git:

- the active `owner` (from `task.md` or the latest `claim`/`handoff` event),
- the remote `branch` holding the active record, and
- the latest event (timestamp, type, and one-line summary).

Ask how to proceed with real options and a recommendation:

1. **Coordinate a handoff** — pick up or wait for the teammate's branch so work does not duplicate.
2. **Continue in parallel** — open a separate branch/slug with explicit awareness of the overlap.
3. **Switch task** — pick another unblocked task while the existing claim finishes.

## Structured handoff event (C14)

Handing off a task to another person in `team` mode writes `<YYYYMMDD-HHMM>-handoff.md` under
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
   contains `pelizzai/data/tasks/<slug>/` with a `handoff` event (or active record from another
   owner), and local `pelizzai/data/state.md` is missing or points to another task. If local
   `state.md` holds another unfinished task, confirm with the user before overwriting it.
2. **Reconstruct local `pelizzai/data/state.md`:** write the git-ignored local cursor from `task.md`,
   the latest `handoff` event, and Git (`git log`, branch, SHAs). This is a plain local file write
   and creates no commit.
3. **Inherit task decisions without re-asking** (recap concisely from the versioned record):
   `slug`, `track`, `lane`, `branch`, `base-ref`, `base-sha`, `spec`, `plan`, technical decisions,
   accepted risks, completed progress (`T<n>`), `commit-strategy`, and `kickoff: ratified <YYYY-MM-DD>`
   (so writegate Rule B recognizes the ratified kickoff and does not block authorized product edits).
4. **Confirm only machine/account-dependent items** — these never transfer across clones or users:
   - `isolation` (`branch` vs `worktree`, and local `worktree-path`),
   - `execution-mode` (filtered by the receiving machine's demonstrated capabilities), and
   - `role-models` (each dispatched role's model/effort belongs to the receiving user's account).
   In `pelizzai-execute`, the setup gate recaps items 0 and 3 without re-asking and asks only
   items 1, 2, and 4.
5. **Surface open human decisions:** any item marked `decide: human` in the handoff goes to
   `pelizzai-interview` before dependent work runs.
6. **Optional new claim:** after local setup is confirmed, append a `<YYYYMMDD-HHMM>-claim.md`
   event recording the new `owner` (travels in the next task commit) so the board reflects current
   ownership.

## Closeout (`pelizzai-finish`)

At closeout in `team` mode (`pelizzai-finish` §2b — see
[consumer-closure.md](../../pelizzai-finish/references/consumer-closure.md)):

1. Consolidate the task's `owner` and a concise handoff summary (who opened, who picked up, and the
   handoff chain from `pelizzai/data/tasks/<slug>/`) into `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md`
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
- session-start board nudge.
