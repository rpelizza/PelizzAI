---
name: pelizzai-evolve
description: "Turn an observed failure into a standing rule and maintain learnings. Use when 'this keeps happening', 'make this a rule', 'add a lesson', a failure recurs, or to promote, retire, or archive learnings or update the verification standard. Never a sweep for things to change."
---

# PelizzAI Evolve

For territory knowledge, targeted history retrieval, stable incident identity and action-time
application, read [references/project-memory.md](references/project-memory.md) when revisiting
past work or maintaining memory. Preserve this skill's separate Active rules/Incident log budgets.

The self-optimization cycle: two files, two channels, one rule.

Without an observed failure there is no oracle: a change with no failure behind it cannot be checked
against anything, so it only adds noise. Self-improvement is therefore a side effect of fixing a real
failure, never a reason to go looking for something to change. No sweep, no refresh, no "while I'm
here"; nothing enters this cycle that cannot name the failure that produced it.

**Announce on start**, in the conversation's language: that you are using the PelizzAI Evolve
skill to update the project's verification standard or learnings from an observed failure.

## Source mode — no consumer runtime

In the PelizzAI source repo (sentinel `scripts/pelizzai-source-repo.txt`), never create
`pelizzai/`. A lesson about the harness itself becomes a proposal against the harness's own
skills/tests through the normal task flow; a lesson that only matters to one conversation stays
in the native execution record.

## The two artifacts

