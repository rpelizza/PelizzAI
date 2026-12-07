# Learnings — PelizzAI

> What execution already learned in this project. The file has TWO parts with opposite natures
> and **separate budgets** — they are not one pool.
>
> **Active rules** — read at task start by EVERY track: `pelizzai-plan` before
> approaches · `pelizzai-execute` before Task 1 and pasted into every task briefing (the member
> must receive them regardless of context inheritance) · `pelizzai-quick-fix` before the change ·
> `pelizzai-diagnose` on entering the investigation and again when choosing the proof.
> **Budget: 40 lines hard.**
>
> **Incident log** — evidence, consulted ON DEMAND (promotion, recurrence check, doubt about a
> rule's origin); never loaded at task start. Those three read this file **and** every existing
> `pelizzai/data/history/learnings-<YYYY>.md`: archiving protects the budget, never the count
> that earns a promotion. **Budget: 160 lines hard**; at the ceiling with nothing retirable, the
> OLDEST entries move to `pelizzai/data/history/learnings-<YYYY>.md`, leaving in this file, in
> their place, the pointer
> `<!-- archived to pelizzai/data/history/learnings-<YYYY>.md — consult on a recurrence check -->`.
>
> Incidents are written when a defect's root cause is CONFIRMED — by `pelizzai-diagnose` inside
> the fix's own commit when the task is a bug, or offered as candidates by `pelizzai-finish` at
> closeout for defects confirmed during any delivery, review rounds included; `pelizzai-finish`
> also counts recurrences at closeout; `pelizzai-evolve` promotes and retires, ratified by the
> user. Every entry carries its **provenance**; a promotion needs recurrence + a remedy on the
> ladder + the proof that it catches the old case (`instruction-only` when no proof is possible);
> an entry that relaxes a gate, a criterion, or the verification standard is refused.

## Active rules

<!-- Short imperatives applied on every task in their scope — the reason this file is read at
     task start, and the only part loaded there. A rule arrives here by PROMOTION only: the same
     root cause recurred 2–3 times — and only an `instruction-only` remedy (no proof possible)
     leaves a line here. A promoted learning with a proven check, hook, or skill writes NO line:
     the remedy replaces it, and the entry stays `promoted` in the log below with the remedy
     pointer. Each rule keeps a scope (a rule without one fires everywhere) and a pointer to the
     incidents that earned it.
     BUDGET: 40 lines hard, independent of the log below (doctrine: `pelizzai-evolve`).
     scope: PATHS OR GLOBS, never prose. `back/**/repository*.py`, not "anything touching the
     database" — the reader has to decide in one second whether the rule binds. Every rule here
     is read, always: the scope tells the reader if it applies, it does not filter what loads. -->

- <imperative rule> — scope: `<path or glob, e.g. back/**/repository*.py>` — from: <incident dates/slugs> — remedy: instruction-only

## Incident log

New entries carry `cause: <category>/<stable-slug>` and `incident: <delivery>/<id>`.
Reuse causes across wording changes and count distinct incidents across archives. Record
whether an applicable existing rule was applied, missed or ineffective, with evidence.
Legacy entries are reconciled when needed; do not rewrite archives merely to backfill fields.

<!-- Episodic: what happened, once each, newest first. Every entry carries all the fields —
     an entry that cannot name its trigger and root cause is an anecdote, not a learning.
     status: candidate → promoted (recurred 2–3×, remedy chosen on the ladder, proof recorded;
     an instruction-only rule is also extracted above — a proven remedy is not, and a proven
     remedy never retires the entry) → retired (failure mode can no longer happen: code gone,
     dependency dropped — retired entries leave the file).
     provenance is mandatory from the first write; remedy and proof are filled at promotion
     (`tbd` while candidate).
     BUDGET: 160 lines hard. At the ceiling with nothing retirable, archive the OLDEST entries
     and leave the pointer in the exact form the header above gives (rules: `pelizzai-evolve`). -->

- <YYYY-MM-DD> <slug> — status: candidate
  - cause: <category>/<stable-slug>
  - incident: <delivery>/<id>
  - trigger: <the observable event>
  - root cause: <the cause, not the symptom>
  - smallest durable fix: <file:line>
  - rule learned: <imperative | n/a — one-off>
  - scope: `<path or glob>`
  - revert: <one line to undo the fix>
  - provenance: <diagnosis | review finding | hook block | closeout lesson | user report> — <reference: PR/commit, finding, history file, hook + date>
  - remedy: <check (lint/test/CI) | hook | skill | instruction-only> — <path or command | tbd while candidate>
  - proof: <command + fails on the old version, passes on the fix | instruction-only | tbd while candidate>

_Last updated: <YYYY-MM-DD>_
