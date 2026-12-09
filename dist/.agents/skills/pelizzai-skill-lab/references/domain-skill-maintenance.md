# Domain-skill maintenance — detailed mechanics

How PelizzAI keeps domain skills alive as the project evolves, with an opt-in hook only when the
project has authorized it. This document describes **proactive** maintenance: detection and
proposal. An edit explicitly requested by the user skips the cadence proposal but does **not**
skip the anti-overwrite lock — reading the current skill, changing only what is needed, and
showing the diff before the change becomes final (see the Lifecycle) applies in both cases.

Every ledger write below assumes maintenance is armed; without it, follow `SKILL.md`'s ledger
rule (skip the write, except a retirement or a declined divergence, which go to the task record).

## The three maintenance axes

Two axes **update** skills that already exist; one axis **creates** the first skill for a newly adopted stack.

| Axis                | Trigger                                                              | Action                                                            |
| ------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Version-driven**  | The major version of a Stack baseline item changed in the manifests   | Re-read the current version's docs (`context7`) and **update** the existing skill (refresh) |
| **Rework-driven**   | The same fix was made by hand several times in git history            | The repeated pattern becomes a **rule** inside the existing skill |
| **Adoption-driven** | The task adopted a significant dependency/service NOT YET covered by a catalog skill (new top-level in the manifests/lockfiles, absent from the Stack baseline in `pelizzai/profile.md` AND from the catalog) | **PROPOSE CREATING** the first skill for that stack, grounded in context7 or current official documentation for the version the version rule gives — not just updating |

Detection is automatic within an authorized task; adoption follows the project's recorded
maintenance authorization. Without that authorization, the harness proposes and the user decides.

Three more triggers feed the update axes. They are events inside a task, not scheduled scans, and
each still ends in a proposal the user decides:

| Trigger | What happened | Where it goes |
| ------- | ------------- | ------------- |
| **Task changes an asserted pattern** | The per-task reviewer finds that the diff contradicts a rule of a domain skill | Update path in `pelizzai-execute` → `references/task-cycle.md` §3 ("A diff that contradicts a domain skill"); a declined change is recorded under `## Pending divergences` |
| **User decision recorded in a task** | A decision ratified during the task adds or changes a rule | A rule born `decision: <ref>` through the Lifecycle below |
| **Recurring finding** | The same review or verification finding keeps returning | `pelizzai-evolve` decides whether it becomes a rule; the skill edit then follows the Lifecycle |

## Lifecycle

Body standard and origin markers: [domain-skill-body.md](domain-skill-body.md). A domain skill
moves through these stages, and no stage is skipped, because each one catches a different failure:
the author's memory, the assertion's truth, and the user's authority (the user's explicit
approval, or the bounded standing authorization under "Bounded automatic adoption").

```text
proposed → written in the working tree → independent fact check → user approval → commit → (retired)
```

1. **Proposed.** A creation, an edit or a retirement is proposed to the user (bootstrap gate 2.5,
   a maintenance axis, or a task trigger above). Nothing is written yet.
2. **Written in the working tree.** The skill is written in the loaded canonical root, uncommitted.
   Nothing is committed yet. The catalog and ledger entries written in the working tree (bootstrap
   steps 4–5) stay uncommitted too, and are reverted together with a rejected skill, including any
   mirrored copies a sync created in the other roots. There is no drafts folder.
3. **Independent fact check.** Runs on every creation and on every edit that changes a rule,
   scoped to the **edited blocks** (`pelizzai-verify` → "re-verification scope is the block").
   A typo, link or format edit does not need it. Dispatch a subagent in clean context with the
   `task reviewer` model and effort from the `role-models` map (`pelizzai-execute` →
   `references/task-cycle.md` §8); it adds no new role or field. When delegation is unavailable
   (`pelizzai-execute` → `references/capabilities.md`), run the check inline as a separate pass over
   the edited blocks and label it "not independent" at the approval gate, so the user weighs it
   knowing no clean-context reader looked.
   - **Brief:** only the skill (or the edited blocks) and read access to the repository — not the
     session history and not the author's reasoning. For each rule: open the target named by its
     origin marker and compare.
   - **Output**, one line per rule: `<rule id or first words> | supports | does not support | no
     marker | <one-line evidence: file:line or doc section>`. `does not support` and `no marker`
     are findings, never softened.
   - A rule whose source is a user decision still needs the check to confirm that the decision
     reference exists.
   - A failing rule goes back to the author to correct against the source, or to be dropped; it is
     never published. Re-run on the corrected blocks.
