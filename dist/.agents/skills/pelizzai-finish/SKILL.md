---
name: pelizzai-finish
description: "Deliver validated work. Use after final validation for 'finish the task', 'close this out', 'open a PR', 'push this branch', 'wrap up the branch', or to keep the work local. Integrates exactly the validated content, with no new changes. Not for validating — that is pelizzai-verify."
---

# PelizzAI Finish

## Goal

Integrate **the content that was validated**, with no hidden final round of mutations. Squash,
security, frontend, documentation, fixes, and tests belong to the preceding flow and this skill
runs none of them. What it does before any destination is a **safety-net check** (§1.5): if a
touched surface got through without the matching overlay, it offers once to return the delivery to
the cycle — without blocking and without patching after the seal. It then runs the **closure
write-back** (§1.6): the knowledge this delivery produced — approved baseline numbers, confirmed
defects, lessons marked for promotion — returns to `pelizzai/data/` before the seal,
recommend-and-ratify, so the happy path feeds the memory instead of burying it in the cursor. This skill closes in
`phase: delivered` (content sealed + destination executed) and records `confirm:`; `done` is
observed, not declared — the observation happens at the next opening/resumption, never here. This
skill:

```text
consumer: validated-head → closure `delivered` (history/ from the migration) → delivery-head
source:   validated-head ──────────────────────────────────→ delivery-head
                                     (done observed later, outside this skill)
```

**Announce on start**, in the conversation's language: that you are using the PelizzAI Finish skill to integrate the already-validated content. Everything this flow says to the user — questions, proposals, evidence, verdicts, confirmations, closeouts — follows the conversation's language, even when this skill is read in isolation.

## Source mode — no consumer runtime

If the source repo sentinel is present, do not look for or create `pelizzai/data/state.md`. Take
`branch`, `base-ref`, `base-sha`, and `validated-head` from the execution record; require a safe
branch, `git rev-parse HEAD == validated-head`, and a clean working tree. Set
`delivery-head=validated-head`, skip the closure commit, and run §1.5 (the coverage net, with its own source-mode clauses) and §1.7
(the architecture review offer) — only §1.6, the knowledge write-back, is skipped — and then go to
**Resolve the destination**. Without an external request, recommend keeping local and wait for the
choice. When finished, mark the execution record
`phase: delivered` with `validated-head`, `delivery-head`, `confirm:`, and the destination status;
`done` is observed later (same reconciliation, in the native execution record, without creating
`pelizzai/`). Any divergence goes back to the lifecycle.

The state/closure sections below apply only to consumer projects.

## Invariants

```text
- One task/state represents a single Git repository.
- On entry, HEAD == validated-head.
- The working tree is clean: the cursor is git-ignored, so the seal written to it is not dirt.
- After the seal, no squash/rebase/reset/amend, overlay, formatter, codegen, snapshot-writing test,
  doc generator, or fix runs.
- A coverage gap (security, UI, documentation) becomes an explicit offer in §1.5, never silence;
  accepting it returns the task to the validation cycle — it never becomes a post-seal patch.
- In consumer mode only, the single new commit touches only harness metadata:
  the pelizzai/data/history/<file> the seal's migration just generated; only when
  §1.6 ratified them, pelizzai/data/verification-standard.md and pelizzai/data/learnings.md, and
  (only when collaboration-mode: team in pelizzai/profile.md) the deletion-only removal of
  pelizzai/data/tasks/<slug>/ after consolidating owner and handoff summary into the history file
  (references/consumer-closure.md and ../pelizzai-continuity/references/team-record.md).
  The cursor is git-ignored (`pelizzai-execute` → `references/state-cursor.md`): it never
  enters a stage, a commit, or a guard.
  Source mode (see `pelizzai-onboard`) creates no pelizzai/ and makes no closure commit:
  delivery-head = validated-head.
- Every §1.6 write is recommend-and-ratify: nothing lands in verification-standard.md or
  learnings.md without the user's explicit yes, and a decline is recorded, never silent.
- Keeping local is the default recommendation, but it still requires an answer at the gate.
  Push/PR, worktree removal, and discard require an explicit per-task decision: they are never
  applied from a profile default nor inherited from another task.
- Never use reset --hard, branch -D, worktree remove --force, or automatic stash.
```

