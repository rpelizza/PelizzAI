# Execution profile — <project>

> Detected by `pelizzai-onboard` at bootstrap, reading the project's REAL scripts
> (package.json `scripts`, Makefile/Justfile, pyproject, …) — never guessed. The exception is
> the *Ratified execution defaults* section, which is NOT detected: each field is written only
> from the user's answer to the save offer (at onboarding, or after a post-plan setup gate) and
> stays `<unset>` otherwise.
> Lives at `pelizzai/profile.md`. Consumed by: `pelizzai-tdd` (test command),
> `pelizzai-execute` (post-plan gate + final validation), `pelizzai-finish`
> (verification and destination), `pelizzai-router` (execution-defaults recommendation),
> `pelizzai-diagnose` (feedback loop), and `pelizzai-skill-lab` (Stack baseline
> → version/adoption-driven axes). Update it when scripts/manifests change; in a
> workspace, repeat the sections per project.

## Harness and skill roots

- Source mode: `<true | false>`
- Canonical skill root: `<.claude/skills | .agents/skills | other native root>`
- Installed mirrors: `<none | list of roots that must stay byte-for-byte>`

_Detect from the files actually installed. Domain skills are written to the canonical root and,
when there are mirrors, synced and verified; never assume `.claude/skills` in every IDE._

## Ratified execution defaults

> PROJECT policy explicitly ratified by the user — NOT inheritance from the previous task.
> With them filled, the post-plan gate shows them in ONE compact confirmation line that the user
> confirms or adjusts; they never auto-confirm a new task unless the user explicitly delegates applying the policy
> (setup-gate "Saved defaults"). A save sets `Ratified on` to today and resets `Overrides since
> then` to 0. Declining to save after the task answers **differed from already-saved defaults**
> increments `Overrides since then` by 1 (defaults and `Ratified on` stay); declining with no such
> difference leaves the profile untouched. When the counter is ≥ 3, the setup gate recommends
> revisiting the policy (never auto-applies).
> A field the user did not save is born `<unset>`: write the value **literally between `<>`**. Any value
> between `<>` (the menu below, `<unset>`) reads as NOT ratified; the SessionStart hook recap
> fires on ANY raw value outside `<...>` and `unset` — including `branch`, `inline`, or
> `squash-final`. The hook reads only `isolation-default`, `execution-mode-default`, and
> `commit-strategy-default`; `role-models-default` and `collaboration-mode` stay out of the recap
> — the setup gate reads `role-models-default` for its compact line, and `collaboration-mode` governs the
> shared task record ([team-record.md](../../pelizzai-continuity/references/team-record.md)).
> `collaboration-mode` is born `solo` (absent or `<solo|team>` also reads as `solo`) and switches
> to `team` only with explicit user confirmation.

- isolation-default: <branch|worktree|unset>
- execution-mode-default: <inline|subagents|team|unset>
- commit-strategy-default: <granular|squash-final|unset>
- role-models-default:   # per-role RECOMMENDATION — every task's user answer (per role or the confirmed compact line) ratifies it
  - implementer: <model/effort|unset>
  - task-reviewer: <model/effort|unset>
  - final-reviewer: <model/effort|unset>
  - researcher: <model/effort|unset>
  - diagnoser: <model/effort|unset>
- collaboration-mode: <solo|team>   # born solo (absent/unset = solo); switch to team only with explicit user confirmation
- Ratified on: <YYYY-MM-DD> | Overrides since then: <n>
<!-- destination is not persistable: push/PR/publish require per-task confirmation -->

## Commands

| Action | Exact command        | Directory           |
| ------ | -------------------- | ------------------- |
| test   | `<e.g.: pnpm test>`  | `<root \| apps/x>`  |
| build  | `<…>`                | `<…>`               |
| lint   | `<…>`                | `<…>`               |
| format | `<…>`                | `<…>`               |
| dev    | `<…>`                | `<…>`               |

_List only what the project actually has; an action without a real script = row removed (do not invent)._

## Package manager

- Manager: `<npm | pnpm | yarn | bun | pip | poetry | uv | cargo | …>` — determined by the LOCKFILE (`<package-lock.json | pnpm-lock.yaml | …>`).
- Install: `<exact command, e.g.: pnpm install>`. Never use another manager — installing with npm in a pnpm project corrupts the lock.

## Stack baseline

_Snapshot date: YYYY-MM-DD (bootstrap or last refresh)._

| Technology        | Version (manifest) |
| ----------------- | ------------------ |
| `<e.g.: Node>`    | `<20.x>`           |
| `<framework>`     | `<x.y.z>`          |
| `<key-lib>`       | `<x.y.z>`          |

_Anchor of the version-driven and adoption-driven axes of `pelizzai-skill-lab`:
version-driven = the version of an item in this baseline changed in the manifests (version drift);
adoption-driven = there is a new top-level entry in the manifests, absent from this baseline AND
from the `pelizzai/domain-skills.md` catalog → proposal to CREATE a skill for the new stack._

## Ratified stack versions

_Versions the user ratified because no lockfile pins them (`pelizzai-skill-lab`'s version rule).
Not part of the Stack baseline: listing a stack here does not mark it adopted._

| Technology     | Version | Ratified on | Supersedes |
| -------------- | ------- | ----------- | ---------- |
| `<e.g.: Postgres>` | `<16>` | `YYYY-MM-DD` | `<none / earlier source>` |

## Available MCPs (optional)

- `<e.g.: context7 — current documentation for libs/frameworks>`
