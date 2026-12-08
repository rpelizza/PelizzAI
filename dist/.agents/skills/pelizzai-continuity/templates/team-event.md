# Team event — <type> (<slug>)

> Append-only event file for consumer projects with `collaboration-mode: team` in
> `pelizzai/profile.md`. Create `pelizzai/data/tasks/<slug>/<YYYYMMDD-HHMM>-<type>-<uuid>.md`
> using the UTC minute and a fresh UUID for this event.
> Never edit an event file after it is committed — append a new event instead.
> Full contract: [references/team-record.md](../references/team-record.md).
> Never create this file in `solo` mode or in source mode.

- type: <claim | phase | blocked | handoff>
- timestamp: <YYYY-MM-DDTHH:MMZ>
- author: <developer handle or name>
- slug: <kebab-slug>
- branch: <type>/<kebab-slug>
- phase: <brainstorm | plan | exec | review | blocked>
- head-sha: <full SHA at the time of this event | pre-first-commit>

## Summary

<One to three lines stating what happened: initial claim, phase entered, blocker hit, or handoff reason.>

<!-- Keep only the section matching `type` below; remove the unused blocks. -->

## Claim / Phase / Blocked details

- owner: <current owner>
- chosen-handoff: <event file @ introduction-commit-sha | omit>  <!-- only on a claim recording the user's pick among divergent handoffs -->
- milestone-or-blocker: <task T<n> reached | concrete blocker and unblock condition>
- pending: <none | item (mark unresolved human choices with `decide: human`)>

## Handoff details (mandatory when `type: handoff`)

- from: <developer handing off>
- to: <receiving developer | unassigned>
- branch: <type>/<kebab-slug>
- base-sha: <full SHA of initial base>
- head-sha: <full SHA handed off>
- phase: <current phase>
- ratified-decisions:
  - <topic>: <path#section or ADR — one-line summary, never pasted>
- pending:
  - <open item — append `decide: human` to any unresolved product/scope/UX/architecture/data/security decision>
- off-git-state:
  - <env var names, local services, test fixtures, or DB state needed — zero secrets, tokens, passwords, or private URLs; state where to obtain them>
- first-resume-command: `<exact command or step to resume, e.g. git switch <branch> && invoke pelizzai-resume>`