## 1. Fail-closed gate on the sealed content

Read `project`, `branch`, `base-ref`, `base-sha`, `validated-head`, `isolation`, and
`worktree-path` from the state. Confirm that `project` is the current repository root and run:

```bash
git branch --show-current
git rev-parse HEAD
git rev-parse "<base-sha>^{commit}"
git rev-parse "<validated-head>^{commit}"
git status --porcelain --untracked-files=all
git diff --name-only
git diff --cached --name-only
```

Stop and go back to the validating flow when any item fails:

- branch empty, a protected branch per `pelizzai-isolate`, plus the `base-ref` name, or different from the state;
- `validated-head` missing, abbreviated, invalid, or different from `git rev-parse HEAD`;
- staged change;
- a risk acceptance the delivery relies on whose `expires` date has passed (`pelizzai-security`
  owns the rule; a seal can sit for days before closeout, and checking here keeps the answer ahead
  of the destination offer). It goes back to the user: renew it with a new date, or fix the
  finding. Either way the candidate changes, so record `validated-head: <none>` and return to
  final validation (`pelizzai-security`, "Writing the entry changes the candidate");
- any modified or untracked file (the git-ignored cursor does not appear in the status);
- evidence of review/checklist/verification predating the last fix;
- an overlay recorded in `overlays:` that never ran — the plan promised and did not deliver; go
  back and run it there. A touched surface nobody ever recorded does **not** stop here: it falls
  into the §1.5 net, which offers instead of blocking.

**A tracked cursor blocks every closeout.** If a consumer's cursor is tracked by Git — it appears in
the index (ask Git whether the cursor path is among the tracked files) — any write to it
(`validated-head`, the seal) shows as a modified file and the clean-tree requirement can never
hold. Do not work around it. The exit: stop the tracking while keeping the local file, add the
cursor to the git-ignore that `pelizzai-onboard` prescribes, and commit that change on its own,
with the user's confirmation. That is a metadata commit, outside the `squash-final` "one content
commit" count below. It moves HEAD, so the seal must be renewed. Say up front: when the ignore
entry is missing, onboard's exit commit also includes the `.gitignore` edit, so the exemption
below does not apply and the task returns to final validation (`pelizzai-execute` →
`references/final-validation.md` §3). When the entry was already there and the commit only
untracks the cursor, the content did not change and it does not go back through the review:
capture the new HEAD as the candidate-head and prove, with `git diff --name-status <old-head>..HEAD`,
that the output is exactly one line, `D` on `pelizzai/data/state.md` (the file leaves the index and
stays on disk); then run `pelizzai-verify` on it to record a fresh `validated-head` before
returning here. Any other line in that range is content or configuration nobody reviewed, and the
same return to final validation applies. In a project with more than one developer, warn that
once this change is integrated, each other clone must copy its cursor aside before pulling it and
restore it afterwards — otherwise the pull deletes (or aborts over) that clone's cursor.
`pelizzai-onboard` catches this earlier, at bootstrap/remap.

If `commit-strategy: squash-final`, confirm the consolidation happened **before** the seal (in
general, one content commit in the `base-sha..validated-head` range). Do not try to fix history
here; go back to `pelizzai-execute` and revalidate the new candidate.

If there are stray commits on a protected branch, preserve them by creating a rescue branch and
stop. Hand over manual instructions to reconcile the protected branch; do not auto-reset.

## 1.5. Coverage safety net (an offer — it does not block)

Overlays are the router's and the plan's responsibility and run **during execution**, before the
final review and `validated-head`; this section does not pull them here. It is the **last net**: it
catches the surface that escaped classification back then. Run it once, with the §1 gate green and
before offering the destination.