4. **User approval.** The existing HARD-GATE of `pelizzai-skill-lab` applies: show the checked diff
   and get explicit approval, or rely on the bounded standing authorization, before the change is
   final. Without approval the edit is reverted from the working tree, together with any mirrored
   copies a sync created in the other roots.
5. **Commit.** Only now do the skill, the catalog entry and the ledger row travel in the commit.
   In the source repo the same facts go to the native execution record.
6. **Retirement.** A skill whose territory no longer exists, or whose rules no longer hold, is
   proposed for retirement, never retired on detection alone. Only with the user's approval:
   remove the skill folder from every mirrored root, remove its catalog entry, and record the
   date, the reason and the last commit SHA where the skill existed in the ledger's `## Retired`
   table. Git keeps the content, so a retired skill is recoverable from that SHA.

## Select by evidence before opening skills

At closeout, compare changed paths with `pelizzai/atlas.md` and each skill's explicit territory.
Use the per-skill reviewed SHA in `review-domain-skills.md`, not a date alone:
`git diff --name-only <reviewed-sha>..HEAD -- <territory-paths>`. Include affected lockfiles.
Also inspect uncommitted changes in that territory; HEAD alone cannot clear ongoing work.
No change and no incident → skip the skill without advancing its reviewed SHA.
Missing territory, invalid SHA or missing ledger row → `unknown`, never `clear`.

For a due skill, record three verdicts (`clear`, `drifted`, `unknown`) with evidence:
code (paths/contracts still exist), use (the skill actually reached work in its territory),
and source (claims still hold for the versions the version rule gives). Absence of a skill name in history is not
proof of non-use when the execution trace is missing. Read only relevant history returned by
`scripts/project-memory.mjs --query`; archived failures remain eligible evidence.

The cadence offers a pass; these signals determine its contents. A calendar threshold alone
never warrants opening or rewriting every skill. A clean pass records what was checked, not
an invented improvement. Change only the canonical source, validate it, then sync mirrors.

## Bounded automatic adoption

Default: `propose`. A user may authorize `apply-approved` in the project profile, naming skills,
allowed mechanical edits, checks and expiry/review boundary. This standing authorization may
cover re-grounding moved references or correcting an already demonstrated instruction; it
never expands product behavior, security policy, acceptance standards or external effects.
No matching authorization → show the concrete diff for approval. A new standing rule or a
change to the verification standard still needs its own human decision.

For either mode: capture source hashes, prepare the smallest diff, run the regression that
motivated it plus existing checks, and compare hashes again before applying. If the source
changed, rebuild the proposal instead of overwriting. Record evidence, authorization origin,
changed skills, reviewed SHA and rollback. Never silently edit core `pelizzai-*` in a consumer.

### Version-driven (refresh)

```text
1. Detect the drift: compare the current versions (manifests, lockfiles) against the ones recorded in the ledger/skill and against the **Stack baseline** in `pelizzai/profile.md` (written at bootstrap by `pelizzai-onboard`). With no lockfile pin, a manifest that moves past the ratified version leaves the version unresolved: ask the user to ratify the new one (`SKILL.md`'s version rule, step 3) before step 2.
2. Re-read the current version's docs via `context7` (without it, current official documentation — never memory).
3. Update the affected skill in refresh mode (see "Refresh never overwrites blindly").
4. Record in the ledger (axis = version-driven, new commit/ref, date).
```

### Adoption-driven (create from the manifest)

Version-driven and rework-driven only **update** what already exists. Adoption-driven is the only axis that **creates** outside bootstrap: it tracks the stack's real evolution between one repo-scan and the next, creating the first skill for a technology that arrived later. It only fires when a new, significant, uncovered stack enters the project.

