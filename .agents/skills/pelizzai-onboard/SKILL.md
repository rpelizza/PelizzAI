---
name: pelizzai-onboard
description: "Initialize PelizzAI in a project or workspace. Use on first contact with the harness — 'set up PelizzAI here', 'map this repo', 'first time using the harness', 'bootstrap', 'remap', 'onboard'. Writes nothing until the user ratifies."
---

# PelizzAI Onboard

<FIRST-TIME-USING-PELIZZAI>
Propose, never write without a yes. The first time the user interacts with the PelizzAI harness in
a consumer project, or whenever they type **"bootstrap"**, this skill maps the project (at minimum in
`scan-only`, which writes nothing) before project work begins, because without that mapping the
harness works blind.

The harness is initialized in this project when the file `pelizzai/domain-skills.md` exists. If it
does not exist, treat this as the first time: map the project and propose the bootstrap, without
waiting for the user to discover it exists. Writing depends on the user's answer (see *Choosing the
mode*). A purely conceptual question does not trigger the mapping, a read-only request stays in
`scan-only`, and the source repo has no consumer bootstrap at all (see below).
</FIRST-TIME-USING-PELIZZAI>

## Goal

Map the working context so the harness acts with precision — what the project is (single or
workspace, new or existing), what it is built with, what infrastructure already exists — and, when
authorized, turn each finding into a useful artifact: the domain skills and documentation that make
the agent assertive. A versionable, portable bootstrap, never a report for its own sake.

**Announce**, in the conversation's language: that you are using the PelizzAI Onboard skill in `<scan-only|bootstrap-write>` mode to map the project proportionally.

## Choosing the mode

| Mode | Trigger | May write? |
| --- | --- | --- |
| `scan-only` | analyze, explain, review, diagnose; a mutating task still without bootstrap authorization | No. No state, branch, profile, catalog, ledger, hook, or skill. |
| `bootstrap-write` | the user said `bootstrap`/`reinitialize`, or approved the proposal after a scan | Yes, inside the task branch created before the first write. |

A read-only request never becomes a mutating bootstrap just because `pelizzai/domain-skills.md` does not exist.

The router hands the situation over; this is the row it lands on:

| Situation | Route |
| --- | --- |
| Catalog missing, first interaction with the project | `scan-only` at minimum; propose the bootstrap before the kickoff gate. Declining does not block the request. |
| Catalog missing, `effect: read-only` | Map in `scan-only`, propose, and wait. Yes → `bootstrap-write`; no or later → stay in `scan-only`, no file is created, one line records the limitation. |
| The user said `bootstrap` or `reinitialize` | `bootstrap-write`. |
| Mutating task, catalog missing | `scan-only`, present the proposed minimum set of artifacts, get consent for `bootstrap-write`; once accepted the effect is `write-local` and the first-write gate applies. |
| Catalog exists, ledger missing | In an authorized mutating task, repair only the ledger; read-only just reports. |
| Catalog exists | Re-running the bootstrap (remap) requires an explicit request or observed drift — proactivity applies to an uninitialized harness, not to rewriting what was ratified. |

Proposing is not executing: the bootstrap only writes after an explicit "yes", in the conversation's
language, and a purely conceptual question never triggers the proposal. In the source repo there is no
trigger: there is no consumer catalog to create.

## Source mode

If the sentinel `scripts/pelizzai-source-repo.txt` exists, treat the project as the PelizzAI source repo. Do not create a consumer `pelizzai/`; do only the scan the task needs. The presence of a manifest/sync-harness does NOT indicate a source repo — consumers installed via `-ExportConsumer` have them too.

## Proportional depth

```text
small project/simple stack
→ focused inline inspection.

monorepo or multiple independent fronts
→ read-only subagents/team when they cut latency or raise coverage.

new/empty project
→ do not implement or invent patterns; route first through the greenfield cycle of discovery,
  spec, and approval.
```

Team is not the default. Use it only when the fronts are independent and the synthesis is worth the cost.

## Scan-only

Answer the relevant questions without turning the scan into a universal inventory:

```text
Structure: single repo, monorepo, or multi-repo workspace?
Stack: manifests, lockfiles, frameworks, runtime, database, and key versions?
Execution: real test/build/lint/dev commands and their directories?
Conventions: instructions, linters, tests, commits, design system, and repeated patterns?
Git: current branch, real default, remotes/provider, CI, and working tree?
Skills: installed roots, existing domain skills, and catalog?
Tooling: MCPs/connectors that actually change this task?
```

Separate observed facts from inferences. Do not write a generic report when the request only needs a localized answer.