Cross the closed diff against the recorded coverage — `overlays:` in the state (in source mode, in
the execution record) plus the final-validation evidence:

```bash
git diff --name-only <base-sha>..<validated-head>
```

Classify each surface as COVERED or UNCOVERED:

```text
- Security       → pelizzai-security: auth/authorization, untrusted input, SQL/query, secret,
                   sensitive data, upload, deserialization, CORS/SSRF, header, new dependency.
- UI             → pelizzai-interface: component, page, screen route, style, visual state.
- Documentation  → pelizzai-docs: new stable human-facing surface — route,
                   command, public API, screen.
```

**Covered: do not ask.** An overlay recorded and evidenced in the final validation is settled;
repeating the question at closeout is noise and undermines the work already done. A security
surface counts as COVERED only when the final review's security verdict lists it as touched, with
the lenses applied. The verdict is present on every delivery sealed through the final review; the
bug and tweak tracks have none, and there the classification follows the overlay record. A surface
the diff shows but the verdict omitted or declared untouched is UNCOVERED — this net exists to
catch a classification error, so it never trusts the classification it is checking.

**Uncovered: offer ONCE**, one question per surface, in the order security → UI → documentation,
with the cost on the table:

```text
The diff touches <concrete surface> and no <area> overlay covered this delivery.

Running `<skill>` now is late: the seal falls and the content returns to the cycle (overlay →
consolidation → final review → new validated-head), which delays the delivery. Even so, late
beats delivering uncovered.

Run it now, or proceed to the destination accepting the gap?
```

- **Accepted:** do not run the overlay here nor create a corrective commit after the seal. Record
  `validated-head: <none>` (source mode: in the execution record, without creating `pelizzai/`),
  note the surface under `## Progress` → `pending`, and return the task to
  `pelizzai-execute` → **Final delivery validation** (`references/final-validation.md`), step 1 (run overlays). The corrected
  content is reconsolidated, re-reviewed, and sealed again, and only then comes back to this
  skill. "The delivered content is exactly the validated content" is not traded away for speed.
- **Declined:** proceed to §2a without insisting. Record the accepted gap in one line (`pending`)
  and repeat it in the destination report — an informed refusal is the user's decision; silence
  would be a harness failure.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP), do not open the offer: report the
uncovered surface to the coordinator.

## 1.6. Closure write-back — the delivery feeds pelizzai/data (recommend-and-ratify)

Consumer only; source mode skips this section (no `pelizzai/` runtime — a lesson about the
harness itself becomes a proposal through the normal task flow, per `pelizzai-evolve`). Run it once, after the
§1.5 net and BEFORE the destination offer (§2a): every ratified write lands in the working tree
first and travels **inside the §2b closure commit** — never a second commit, never after the seal.
A delivery produces knowledge in three shapes, each with a versioned home the happy path must
feed — the migration at the seal erases whatever stays behind in the cursor: (a) approved
baseline numbers → `verification-standard.md`; (b) defects confirmed during the delivery and their
recurrence → `learnings.md`; (c) lessons marked `lesson(evolve):` in the cursor, swept before the
migration. Every proposal is recommend-and-ratify; the ratifications produce an explicit
**allowlist** — the knowledge files actually ratified this closeout, possibly empty — that the
§2b guards judge the closure against.

Read [references/consumer-closure.md](references/consumer-closure.md) §1.6 when you run the
write-back in a consumer (baseline replacement, recurrence identity and counting, the marked-lesson
sweep, file budgets).

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP), open no ratification gate: report the
candidates — baseline deltas, incident candidates, marked lessons — to the coordinator.

## 1.7. Architecture review offer (read-only, once)

Architecture degrades where no single diff looks, so closing a wide delivery is the one moment the
harness can see the signal. After §1.6 and BEFORE the destination offer (§2a), when the delivery
came through lane `standard` or `exploratory` AND the closed diff (`<base-sha>..<validated-head>`,
the same command as §1.5) touches **three or more top-level modules or packages** — the project's
first-level source directories or workspace packages; root files, documentation, `pelizzai/`
metadata, and generated or mirrored output (`dist/`, `.agents/`) do not count — offer ONCE a read-only `pelizzai-architecture` review, worded in the conversation's language like
everything else this skill says to the user. Never in `tweak`,
`bug`, or `spike` deliveries: their diffs are narrow by contract, and a bug's friction belongs to
`pelizzai-diagnose`.

