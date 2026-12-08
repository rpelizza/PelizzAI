# Team task record — <slug>

> Versioned task metadata for consumer projects with `collaboration-mode: team` in
> `pelizzai/profile.md`. Lives at `pelizzai/data/tasks/<slug>/task.md` on the task branch;
> created alongside the first write and committed with the initial `claim` event in the branch's
> first commit. In plan tracks `kickoff` and `commit-strategy` are `pending` until the post-plan
> gate fills them in (the edit travels in Task 1's commit). Removed at closeout (`pelizzai-finish` §2b) after owner and handoff summary are
> consolidated into `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` (or its `-N` variant).
> Full contract: [references/team-record.md](../references/team-record.md).
> Never create this file in `solo` mode or in source mode.

- slug: <kebab-slug>
- goal: <one line: what the task delivers>
- track: <feature | bug | tweak | refactor | infra | review>
- lane: <bounded | standard | exploratory | n/a>
- branch: <type>/<kebab-slug>
- base-ref: <exact ref, e.g. origin/main>
- base-sha: <full SHA resolved before the first write>
- owner: <developer handle or name>
- kickoff: <ratified YYYY-MM-DD | pending>
- spec: <path to spec | explicitly waived YYYY-MM-DD | not-applicable>
- plan: <path to plan | not-applicable>
- commit-strategy: <granular | squash-final | pending>

## Ratified decisions (pointers only)

<!-- Point to the artifact and section — never paste specs, plans, or ADRs here. -->

- <topic>: <path#section or ADR path> — <one-line summary>

## Accepted risks (pointers only)

- <none | path#section — one-line summary of accepted risk and date>