After identifying the real stack and versions, consult Context7 for the external components that
could change the route, the skill candidates, or the recommendations. Do not consult a generic
version when the lockfile/manifest provides the installed one; do not consult irrelevant
technology just to pad the inventory.

When finishing scan-only:

- deliver the requested analysis;
- at the design→plan and plan→execution edges, proactively PULL the domain-skills proposal (do not wait for the user to type `bootstrap`) — see **Proactive domain skills gate**; ask for consent once;
- do not create placeholders to "prepare later".

## Proactive domain skills gate (design→plan and plan→execution edges)

The stack classification and the candidate list are computed, but they become a **recommendation to
ratify**, never a silent write. Pull the proposal at the high-value edges, without waiting for the
user to type `bootstrap`:

- **design→plan (new project):** after spec approval, read the decisions ratified in Discovery §9;
  propose domain skills grounded in `context7`/official docs before the plan.
  The plan does not start until the user chooses to create, trim, defer, or record zero skills.
- **plan→execution (existing project):** before fixing the build lane, if a mutating task's stack is not covered by the catalog (absent, OR present but not covering that stack), propose all the domain skills that would close that gap and prevent agent error.

**Who invokes this gate (it is not just the audit's own self-service):** `pelizzai-discovery`
triggers it at the design→plan edge, as a numbered step of closing the design edge;
`pelizzai-plan` triggers it as a safety net before Task 1, when the plan's stack has no
coverage in the catalog (or the catalog is absent). At those two points, the `pelizzai-router`
kickoff already announces in the Artifacts that the stack's skills come as a design-edge proposal.

If `pelizzai-skill-lab`'s version rule does not settle a stack's version (no accepted source
states it, a manifest range alone does not count, or accepted sources disagree), first ask the user, in the conversation's language, to
ratify it so the proposal can cite it. Then a one-question gate, with a recommendation:

```text
I detected the ratified stack <X, Y, Z>. I propose <N> domain skills: [name — decision/error it corrects],
grounded in context7/official docs for the version that `pelizzai-skill-lab`'s version rule gives.
Recommendation: <create all | subset> — <one-line reason>.
Question: create the recommended ones, adjust the set, or proceed with none for now?
```

After the answer about skills, ask separately the opt-in question about arming maintenance (Stack
baseline + ledger + hook), also with a recommendation — never two decisions in one checkbox.

Zero domain skills is valid only when ratified against the proposal. "First interaction" does not
trigger writing by itself; greenfield triggers discovery and, after the spec is approved, this
proposal. Nothing is written without an explicit answer. Context7 provides the skill's technical
grounding; it does not decide whether the project wants the skill.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

**Source mode** (PelizzAI source repo): this gate does NOT run; domain rules, if any, live in the native execution record.

## Bootstrap logical flow

```mermaid
flowchart TD
    Start([First contact OR bootstrap]) --> SRC{Source repo,\nby sentinel?}
    SRC -- Yes --> Done([scan-only report: no consumer\nruntime, no gate, no bootstrap-write])
    SRC -- No --> Mode{Does the request mutate files?}
    Mode -- No --> Scan[scan-only: context inventory\nteam/subagents only when worth it]
    Scan --> Gate[Proactive domain skills gate:\nrecommends; the user ratifies]
    Mode -- Yes, authorized --> Iso[pelizzai-isolate:\nisolate before the first write]
    Gate -- ratified --> Iso
    Iso --> Inv[Inventory: structure, stacks,\nMCPs, git/host, skills, conventions]
    Inv --> New{New or existing project?}
    New -- New --> Bra[pelizzai-interview + pelizzai-discovery:\ndiscovery, spec, stress, approval]
    Bra --> Wri
    New -- Existing / Workspace --> Rep[Full repo-scan:\npatterns, stacks, frameworks, conventions]
    Rep --> Wri[pelizzai-skill-lab:\ncreates the maximum of useful domain skills\nwith context7 + Anthropic rules]
    Wri --> Doc[Harness artifacts: domain-skills.md\ncatalog + ledger + profile.md]
    Doc --> Rec[Recommendations: git init, remote,\nstack MCPs, context7, opt-in hooks]
    Rec --> End([Harness ready to act])
```

## Bootstrap-write

### 1. Isolate before writing

If Git exists, invoke `pelizzai-isolate` and create a task branch such as
`chore/bootstrap-harness` before any file. If there is no Git, offer `git init`; if the user
declines, bootstrap-write does NOT proceed — without a repository there is no branch, no
isolation, and no rollback, and a generic authorization does not replace that precondition (the
first-write gate rules). Offer scan-only instead: the mapping and the proposal survive; only the
writes wait for a repository.

The bootstrap is its own transaction. Its artifacts must be committed/integrated or stay on the same task branch before a feature worktree depends on them.

### 2. Detect skill roots

Record in `pelizzai/profile.md` the roots actually installed:

```text
source-mode: false
skill-roots:
  - .claude/skills   # if it exists/is used
  - .agents/skills   # if it exists/is used
canonical-skill-root: <active root>
```

`pelizzai-skill-lab` writes domain skills to the active root; if both are installed, it keeps byte-for-byte copies and verifies parity.

### 3. Propose the maximum of useful domain skills

In an existing project or workspace, first do the **full repo-scan** — patterns, stacks,
frameworks, languages, conventions, and extension points. From the observed patterns comes the
proposal: the **maximum of useful domain skills** for the agent to work correctly in this project.
Broad coverage is the target; the filter is "useful", not "few". `pelizzai-skill-lab` writes
each candidate grounded in the `context7` MCP (real documentation of the libs/frameworks at the
version `pelizzai-skill-lab`'s version rule gives) and in Anthropic's skill-creation rules. The scan reads beyond the
code — tests, business rules, contracts, authorization, design system, incident history and
decisions — and each fact enters its skill with an origin marker; the inputs and the body standard
are in `pelizzai-skill-lab` → `references/domain-skill-body.md`.

Signals that raise confidence in a candidate — quality criteria to order the proposal and guide
the writing, **never a conjunctive door** that vetoes candidates:

```text
- a recurring, project-specific pattern/invariant exists;
- loading it would change a decision or prevent a real agent error;
- there is evidence in the repo, approved design, or official documentation to ground it;
- it is not yet covered by existing instructions/skills — partial coverage becomes a
  complementary cut, not a reason to discard.
```

A candidate with few signals goes lower in the order, with a one-line reason — it is not silently
discarded. What prevents noise is each skill's value, not a quantity cap: a skill per folder, file,
or generic tool is not coverage. The proposal grows with real project patterns, not the tree.

Zero domain skills is a possible outcome WHEN the user ratifies it against the proposal — the decision not to create is the user's, not the classifier's.

Present the candidates (name + error they prevent) and wait for confirmation before writing them. The proposal is presented in full, including when the recommended set is small or empty, because the user decides what exists and can only trim, defer, or decline what they can see. For an external stack/lib, the skill must be grounded in `context7` or current official documentation for the version `pelizzai-skill-lab`'s version rule gives; for internal rules observed in the repo, `context7` is preferred, not a blocker.

### 4. Create the artifacts

The persistent bootstrap leaves:

- `pelizzai/domain-skills.md` — the catalog, including `_none for now_` when applicable;
- `pelizzai/data/review-domain-skills.md` — the ledger, only when the user arms maintenance,
  seeded (`last-review`/`last-full-scan`) with the current date/HEAD, or as the arm-only rule
  below says when skills already exist;
- `pelizzai/profile.md` — real commands, package manager, **Stack baseline** (the drift anchor for the version/adoption axes), **Ratified stack versions** (any version the user ratified because no lockfile pins it), and skill roots; also record the **Ratified execution defaults** section with the execution defaults at `<unset>` and `collaboration-mode` at `solo` (`<solo|team>` / absent also reads as `solo`; only the user switches it to `team` with explicit confirmation) — the bootstrap never guesses policy: each default is written only if the user accepts it in the offer below, and stays `<unset>` otherwise;
- `pelizzai/.gitignore` and `pelizzai/.gitattributes` — scoped protection of the ephemerals; union merge for the append-shaped files;
- `pelizzai/data/learnings.md` and `pelizzai/data/verification-standard.md` — seeded from the `pelizzai-evolve` templates.

**Offer to save execution defaults (bootstrap and remap).** Before writing the profile, offer to
save the project's execution defaults so later setup gates become one confirmation line
(`pelizzai-execute` → [setup-gate.md](../pelizzai-execute/references/setup-gate.md) → "Saved
defaults", which owns the contract). Ask **one question at a time**, each with a recommendation and
a one-line why: isolation, execution mode (offer only modes proven feasible by
[capabilities.md](../pelizzai-execute/references/capabilities.md)), commit strategy, then model and
effort for each role in `role-models-default` (task-cycle §8 lists them and their recommendations). The user
may decline any item; a declined item is written `<unset>` and the gate asks it per task. Silence
is not a yes. `destination` is never offered, and neither is `collaboration-mode`, which only the
user switches. At remap, show the saved values, offer only the `<unset>` ones, and change a saved
value only on the user's explicit request, updating `Ratified on`/`Overrides since then` per the
setup-gate rule (save resets the counter; a decline after differing from already-saved defaults
increments it; ≥ 3 triggers a revisit recommendation only). Write `Ratified on` when at least one
default is saved.

Mandatory content of `pelizzai/.gitignore`:

```gitignore
data/.cadence-state.json
data/handoffs/
data/mockups/
data/reports/
data/state.md
data/memory-index.json
```

Mandatory `pelizzai/.gitattributes`:

```gitattributes
data/learnings.md merge=union
data/history/learnings-*.md merge=union
```

`data/review-domain-skills.md`, `data/learnings.md`, `data/verification-standard.md`, and
`data/history/` are **versioned** — a durable record; never in the ignore (a broad `data/*` with
exceptions would silence `history/`). In consumer projects with `collaboration-mode: team`,
`data/tasks/` is likewise **versioned** on the task branch and never placed in `pelizzai/.gitignore`
(see [team-record.md](../pelizzai-continuity/references/team-record.md)); in `solo` mode it is
never created.

`data/state.md` is the one deliberate exception: **the cursor is local per dev** — versioned, every
dev's closure commit would fight over the same singleton (this remains true even in `team` mode).
The durable per-task record is `data/history/<YYYY-MM-DD>-<slug>.md`, conflict-free by unique name.

`merge=union` keeps concurrent appends to `learnings.md` from conflicting; the residual duplicated
line between parallel appends is visible and benign for append-shaped content — on anything NOT
append-shaped it interleaves edits silently, so declare, never assume. Verify the ignore with
`git check-ignore` using temporary proof files; remove the proofs afterward.

**A cursor that is already tracked.** An ignore entry does not untrack a file Git already versions.
At bootstrap and at remap, check whether the cursor is tracked by Git — it appears in the index
(ask Git whether the cursor path is among the tracked files; never infer it from the file's
content). If it is, `pelizzai-finish` would block every closeout on its clean-tree gate. Propose
the exit and apply it only with the user's confirmation: stop the tracking while keeping the local
file, make sure the cursor is in the ignore above, and commit that change on its own — never mixed
with other work. In a project with more than one developer, warn that once this change is
integrated, each other clone must copy its cursor aside before pulling it and restore it
afterwards — otherwise the pull deletes (or aborts over) that clone's cursor.

Create on demand, not at bootstrap: `context.md`, `adr/`, `out-of-scope/`, `specs/`, `plans/`, `data/tasks/` (only in `collaboration-mode: team`), and the ephemeral directories.

**Arming maintenance is a first-class outcome, even with zero skills.** The minimal initialization (arm-only) writes the profile (Stack baseline + skill roots + real commands), seeds the ledger with today's date (arming after skills already exist seeds it with the oldest last-commit
date among those skill files instead, so the stalest skill sets the cadence), and offers the cadence hook — without requiring any skill to be created (`_none for now_` is a valid catalog). Treat "arm maintenance" as a ratifiable item distinct from "create skills": without the anchor (Stack baseline + ledger), the version/adoption/rework axes and the cadence have nowhere to fire later — the machinery dies at the origin.

### 5. New project

With no code/patterns, use the greenfield cycle: `pelizzai-interview` one question at a time →
full `pelizzai-discovery` → stress and N2 spec review or its recorded exception (Discovery §7) → approved spec → ratified stack,
architecture and infrastructure ADRs (Discovery §9). Then apply the **Proactive domain skills
gate** before the plan, create only the ratified ones, and record them in the catalog (and the
ledger when maintenance is armed). With
no code yet, their rules are born with a `decision:` marker and gain a `source:` once code
implements them (`pelizzai-skill-lab` → `references/domain-skill-body.md`). If
the original request includes building the product, continue to `pelizzai-plan`; if it
asked only for bootstrap/design, stop at the approved scope.

### 6. Hooks and integrations

Hooks are opt-in and separate. Identify the actual host (`claude` or `codex`) first. On a
consumer's first mutating interaction, run `node scripts/install-hooks.mjs --platform <host>
--check` in read-only mode. A bare `--check` exits successfully even when no hook is registered, so
once it exits cleanly decide what to offer from the `not registered (opt-in, not a failure): ...`
list it prints, not from the exit status. A non-zero exit is a different signal: a hook registered
with incomplete coverage, or one registered more times than the standard prescribes, makes `--check` fail and print no
list, so the output alone cannot tell an empty list from a failed inventory (the exit status does). Report and handle that error first, and
interpret the list only after a clean run. For the hooks on that list, offer the **opt-in hooks** — **one by one, with
confirmation; never impose** — explaining
the effect of each. Do not reopen the offer once the user has answered each listed hook (or the opt-in list is empty).

Read [references/hooks.md](references/hooks.md) when offering or installing hooks: the four hooks and their effects,
the installer flags (`--only`, `--check`, `--remove`), the Codex/Claude specifics, and the
registration shape.

Context7 is the preferred technical integration: verify its
availability at bootstrap and use it whenever an external stack/API/version matters. If absent,
recommend configuring it for the platform; current official documentation is the fallback, not
memory.

Close the bootstrap with the environment recommendations — recommend, do not impose; any action
that changes the environment waits for confirmation:

```text
- No Git → suggest `git init` (the harness works better with history).
- No remote → suggest integrating with GitHub or GitLab.
- context7 absent → suggest it FIRST (grounds skills/answers in real documentation); playwright/browser
  MCP absent with UI in the project → suggest it (turns interface floors into machine oracles).
- Other MCPs → research the most relevant ones for the identified stack and suggest them.
```

### 7. Validate and close

Before declaring the bootstrap done:

```text
[ ] the catalog exists and matches the real skills;
[ ] ledger/profile have no placeholders (`<unset>` fields in *Ratified execution defaults* are valid state — the user declined or deferred that default —, not a placeholder to fill; the save offer was made, and every saved value came from the user's answer);
[ ] commands came from real manifests/scripts;
[ ] skill roots and parity were verified;
[ ] ephemerals pass git check-ignore;
[ ] installed harness scripts/vendor are accounted for in the consumer's lint/format scope;
    inspect the export preflight/receipt, preserve checks for product scripts, and run the real
    consumer lint/format commands without auto-fix — mirror parity alone is insufficient;
[ ] the diff contains only approved artifacts;
```

Review the whole diff with the task review's single dispatch — both verdicts, quality-lens
depth raised when hooks/settings/security are touched — commit the approved artifacts with exact
paths, and only then run `pelizzai-verify` against that HEAD. After recording `validated-head`,
close the transaction via `pelizzai-finish`. Do not leave the bootstrap uncommitted or expect
`pelizzai-finish` to consolidate it.

## Partial state

- catalog exists, ledger missing → propose/repair only the ledger in write mode;
- a skill exists outside the catalog → catalog it after confirming origin/content;
- outdated profile → update only the affected fields;
- dead `pelizzai-*` names in `pelizzai/**/*.md` (skills renamed since bootstrap) → run the dead-name sweep ([remap-sweep.md](references/remap-sweep.md)): catalog on disk is the ground truth, `pelizzai/data/history/` stays untouched, substitutions are proposed and ratified, never silent;
- read-only → just report the inconsistency.

## Canonical layout

```text
pelizzai/
├── .gitignore
├── .gitattributes
├── domain-skills.md
├── profile.md
├── config.yml                      optional settings of the `pelizzai` CLI (model: templates/config.yml)
├── atlas.md · territories/       evidence-backed memory, on demand
├── context.md | context/ · adr/ | out-of-scope/ · specs/ | plans/   on demand
└── data/
    ├── state.md                    ignored (local per-dev cursor)
    ├── review-domain-skills.md     versioned
    ├── learnings.md                versioned (merge=union)
    ├── verification-standard.md    versioned
    ├── history/                    versioned (each task's intact block, migrated at the seal)
    └── memory-index.json · .cadence-state.json · handoffs/ · mockups/ · reports/   ignored
```

In a workspace with multiple repositories, do not pretend one scalar state covers them all: bootstrap per repo or explicitly declare which root owns the artifacts.

## Anti-patterns

```text
- Changing files in scan-only.
- Starting new-project scaffolding before discovery, spec, and an approved plan.
- Using Context7 as a substitute for product decisions or for the domain skills gate.
- Re-running the bootstrap in every new session.
- Skipping the bootstrap on first contact and starting to work blind.
- Cutting the domain-skills proposal by a quantity cap instead of by usefulness.
- Using a team on a repo that a focused inspection solves.
- Creating a profile with guessed commands.
- Writing a skill only to .claude when the active platform uses .agents (or vice versa).
- Declaring a directory gitignored without proving it in the consumer project.
- Leaving the bootstrap loose on main or invisible to the next worktree.
```

## Integration

Uses `pelizzai-isolate` and `pelizzai-finish` only in `bootstrap-write`; `pelizzai-skill-lab` writes the ratified domain skills — the target is the maximum of useful skills, grounded in `context7`; `pelizzai-team`/`pelizzai-subagents` parallelize the repo-scan when the fronts are independent; `pelizzai-discovery` enters only on the new/uncertain-project branch.