Declining is fine and costs nothing: record it in one line (`pending` in the consumer state; the
execution record in source mode) and repeat it in the destination report. Accepting does not delay
anything — the review runs AFTER the destination (§3, after whichever destination runs), read-only, and never reopens the seal. Under a
closed briefing (see `pelizzai-core` SUBAGENT-STOP), open no offer: report the signal to the
coordinator.

## 2. Resolve the destination and seal the closure (`delivered`)

Territory knowledge belongs before the execution seal. If closeout discovers a new atlas or
territory correction, a member under a closed briefing reports it to the coordinator. Otherwise,
reuse an explicit authorization covering the route; if none exists, use `pelizzai-interview`
to offer a follow-up or a return through execution and wait for the user's choice. Follow the
authorized route and reseal when needed; never widen the closure allowlist to admit an
unvalidated knowledge edit into a sealed delivery.

### 2a. Offer the destination

**Offer the destination** once. **Keep local** is recommended when no external intent was
expressed, but it is never auto-confirmed. Ask a single question and wait:

```text
How should the validated content be integrated?

1. Publish this branch without opening a PR
2. Publish this branch and open a Pull Request
3. Keep local
4. Prepare manual discard/archival

Which option?
```

On a trivial local task, the question can be short: "I recommend keeping local; confirm, or would
you rather publish/open a PR?". Still, wait for the answer. When external intent was already
expressed, confirm only the materially ambiguous target. The destination never comes from a
profile default.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the
coordinator.

### 2b. Seal the closure in `delivered` (metadata-only commit)

**Consumer only.** In source mode (see `pelizzai-onboard`) there is no cursor, no migration, and
no closure commit: skip this whole subsection —
`delivery-head = validated-head` — and execute the destination (§3) directly.

In a consumer, `delivered` = content sealed + destination executed, recorded BEFORE leaving the
task branch. The closure: migrate the intact block to `pelizzai/data/history/` and deflate the
cursor (a plain file write, never staged), set `phase: delivered` and `confirm:` from the
destination chosen in 2a, stage **only** the history file, the §1.6 allowlist, and (only in `team`
mode) the removal of `pelizzai/data/tasks/<slug>/`, pass the pre-commit guard (staged set = history
file + allowlist + deletion-only `tasks/<slug>/`, judged per hunk), commit
`chore: seal task as delivered`, then prove the post-commit guards before executing the
destination. A hook that included another file or left dirt invalidates the closeout; stop, do not
make another corrective commit.

Read [references/consumer-closure.md](references/consumer-closure.md) §2b when you seal the
closure in a consumer (the migration steps, `confirm:` values, and the guard commands; for `team`
mode closeout details see [team-record.md](../pelizzai-continuity/references/team-record.md)).

## 3. Execute the destination

The destination was decided in 2a and the `delivered` closure is already committed (2b). Now
execute the chosen effect. Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP), do not
reopen the gate.

Immediately before any external effect, repeat:

```bash
test "$(git rev-parse HEAD)" = "<delivery-head>"
git status --porcelain --untracked-files=all
```

In a consumer, also repeat `git diff --no-renames --name-status <validated-head>..<delivery-head>` and require
only the closure metadata files — the `pelizzai/data/history/<file>` generated by
the seal's migration, the knowledge files on the §1.6 allowlist, and (only in `team` mode)
deletion-only (`D`) entries for `pelizzai/data/tasks/<slug>/`, nothing more (Invariants) —
and judge the patch per hunk: `git diff <validated-head>..<delivery-head> --
pelizzai/data/verification-standard.md pelizzai/data/learnings.md` must contain only ratified
§1.6 hunks. An unratified file or hunk blocks the publication.
In source mode, require `delivery-head == validated-head`.
Diverged? Stop; do not publish.