```text
1. Detect the adoption: the manifests/lockfiles diff since `last-review` shows a new top-level,
   absent from the **Stack baseline** in `pelizzai/profile.md` AND from the catalog
   `pelizzai/domain-skills.md`.
2. Filter by leverage: only propose for significant external technology (framework, ORM/data,
   auth, payments, queue/sensitive infra). A trivial utility does not become a skill — the filter
   here is real leverage, not scarcity.
3. At the task's CLOSEOUT (read-only nudge from `pelizzai-finish`), present ONE grouped
   proposal — never a per-task gate (the quoted shape below is REFERENCE content: emit it in the conversation's language, identifiers verbatim): "The task adopted <lib@version from the version rule, or "version unresolved">, with no domain
   skill covering it. Create one now, grounded in context7 or current official documentation?
   [create · defer · don't create]". Recommended: "create" for high-leverage libs; "defer" for a
   utility.
4. Only after a "yes": create ONE skill (a mini bootstrap-write of one skill) reusing the
   authoring engine, grounded in context7 or current official documentation for the version
   the version rule gives — with no current docs available, defer (never invent from memory). Catalog it and
   record it in the ledger with axis = adoption-driven.
```

Coverage gaps flagged during consumption (inline/subagents/team execution touching a stack with no covering skill) feed this axis: they are collected and become ONE grouped proposal at closeout, never a mid-task creation. Drift/adoption detection is automatic (the intelligence stays); writing the skill requires a "yes" and never overwrites blindly — the same `propose → confirm → apply → record` as the other axes.

### Rework-driven (learning from history)

Git history is evidence of what the harness did well and of what required manual rework.

```text
1. Bound the window by the affected skill's last reviewed SHA and territory
   (`git log <reviewed-sha>..HEAD -- <territory-paths>`), including archived incidents. A global
   `last-review` date cannot exclude work in a skill skipped by another area's review.
2. Look for patterns: the same kind of fix made by hand repeatedly; conventions the team applied
   consistently; errors that repeat.
3. For each recurring pattern, propose turning it into a rule inside the relevant domain skill.
4. Check explicit approval or bounded standing authorization, apply (refresh), and record in the ledger.
```

## Refresh never overwrites blindly

The rule is the HARD-GATE in `pelizzai-skill-lab` §Maintenance mode — read the current
skill, change only what the new version/pattern requires, preserve the project's customizations,
show the diff BEFORE it becomes final (committed; the edit may sit in the working tree for the
fact check meanwhile), reconcile the catalog entry in the same step (consumer only) — and
each skill needs its own approval or the bounded standing authorization described above. Recreating
a skill from scratch on top of an existing one is forbidden. The flow is **detect → concrete diff →
validate → check authorization → apply → record**.

## Cadence (triggers)

**Hybrid** model: portable core in the skill + optional reinforcement hooks in Claude Code/Codex.

### Portable core (when closing the task)

Applies in the active skill roots (`.claude`/`.agents`); Cursor is just an adapter. This block is
the cadence's **primary trigger**: `pelizzai-finish` consumes it in the closeout's read-only
nudge (§5), a natural milestone that neither interrupts the flow nor blocks delivery. The hook
is only a safety net, every 10 interactions. When completing a task that touched
code:

```bash
# ledger dates — parsing ANCHORED on the label (robust to line order; reads BOTH dates)
last_review=$(grep -oE 'last-review:[^0-9]*[0-9]{4}-[0-9]{2}-[0-9]{2}' pelizzai/data/review-domain-skills.md | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' | head -1)
last_full_scan=$(grep -oE 'last-full-scan:[^0-9]*[0-9]{4}-[0-9]{2}-[0-9]{2}' pelizzai/data/review-domain-skills.md | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' | head -1)
# commits since the last review
count=$(git rev-list --count --since="$last_review 00:00" HEAD 2>/dev/null || echo 0)
```

> Commands in sh/Bash; in a fleet without POSIX (e.g. PowerShell only), use the equivalent — the `.ps1` hook already implements the same label-anchored read.