| File | Holds | Read by, and when | Written by, and when |
| --- | --- | --- | --- |
| `pelizzai/data/verification-standard.md` | what *correct* means here | `pelizzai-verify` before judging a delivery · `pelizzai-review` when briefing reviewers · `pelizzai-plan` when drafting validation | `pelizzai-onboard` at bootstrap · here, in its own ratified change — **never during a correction** · the Baseline row replacement `pelizzai-finish` proposes at closeout (§1.6a), ratified |
| `pelizzai/data/learnings.md` (**Active rules**) | what execution already learned | `pelizzai-plan` before approaches · `pelizzai-execute` before Task 1 **and pasted into every task briefing** · `pelizzai-quick-fix` before the change · `pelizzai-diagnose` on entering the investigation and again when choosing the proof | incident entries at root-cause confirmation (usually `pelizzai-diagnose`, in the fix's own commit) · `pelizzai-finish` at closeout (§1.6b/c): incident candidates for defects confirmed during the delivery, recurrence count, and the sweep of marked lessons — all ratified · here, on promotion and retirement |
| `pelizzai/data/learnings.md` (**Incident log**) | the evidence that earned each rule | on demand — **not** loaded at task start: promotion, recurrence check, and when a rule's origin is in doubt; those three read `learnings.md` **and** every existing `pelizzai/data/history/learnings-<YYYY>.md`, never the active file alone | same as above |

`verification-standard.md` missing in a consumer → propose creating it from
[templates/verification-standard.md](templates/verification-standard.md); `learnings.md`
missing → from [templates/learnings.md](templates/learnings.md) — each artifact keeps its own
schema (`pelizzai-onboard` seeds both at bootstrap; both are **versioned**, like the rest of
`pelizzai/data/`'s durable record). A cycle with no standard has nothing to measure against, and
a learnings file nobody reads before designing is a log.

**Neither file has one owner doing both halves — deliberately.** The node that observes a
failure is not the node tempted to soften the standard, and the node that designs is not the one
that decides what counts as a lesson.

### `verification-standard.md` — four parts

1. **Acceptance criteria: pass/fail, never a 0–5 score.** Concrete, objective, observable.
2. **The procedure.** Reading the code is not exercising the artifact — review proves intent,
   execution proves behavior. Name the command and the output that proves each criterion.
3. **Stack startup** — per runnable surface, the bring-up command (regular and no-cache paths)
   and what observed *healthy* means; `pelizzai-verify` brings the affected stack back up with
   these at final verification.
4. **The baseline** — the latest known-good state **per surface**, one row each, with numbers
   and evidence. A new approval of a surface **replaces its row**; the superseded numbers live
   in `pelizzai/data/history/`, where "when did p95 move, and which delivery moved it?" is
   actually answered.

**Read-only during any correction.** If an output fails, fix the **output**. Editing a
criterion, the procedure, or the baseline so a failing output passes is the guardrail violation
under a friendlier name. The standard changes only in a deliberate change of its own, ratified
through `pelizzai-interview`.

**Budget: 150 lines hard — Baseline at most 25 rows.** Past 25 rows the criteria are describing
more surfaces than one standard can hold: split it per package before dropping a row.

### `learnings.md` — two parts

**Active rules** (semantic): short imperatives applied on every task in their scope. This is the
part that is READ AT TASK START, by every track — it is the prevention mechanism, and it is kept
short precisely so that reading it is never a cost worth skipping. **Incident log** (episodic):
what happened, once each, newest first; evidence consulted on demand, never loaded at task start.
Every entry carries **trigger** · **root cause** (not the symptom) · **smallest durable fix**
(`file:line`) · **rule learned**, or explicitly `n/a — one-off` · **scope** · **revert** (one
line) · **status** `candidate → promoted → retired`.

**`scope:` names paths or globs, not prose.** `back/**/repository*.py` or
`front/**/*.spec.ts` — never "anything that touches the database". Whoever reads a rule has to
decide in one second whether it applies to what they have in hand, and prose forces a judgment
call that a hurried track will resolve as "probably not mine". This is precision of
communication, not a filter: **every** Active rule is read, always, and the scope tells the
reader whether it binds — nothing matches globs mechanically to decide what to load. A filter
that guesses wrong hides exactly the rule that would have redirected the work, and looks like
coverage while doing it.

**Promotion:** a learning becomes a standing rule only after it **recurred 2–3 times**. The
first occurrence is an incident (`candidate`); the repeat is the evidence. `pelizzai-finish`
counts — writing a closeout for a task that fixed a confirmed defect, it checks whether that
root cause is already in the log, and a match routes here. **That count runs over the whole
corpus**: `learnings.md` plus every existing `pelizzai/data/history/learnings-<YYYY>.md`.
Counting the active file alone makes archiving lower the number that decides promotion — the
prevention mechanism weakened by the very act of preserving its evidence. The count is also the
reason the valve leaves a pointer behind (below): a corpus nobody can find is a corpus nobody
reads. The promotion itself happens here and is **ratified by the user** via
`pelizzai-interview`: flip the entries to `promoted`, write the one-line imperative into
**Active rules** with its scope, and propose an edit to the project's `CLAUDE.md` only when the
rule must hold before any skill loads — in the **project's own section,
never inside the `pelizzai:contract` block** (the anchored block belongs to the harness and is
overwritten by the next sync).

**Two budgets, deliberately separate.** **Active rules: 40 lines hard. Incident log: 160 lines
hard.** They are NOT one pool of 200. Under a shared budget the log wins by construction — it
only grows, the rules are few, and "retire before adding" puts the pressure on whichever side has
less mass. What gets squeezed out is the prevention, and what survives is the history: the exact
inversion of what the file is for. Separate ceilings mean a full log can never cost a rule a seat.

Retire before adding, **within each section**: an entry whose failure mode can no longer happen
(code gone, dependency dropped, rule absorbed by a domain skill or a linter) goes `retired` and
out. A log at its ceiling with nothing retirable moves its OLDEST entries to
`pelizzai/data/history/learnings-<YYYY>.md` — the evidence is kept, it just stops competing for
the space that is read at task start. **Archiving is a budget measure and nothing else: the
moved entries stay in the corpus of the recurrence check.** So the move is only complete when it
leaves a **pointer in `learnings.md`**, in place of the entries that left — one line naming the
archive it wrote to and saying to consult it on a recurrence check — one pointer per archive
file, so a move into a file already pointed to needs no second line. The pointer replaces
entries, so it costs the section nothing it was not already spending. Without the pointer,
whoever counts sees a shorter log and no reason to suspect there is more, which is exactly how
archiving turns into a silent reduction of the count. Active rules at their ceiling is a
different signal: 40 lines of standing rules means the project needs a domain skill or a linter,
not a longer file.

## The two channels

| Channel | What it is | What you may do | Gate |
| --- | --- | --- | --- |
| **Defect** | an observed failure | fix it, inside the guardrails | none, once confirmed (`pelizzai-diagnose` proves it is real and repeatable) |
| **Opportunity** | a better path noticed mid-task | measure it, propose it | human adoption, always |

**Defect — confirm before fixing.** An anomaly that does not reproduce is **logged, not fixed**
— a fix for a phantom is a change with no oracle. Confirmed → smallest durable change, then the
*full* standard, not only the part that broke.

**Opportunity — proposal-only, never autonomous.** Finish on the path that already works. Then
treat the gain as a hypothesis: state it in one line, validate the alternative against the
**complete** standard, **measure it against the baseline** with the numbers named, and propose.
Adoption is the user's. An opportunity that cannot be measured against the baseline is an
opinion — present it as one. Hypothesis, numbers, and proposal reach the user in the conversation's language.

## The worth-it gate

Escalate from a local fix to a structural change only when **both** hold: the defect
**recurred** (at least twice in the corpus — `learnings.md` plus every existing
`pelizzai/data/history/learnings-<YYYY>.md`), and a local fix demonstrably does not prevent
the next one. Otherwise fix locally, log, move on. Every change is **reversible**, its revert
line written before it lands; nothing structural, shared, or irreversible lands without explicit
user approval — including the standard, `CLAUDE.md`, shared config, and anything another project
consumes.

## Boundaries with the existing machinery

- **Domain skills** stay with `pelizzai-skill-lab` and its ledger
  (`pelizzai/data/review-domain-skills.md`) — this cycle does not duplicate that maintenance. A
  learning whose natural home is a domain skill is proposed THERE, and its incident entries are
  retired here once the skill absorbs the rule.
- **A lasting user preference** is recorded via `pelizzai-preferences`, not as a learning.
- **The cursor and the history** (`state.md`, `history/`) stay with `pelizzai-execute`
  and `pelizzai-finish`; this cycle only reads them as evidence.

## Red flags

```text
- A change with no named, observed failure behind it; "fixing" an anomaly nobody reproduced.
- Touching the standard, a criterion, or the baseline while a correction is open.
- Adopting an opportunity because it is "obviously better", or proposing one with no measurement.
- Promoting a learning on its first occurrence — or leaving a second occurrence unpromoted
  because nobody claimed the edit.
- A Baseline row appended for a surface that already had one.
- learnings.md **at or past** either budget with nothing retired or archived — the ceilings are
  hard, so touching 40/160 already engages the valve; waiting to exceed them means the next
  promotion has nowhere to land. Each section reacts on its OWN ceiling (a full log is never a
  reason to retire a rule; a full rules section is never a reason to archive the log).
- Counting a recurrence over `learnings.md` alone while `pelizzai/data/history/` holds archived
  entries — or archiving without leaving the pointer, which produces the same blind count by
  omission. Archiving protects the budget, never the count that earns a promotion.
- Declaring a reader of the Active rules that does not actually read them. A false declaration is
  worse than an absent one: whoever audits the harness assumes a coverage that is not there.
- Writing a `scope:` in prose instead of paths/globs — or building a mechanism that loads only
  "the matching rules": the section is short so that it is read WHOLE.
- Promoting a rule into the pelizzai:contract block of CLAUDE.md (the next sync erases it).
- Creating pelizzai/ artifacts in the source repo.
```

## Integration

**Called by:** `pelizzai-finish` (its §1.6 write-back is this cycle's channel at the delivery
edge: baseline delta, incident candidates, recurrence, marked lessons, or a budget flagged at
closeout), the user directly, and `pelizzai-diagnose` when a confirmed root cause deserves more
than an incident entry.

**Combines with:** `pelizzai-interview` — one ratification per promotion, standard change, or
opportunity adoption; `pelizzai-verify` and `pelizzai-review` — the
standard's readers; `pelizzai-plan`, `pelizzai-execute`, `pelizzai-quick-fix`, and
`pelizzai-diagnose` — the readers of the Active rules, one per track, so no route reaches a decision
without them; `pelizzai-onboard` — seeds both artifacts at bootstrap; `pelizzai-skill-lab` — the
home of a lesson that belongs in a domain skill.