**After whichever destination runs:** if the §1.7 architecture review was accepted, run
`pelizzai-architecture` now — read-only, and it never reopens the seal.

### 3a. Publish without a PR

This publishes **the task branch**; it does not merge/push directly onto the base. Require a known
`origin` remote and push the closed SHA via an explicit refspec:

```bash
git push origin <delivery-head>:refs/heads/<branch>
git branch --set-upstream-to=origin/<branch> <branch>
```

Then confirm that `refs/heads/<branch>` on the remote points to `delivery-head` and record
`delivery-status: pushed`. Non-fast-forward, auth, network, or a divergent remote SHA fails
closed; do not force-push.

### 3b. Publish and open a PR

Do the exact same push and derive the base name from `base-ref` (for example,
`origin/trunk` → `trunk`). Then:

```bash
gh pr create --head <branch> --base <base-name> --title "..." --body "..."
```

The body carries the summary and the evidence/how to test. Without authentication, report the
blocker; do not switch the destination on your own.

On success, capture the returned URL, check the PR's head/base, and record
`delivery-status: pr-open` + the URL. This same transition closes a resumption that was `partial`.

Push and PR creation are separate checkpoints. If the push was confirmed and `gh pr create`
fails, record/report `delivery-status: partial`, the remote branch + SHA, and the PR error: the
content is already published, but the PR was not created. On resumption, reconcile the remote
branch and any existing PR; skip the already-confirmed push and repeat only the PR creation. Do
not revalidate content, do not create another closure commit, and do not change the destination on
your own.

### 3c. Keep local

Make no external effect. Report the branch, `validated-head`, and `delivery-head`; in source mode
record `delivery-status: local`.

### 3d. Prepare discard/archival

Ask for the literal confirmation `discard`. Even confirmed, the harness never forces deletion:

- offer to keep/rename the branch as a local archive;
- if it is already integrated, `git branch -d` is the only acceptable automatic deletion;
- if it is not integrated, hand the user the manual `branch -D` command and its SHAs,
  but do not run it;
- a dirty worktree is never removed; a clean worktree follows the §4 gate, without `--force`.

## 4. Worktree

**Cursor copy-back — in a consumer, at closeout, whether or not the worktree is removed.** The live
cursor is the worktree's copy (arrangement in `pelizzai-isolate` §5, "Cursor in a worktree"). Check the identity
(`slug`, `branch`) of the cursor already in the main checkout's `pelizzai/data/state.md`: if it
belongs to another task, confirm with the user and copy it aside to `pelizzai/data/handoffs/`
(git-ignored) first — the same pattern as `pelizzai-resume` — never a silent overwrite. Then copy
the worktree's cursor over it — a plain file copy, no Git — so the `delivered` seal, `confirm:`,
and the progress are what the next opening from the main checkout sees, even when the worktree
stays. Copy the git-ignored `pelizzai/data/reports/` files linked from the history block to the
main checkout in the same step, BEFORE any worktree removal, so those links stay valid on this
machine. Never overwrite a report already there with different content (another delivery with the
same date and slug). Check for that collision BEFORE the §2b migration: rename this
delivery's report in the worktree to the next free `-2`, `-3` name and update its link in the
cursor's `## Progress` line, so the faithful migration copies the new path into the history file
and the copy-back only copies under that name; both deliveries keep their own evidence. When
the collision is only found later (Interrupted closeout (e) after the closure commit), the
cursor's `## Progress` is already deflated — rename the report, rewrite the links in the
versioned history file, and commit that path fix as a metadata correction on the task branch
(never a second seal); if the destination already published, push the correction before the
copy-back.