```text
- Review threshold: count >= 10 commits OR > 10 days have passed since last_review.
  The DAYS axis is the anchor (a short, predictable cadence); commits only BRING FORWARD
  the nudge when there is a real burst of work. The cadence is deliberately short: field
  feedback showed that long thresholds let domain skills age without warning — better to
  remind early (advisory, once, with snooze) than too late.
- Threshold crossed → propose ONCE (reference shape; emitted in the conversation's language):
  "We have accumulated <count> commits / <days> days since the last domain-skill review.
   May I run maintenance (pelizzai-skill-lab) now? Proceed now or leave it for later?"
- Below the threshold → say nothing and finish.
- "Warn once, never block." If the user defers, do not repeat it in the same session nor
  for the next ~7 days (the hook persists that suppression window; see below).
```

Full repo-scan: if > 15 days have passed since `last-full-scan`, propose a broad re-scan (reusing `pelizzai-onboard`) and update the impacted skills.

### Reinforcement hook (every 10 interactions — Claude Code and Codex)

The hook `.claude/hooks/pelizzai-cadence.mjs` is a `UserPromptSubmit` that counts interactions and, every 10, checks the git delta; if the threshold is crossed, it injects a short reminder. The thresholds are the same as the portable core's (10 commits / 10 review days / 15 full-scan days). Safety characteristics:

```text
- Silent no-op if there is no ledger (harness not yet initialized in this project).
- Only does the expensive check (git) on every 10th interaction; on the others, it only
  increments the counter.
- ALWAYS ends with exit 0 (never blocks the user's prompt).
- Swallows any error (missing git, etc.) without noise.
- Suppression: after emitting a reminder, it goes silent for 7 days (writes `snoozeUntil` to
  .cadence-state.json) — it does not repeat every window while the threshold stays crossed.
- The state is backward-compatible: an old `.cadence-state.json` (just `{count}`) remains valid.
```

> **Sampling ≠ nudge frequency.** `EVERY=10` decides how often the hook LOOKS; whether the nudge APPEARS is decided by the thresholds (10 commits / 10 days) + the 7-day suppression. Do not raise `EVERY` to high values (e.g. 100): that blinds the hook in short sessions without reducing the real warning frequency (already governed by the thresholds and the snooze).

Claude Code entry in `settings.json` (installed at bootstrap, with confirmation — opt-in):

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          { "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-cadence.mjs\"" }
        ]
      }
    ]
  }
}
```

**Who installs it (opt-in):** at bootstrap, `pelizzai-skill-lab` proposes installation. If accepted,
use `node scripts/install-hooks.mjs --platform <claude|codex> --only cadence`, preserving existing
hooks and permissions. Codex registration lives in `.codex/hooks.json` and still requires host
trust and observed dispatch; never copy Claude's environment-variable command into it. Also add
`pelizzai/data/.cadence-state.json` to `.gitignore` — it changes on interactions and is not versioned.

**No-Node variant:** in a fleet without Node, use the PowerShell hook `.claude/hooks/pelizzai-cadence.ps1` (requires pwsh 7+), with the command `pwsh -NoProfile -File "${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-cadence.ps1"`.

**Assumption:** the hook locates the ledger from the `cwd` and assumes `pelizzai/` at the project root (harness convention; in a monorepo/workspace, `pelizzai/` is root-level).

> Why opt-in rather than on by default: a noisy `UserPromptSubmit` hook already "broke the flow" in a previous harness. The **portable core** (in the skill) is the source of truth; the hook is only reinforcement when the host supports and dispatches it.

## Seeding and ledger updates

```text
- Seed `last-review` and `last-full-scan` with the BOOTSTRAP DATE (today) — NOT with the 1st
  commit's. The bootstrap just created the domain skills from the repo-scan of the current HEAD:
  they are the "first review", so the last review is now. Seeding with a mature repo's 1st commit
  makes `daysReview`/`commits` born already past the threshold → a spurious nudge on the first
  task, about freshly created skills. `count=0` on bootstrap day is correct (it climbs as new
  commits arrive). (In a new repo with no commits, today's date was already the value used — now
  it applies to both cases.)
- On every domain-skill creation/refresh, update the skill's row in the ledger
  (date, last commit/ref, axis) and the `## Log`.
- After a maintenance review, update `last-review` to the review date.
```

Ledger and catalog format: see `templates/review-domain-skills.md` and `templates/domain-skills.md`.
The ledger carries `## Retired` and
`## Pending divergences` sections.
