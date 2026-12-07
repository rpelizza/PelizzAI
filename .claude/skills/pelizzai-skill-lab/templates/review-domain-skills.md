# PelizzAI — Domain-skill maintenance ledger

> Keeps the rhythm of domain-skill review from depending on human memory.
> Read by `pelizzai-skill-lab` (cadence) and by `pelizzai-onboard` (bootstrap).
> - Seeded by: `pelizzai-skill-lab` at bootstrap (orchestrated by `pelizzai-onboard`), with the **bootstrap date** (the bootstrap is the 1st review; seeding with the 1st commit would fire a spurious nudge on the first task).
> - Updated by: `pelizzai-skill-lab` on every domain-skill creation/refresh and after every review.
> Keep the YYYY-MM-DD date on the SAME line as each label — the cadence check (skill and
> hooks) does label-anchored parsing on `last-review:`/`last-full-scan:` and reads the first
> date after each one; never leave a label with a digit-less placeholder above another valid date.

- **last-review:** <YYYY-MM-DD>
- **last-full-scan:** <YYYY-MM-DD>

## Domain skills

| Skill | Created | Last updated | Last commit/ref reviewed | Axis of last change | Origin |
| ----- | ------- | ------------ | ------------------------ | ------------------- | ------ |
| <name> | <YYYY-MM-DD> | <YYYY-MM-DD> | <short sha> | bootstrap / version-driven / rework-driven | repo-scan / interview |

## Retired

Retirement is proposed and needs the user's approval. Git keeps the content: recover it from the last SHA.
When a skill's row is added here, remove its active row from the Domain skills table above, so the
retirement is recorded once.

| Skill | Retired | Reason | Last SHA where it existed | Approved |
| ----- | ------- | ------ | ------------------------- | -------- |
| <name> | <YYYY-MM-DD> | <why> | <short sha> | <who / when> |

## Pending divergences

A task changed code that contradicts a rule of a domain skill and the user declined to update the
skill in that task. Each row stays until the skill or the code is reconciled.

| Skill | Rule (with marker) | Task / commit | Date | Decision |
| ----- | ------------------ | ------------- | ---- | -------- |
| <name> | <rule + marker> | <task ref / short sha> | <YYYY-MM-DD> | declined |

## Log

For each measured skill, record code/use/source as `clear`, `drifted` or `unknown`, evidence
paths, source hash and the reviewed SHA. Quiet territories are skipped without advancing the
cursor. Missing traces cannot establish non-use. Adoption records the approval or bounded
standing authorization and a rollback; detection itself never authorizes a change.

- <YYYY-MM-DD> — ledger initialized by `pelizzai-skill-lab` at bootstrap (orchestration: `pelizzai-onboard`; baseline = bootstrap date, since the skills are born from the repo-scan of the current HEAD)
