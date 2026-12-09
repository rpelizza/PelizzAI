# Consumer closure — write-back, closure commit, maintenance nudge

Consumer-only depth behind `pelizzai-finish` §1.6, §2b and §5. Source mode (see
`pelizzai-onboard`) skips all of it: no `pelizzai/` runtime, no cursor migration, no closure
commit, `delivery-head = validated-head`. The section numbers below (§1.5, §2a, §3, §4) refer to
SKILL.md.

## §1.6 Closure write-back — the delivery feeds pelizzai/data (recommend-and-ratify)

Run it once, after the §1.5 net and BEFORE the destination offer (§2a): every ratified write below
lands in the working tree first and travels **inside the §2b closure commit** — never a second
commit, never after the seal. A delivery produces knowledge in three shapes, each with a versioned
home the happy path must feed — the migration at the seal erases whatever stays behind in the
cursor. (A lesson about the harness itself becomes a proposal through the normal task flow, per
`pelizzai-evolve`.)

**a) Baseline rows → `pelizzai/data/verification-standard.md`.** Cross the surfaces the final
validation approved (the same evidence §1.5 reads) against the Baseline table. A surface approved
with numbers different from its recorded row → propose the row's REPLACEMENT (replace, never
append; the superseded numbers survive in this task's `pelizzai/data/history/` file). The
closeout is the moment the new number is proven, and this is the deliberate ratified change the
standard demands — never during a correction: at this point the delivery is already approved and
sealed content, so the "fix the output, not the criterion" guard does not apply to it. A ratified
replacement also records, in the `pelizzai/data/history/<file>` file the §2b
migration creates, one line with the superseded row, the new numbers, and the evidence — that is
how "the superseded numbers survive in history/" actually happens: the migration alone copies
only the task block. Declined →
the stale row stays; record the gap in the destination report, because a baseline nobody replaces
judges the next regression against the wrong number.

**b) Incidents and recurrence → `pelizzai/data/learnings.md`.** Enumerate the defects CONFIRMED
during this delivery — including those found and fixed in review rounds inside a feature task,
not only work that entered as a bug: `pelizzai-diagnose` is one confirmation path, not the only
one. **Recurrence identity is deterministic:** an existing entry MATCHES a confirmed defect only
when its `root cause` names the same causal mechanism AND its `scope:` covers the defect's path —
symptom similarity is not identity, and a doubtful match is presented to the user, never resolved
silently. Entries with `status: candidate` or `promoted` count, in the active file and in every
archive; a `retired` entry never counts as recurrence — its failure mode was declared impossible,
so a new occurrence means the retirement was wrong: flag exactly that. For each confirmed defect,
first read the delivery's commits (`<base-sha>..<validated-head>`): a line `incident: declined
<cause>` in a message (`pelizzai-diagnose` writes it, naming the defect) means the user already
declined an entry for that cause, so neither offer below is made again for it. Then:

- **No entry in the Incident log** → offer it ONCE as an incident candidate, with every
  `pelizzai-evolve` candidate field (trigger, root cause, smallest durable fix, rule learned,
  scope, revert, provenance, `cause:`, `incident:`, `status: candidate` — see
  `pelizzai-evolve` → `templates/learnings.md`; remedy and proof wait for the promotion). An
  entry that was expected from the fix's own commit (`pelizzai-diagnose` proposes it there) and is
  missing gets flagged as such — the offer repairs the omission, it does not normalize it.
- **Entries matching by the identity rule above exist with status `candidate` or `promoted`, but none carries this delivery's `incident:`** → this
  occurrence has no entry of its own: offer ONCE a new entry for it (the template counts distinct
  incidents, so a recurrence that never gets its own entry is never counted), then count it as
  the next bullet says.
- **Entry already present with `status: candidate` or `promoted`** → it is a **recurrence**.
  Count it over the WHOLE corpus
  (`learnings.md` plus every existing `pelizzai/data/history/learnings-<YYYY>.md`) and at 2–3
  occurrences offer the promotion via `pelizzai-evolve` (ratified, never automatic — recurrence
  alone does not promote: evolve also requires a remedy on its ladder and the proof). An entry
  whose `incident:` is this delivery's own (typically the one `pelizzai-diagnose` wrote in the
  fix's commit) is this delivery's occurrence, not a repeat.
- **Entry present but `retired`** → no count, no promotion: only the wrong-retirement flag from
  the identity rule above — the failure mode declared impossible happened again.
- **Recurrence with the rule ALREADY in Active rules, or a `promoted` entry with a proven remedy**
  → not silence either: the standing rule or remedy did not prevent the defect, which is the
  worth-it gate's second condition — flag THAT to `pelizzai-evolve` in place of the promotion (an
  `instruction-only` rule is the first to move up its ladder).

While touching the file, check its budgets **per section, never summed** (the ceilings are
`pelizzai-evolve`'s) and route a section at or past its ceiling — the valve (retire / archive with
pointer / split) — to `pelizzai-evolve`: the ceilings are hard, so reaching one already engages it.

**c) Marked lessons — swept from the cursor before the migration buries them.** Scan the block
the seal is about to migrate — the `## Progress` lines and the `data/reports/` files they link
(reports are git-ignored: this sweep is their only exit) — for the explicit `lesson(evolve):`
marker from the state template. The marker is the ONLY form the sweep recognizes; equivalence is
never inferred. A marker whose value is `none` or a template placeholder (`<...>`) is the
template's own scaffolding, not a lesson: skip it — never present it for ratification and never
let it reach `learnings.md`. A line that reads like a lesson but carries no marker is pointed out to the user
as exactly that — an unmarked candidate — and only the user's answer turns it into one: record
the absence, do not promote inferred text. Present each marked lesson for promotion or
registration via `pelizzai-evolve`. The migration keeps the block intact in `history/`, but
nobody re-reads history looking for rules: a lesson not swept here dies as archaeology.