**Removal.** Offer to remove the worktree only once the delivery counts as integrated. In a
consumer the REQUIRED condition is that the delivery's
`pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` file (the path the seal wrote, with its `-2`, `-3`
suffix if any) is present in the fetched remote-tracking base
(for example `git cat-file -e origin/<base>:pelizzai/data/history/<file>`) and proven to be this
delivery's, not an earlier one that reused the same slug and date: its blob in `origin/<base>`
equals the blob on the delivered branch (`git rev-parse origin/<base>:<path>` equals
`git rev-parse <branch>:<path>`), or the file names this delivery's `validated-head`; a name match
alone does not count. Branch ancestry (`git merge-base --is-ancestor <branch> origin/<base>`,
against the remote-tracking base since fetching does not move the local base branch) and a merged
PR are how the file usually gets there, never substitutes. The removal proof is `origin/<base>` after
a fetch, or the local base branch (`refs/heads/<base>`, e.g. `git cat-file -e <base>:<path>` and
`git rev-parse <base>:<path>` for the blob) when there is no remote for the base or the delivery was
merged locally. A local merge that is not pushed yet allows the removal, but `done` is stamped only
once the merge reaches `origin/<base>`; until then reconciliation reports that it is waiting for the
push. Why the file, not ancestry: the closure commit that adds the history
file comes after `validated-head`, and the file is what the later `done` observation reads. The
next task's branch is created from the fetched base, or the local base when there is no remote
(`pelizzai-isolate` §3), so it carries the file; `pelizzai-execute` → `references/delivery-seal.md` owns what reconciliation does on a
checkout that lacks it. In source mode there is no history file, so `validated-head` contained in
`origin/<base>`, or the PR merged, still counts. How `done` itself is observed is owned by `pelizzai-execute` →
`references/delivery-seal.md`, "Reconciliation of the previous delivery". A discarded or abandoned delivery (§3d)
is exempt from this test. So is a keep-local delivery (§3c), whose history file is read from the
delivered branch, which the harness never deletes (`delivery-seal.md`). For a delivery headed for integration (push or PR), before it lands recommend keeping the worktree and say why, in the conversation's language: the
`history/` file the seal generated lives only on that branch, and the later `done` observation
needs it, so removing the worktree now would strand the observation. The harness never deletes the
branch itself. Once the delivery is integrated, discarded, or a keep-local delivery is accepted, confirm the removal again, exit to
the main repository, verify it is clean, and use only:

```bash
git worktree remove <path>
```

Failure means stop and report. Do not use `--force`. Re-running §4 follows Interrupted closeout
(e): same-task identity first; lag includes the `## History` index line and linked reports; a
`done`/ahead main cursor is never overwritten (copy missing reports alone if needed); another
task on main is not lag. Detect the worktree delivery from `worktree-path`, not from
`isolation` (the seal clears that field). Nothing here is committed: the cursor is local, and the
state sealed in `delivered` is already lean (the intact block went to `history/`); the next
opening stamps `done` on the index before overwriting.

## 5. Maintenance nudge (read-only)

Consumer only, after the destination, without blocking or altering the delivery: propose-and-confirm
nudges (domain-skill cadence due, new stack adopted without a covering domain skill, maintenance
not armed, bulky state). A team member only flags the gap in the report. Source mode, or no hook
and no ledger: silent no-op. Read [references/consumer-closure.md](references/consumer-closure.md)
§5 when you reach this step in a consumer.

## Integration

**Called by:** `pelizzai-execute`, `pelizzai-diagnose`, and `pelizzai-quick-fix`, only
after their overlays and validation have recorded `validated-head`.

**Combines with:** `pelizzai-isolate`, `pelizzai-verify`,
`pelizzai-review`, `pelizzai-resume`, and `pelizzai-merge-recovery`. The §1.5 net
points to `pelizzai-security`, `pelizzai-interface`, and `pelizzai-docs` — always via
the return to `pelizzai-execute`, never by running the overlay inside this skill. The §1.7 offer
points to `pelizzai-architecture`, which runs read-only after the destination. The §1.6
write-back is `pelizzai-evolve`'s ratified channel invoked at the delivery edge: the proposals
are made here, the doctrine of what enters each file stays there.