The ratifications of (a)+(b)+(c) produce an explicit **allowlist** — the knowledge files
(`verification-standard.md`, `learnings.md`) actually ratified this closeout, possibly empty.
The §2b guards judge the closure against it.

## §2b Seal the closure in `delivered` (metadata-only commit)

`delivered` = content sealed + destination executed; it is recorded BEFORE leaving the task branch
(the history file rides along in the PR). The cursor is **local per dev and git-ignored**: every
cursor edit below is a plain file write that is never staged or committed. In the
`pelizzai/data/state.md` already carrying the seal:

1. **Migrate the intact block and deflate the cursor** along the boundary defined in
   `pelizzai-execute` → [references/delivery-seal.md](../../pelizzai-execute/references/delivery-seal.md).
   First apply step 2 to the cursor (`phase: delivered`, `confirm:`, and `destination:` with the
   exact 2a choice — publish, publish + PR, keep local, or discard/archive — since `confirm:` alone
   does not tell a plain push from a PR), so the copied block carries the destination; then copy the task fields + the
   `T<n>`/`next`/`pending` lines faithfully into `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md`
   (with `-2`, `-3`, … appended when that path already exists in the base or on the branch; the
   seal's rule) (VERSIONED), return `## Active task` and `## Progress` to the template placeholders, and leave
   in `## History` **one** index line
   (`- <date> <slug> — delivered — <result ≤10 words> → data/history/<file>`). The cursor shrinks
   back to template size HERE, at closeout — it does not stay bloated through the whole
   `delivered` window. Preserve `slug`, `phase`, `branch`, `base-ref`, `base-sha`,
   `validated-head`, `commit-strategy`, `worktree-path`, `confirm:`, and `destination:`: the destination (Step 3)
   and the later observation still read them. Only when `collaboration-mode: team` is set in
   `pelizzai/profile.md` and `pelizzai/data/tasks/<slug>/` exists on the branch, also consolidate
   the task's current `owner` (latest applicable `claim`/`handoff`) and a concise handoff summary from `pelizzai/data/tasks/<slug>/` into
   `pelizzai/data/history/<file>` and remove `pelizzai/data/tasks/<slug>/` in this
   same closure commit so `pelizzai/data/tasks/` holds only active tasks and new branches cut from
   `main` never inherit delivered task folders (the full event trail stays in `git log`; see
   [team-record.md](../../pelizzai-continuity/references/team-record.md)). In `solo` mode (or when
   `collaboration-mode` is absent) and in source mode, skip this step completely.
2. (Applied before step 1's copy.) Set `phase: delivered` and record `confirm:` with the observable condition that becomes `done`,
   derived from the destination chosen in 2a: publish/PR → `base-ref contains validated-head
   (PR/branch integrated)`; keep local → `local delivery accepted by the user`; discard/archival
   (option 4) → `archived locally, no merge expected` (it is not a delivery onto a base: §3d
   decides archive or discard; the observation becomes `done` when the archive is accepted, or
   `abandoned` if discarded).
3. Check that the `## History` index line (step 1) is dated as `delivered`, without promising
   merge/`done` yet — that stamp comes from the later observation.
4. Update the date.

**Interrupted closeout (resumed by `pelizzai-resume`).** Re-enter idempotently, never repeating a
done step destructively: (a) no history file for this delivery yet → restart at step 1; (b) an
uncommitted history file for this delivery exists (identity matches) → first check it is complete:
while the cursor still holds the block, compare the file with it and rewrite the file from the
cursor if lines are missing; once the cursor is deflated, a file without its `Progress` lines is
incomplete — report it and rebuild the missing lines with the user, never commit it as is. A
complete file is kept intact, never re-copied from a deflated cursor, and finish only the migration steps still pending (deflate the
cursor, the `## History` index line, the team consolidation); (c) the §1.6 allowlist and ratified
proposals are not recoverable from the cursor → re-present those changes and get the user's
ratification before the closure guards; (d) the closure commit exists but §3 has not run or stopped partway → for the recorded
`destination:` (ask again when it is missing), first check the remote branch and any existing PR,
skip a push already confirmed on the remote, and run only the pending step (the `partial` rule in
§3b: a confirmed push without a PR repeats only `gh pr create`); when a worktree delivery is
in play, apply the same §4 pending check as (e) below; (e) §3 finished for the recorded
`destination:` — decide §4 by verifying the copy. Detect a worktree delivery from a preserved
non-`<none>` `worktree-path` whose path still exists (or `git worktree list`), **not** from
`isolation: worktree` (the seal returns `isolation` to its template placeholder and keeps
`worktree-path`). A kept worktree alone is not pending. First check identity of the main
cursor (`slug`/`branch`). When it belongs to another task B, distinguish a **finished** copy of
this delivery A (this delivery's `## History` index line already on main, and every linked
report either present with the same content or already renamed per §4) from a **still-pending
first copy** (that index line still missing, a linked report still absent, or a linked report
present with different content). A finished copy must not trigger §4 — do not sideline B to
re-apply it. A pending first copy still runs §4: confirm with the user, copy B aside to
`pelizzai/data/handoffs/` first (same pattern as §4 / `pelizzai-resume`), then copy A and the
reports. Pending for **this** delivery also when main is the same task (or still holds this
delivery's placeholders) and still lags the seal — missing this
`validated-head`/`confirm:`/`destination:` at `delivered` or `done`, this delivery's `## History`
index line, a linked report still absent on main, or a linked report present on main whose
content differs from the worktree's → run §4 for what lags, then reconcile. When the
collision is found **before** the §2b migration, §4's normal rename applies: rename this
delivery's report in the worktree to the next free `-2`, `-3` and update the link in the
cursor's `## Progress` so the migration copies the new path. When the collision is found
**after** the closure commit (cursor already deflated, history file already versioned), do
not invent Progress lines: rename the worktree report to the next free name, rewrite every
link to that report inside the delivery's versioned history file on the task branch, and
commit that path fix alone as a metadata correction on the same branch — never a second
`chore: seal task as delivered`. If §3 already published, push the correction (and leave the
PR to pick it up); then copy the renamed report to main. Both deliveries keep their own
report content; the history link must name this delivery's file. If main is already
`phase: done` for this delivery, or is ahead for the same task, never overwrite the cursor with
the worktree's; if only reports are still missing or collide by content, apply the same
rename/link recovery above, copy those reports alone, and keep the main cursor; otherwise
skip §4 and reconcile (or stop) from main; and only then does reconciliation apply later.
Source mode has no §2b: a native record in `phase: delivered` goes straight to the
native-record reconciliation.

Stage **only** the history file the migration just generated, the `pelizzai/data/` knowledge
files §1.6 ratified (when any), and — only when `collaboration-mode: team` and
`pelizzai/data/tasks/<slug>/` exists — the removal of `pelizzai/data/tasks/<slug>/` (all of it
travels in this same closure, never in an extra commit; never `git add -A`):

```bash
git add -- pelizzai/data/history/<file>
# only when §1.6 ratified writes to them:
git add -- pelizzai/data/verification-standard.md pelizzai/data/learnings.md
# only when collaboration-mode: team and pelizzai/data/tasks/<slug>/ exists (deletion only):
git rm -r -- pelizzai/data/tasks/<slug>/

# PRE-COMMIT guard — read and judge BEFORE git commit: the staged set must equal
# EXACTLY the history file + the §1.6 allowlist + (in team mode only) deletion-only entries
# under pelizzai/data/tasks/<slug>/, nothing more. A knowledge file staged but NOT on the
# allowlist, or any addition/modification under pelizzai/data/tasks/ (or another slug), is an
# unratified write: unstage it and stop — the guard interrupts the action; it does not report it
# after the fact.
git diff --no-renames --cached --name-status
# in team mode, verify every entry under pelizzai/data/tasks/ is strictly `D` for this `<slug>`:
git diff --no-renames --cached --name-status -- pelizzai/data/tasks/

# and judge the PATCH, not only the path: every hunk below must correspond to one
# §1.6 proposal the user ratified — a hunk no proposal covers is an unratified write
# even inside an allowlisted file: unstage and stop.
git diff --cached -- pelizzai/data/verification-standard.md pelizzai/data/learnings.md

git commit -m "chore: seal task as delivered"
```

Before executing the destination, prove the three guards:

```bash
# second guard, after the commit: the committed set must repeat the staged set (same
# allowlist rule as the pre-commit guard, including strictly `D` deletion-only entries under
# pelizzai/data/tasks/<slug>/ in team mode — no edits or additions under tasks/) — an extra file
# or non-deletion entry here got past it: the closeout is invalid.
git diff --no-renames --name-status <validated-head>..HEAD

# and repeat the per-hunk decision after the commit — an extra hunk invalidates the closeout,
# exactly as it did before the commit.
git diff <validated-head>..HEAD -- pelizzai/data/verification-standard.md pelizzai/data/learnings.md

# no product difference outside the harness metadata (the knowledge files and, in team mode only,
# the deletion-only removal of pelizzai/data/tasks/<slug>/ are excluded here because the allowlist
# and --name-status checks above already judge them — excluded is not exempt).
# solo mode (or no tasks/<slug>/):
git diff --quiet <validated-head>..HEAD -- . ':(exclude)pelizzai/data/history/*' ':(exclude)pelizzai/data/verification-standard.md' ':(exclude)pelizzai/data/learnings.md'
# team mode (when removing pelizzai/data/tasks/<slug>/ — never widen to tasks/*):
git diff --quiet <validated-head>..HEAD -- . ':(exclude)pelizzai/data/history/*' ':(exclude)pelizzai/data/verification-standard.md' ':(exclude)pelizzai/data/learnings.md' ':(exclude)pelizzai/data/tasks/<slug>/*'

# must be empty
git status --porcelain --untracked-files=all
```

Record `closure-head=$(git rev-parse HEAD)` and `delivery-head=$closure-head` for this run's
operations only. A hook that included another file or left dirt invalidates the closeout; stop, do
not make another corrective commit.

## §5 Maintenance nudge (read-only)

In a consumer, after the destination, without blocking or altering the delivery — everything here
is propose-and-confirm and coordinator action; a team member only flags the gap in the report:

- **Cadence due:** this is the **primary trigger** of the domain-skill cadence — the Claude Code
  hook is only a safety net. Check the **two** triggers in the
  `pelizzai/data/review-domain-skills.md` ledger: (a) review — commits since `last-review` or days
  elapsed; (b) full repo-scan since `last-full-scan`. Thresholds live in `pelizzai-skill-lab`
  → `references/domain-skill-maintenance.md`. Either one due → suggest **once** invoking
  `pelizzai-skill-lab` in maintenance mode, saying which trigger is due. Below the
  thresholds, say nothing; if the user defers, do not repeat it in the same session.
- **New stack adoption (adoption-driven):** check in this task's closed range
  (`git diff <base-sha>..<validated-head>` over manifests/lockfiles) whether a significant
  dependency or service was adopted without a covering domain skill. If so, propose ONCE creating
  the skill, grounded in context7/the official docs for the version `pelizzai-skill-lab`'s version rule gives
  (when the rule does not settle it — no pin or ratified version, or sources in conflict — say it is unresolved and run the rule only after `create`): "The
  task adopted `<lib@version>` with no covering domain skill. Create one now? [create · defer ·
  don't create]". Recommend `create` for high-leverage libs (auth, payments, ORM/data, framework,
  queue/sensitive infra) and `defer` for a trivial utility; the writing only happens after the
  "yes", via `pelizzai-skill-lab`, as a new task on its own branch based on a ref that contains
  this delivery (the sealed delivery is never touched; that task records the version the rule settles).
- **Maintenance not armed:** if the cadence hook is installed but the ledger is missing, say so
  ONCE ("cadence inactive: no ledger; run the minimal initialization of `pelizzai-onboard` to arm
  it") to distinguish "off" from "broken".
- **Bulky state:** if `pelizzai/data/state.md` grew past ~60 lines, suggest compacting once
  (advisory) — the whole template is ~50. The intact-block migration to `data/history/` at the
  `delivered` seal already slims the state; condensing what remains is propose-and-confirm.

No hook and no ledger: silent no-op.
