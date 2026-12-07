---
name: pelizzai-review
description: "Review code and act on review feedback. Use for 'review my PR', 'code review this', 'address review comments', after each task of plan execution, when a feature completes, before integrating, or when asked to review a working tree, branch, diff, or PR."
---

# PelizzAI Review

## Goal

Catch problems before they propagate. The reviewer receives **fabricated context** — description, requirements/plan, and the diff — **never your session history**. That keeps the reviewer focused on the product, not on your reasoning.

**Announce on start**, in the conversation's language: that you are using the PelizzAI Review skill to review the code.

---

## Core principle

> Review early and often. A review is an independent verification of the product: actually read the
> code, do not trust the implementer's report, and give a clear verdict with evidence — never a
> "seems fine". The **depth** of each lens is proportional to risk; the **existence** of the review
> is not.

---

## When to review

```text
Mandatory:
- After EVERY task during plan execution (pelizzai-execute) — no exception for "it's simple".
  The per-task form is fixed: ONE independent dispatch, both verdicts (below).
- When a relevant feature is complete.
- On the final candidate of a planned delivery, before `validated-head` — and before integrating into the base.
- When the user asks for a review.

Optional, but valuable:
- When stuck (fresh perspective).
- Before a refactor (baseline).
- After fixing a complex bug.
```

---

## Task review: one independent reviewer, both verdicts

During plan execution, each task is reviewed by **ONE independent reviewer in ONE dispatch**,
applying the **spec** rubric and then the **quality/evidence** rubric, in that order — in any
lane, including bounded. The implementer has **not committed** — the code is in the working tree.
There is no profile to pick: the sequential split-per-task was the harness's largest latency
multiplier, and what it bought was reading order, not blindness. The
**truly blind spec lens runs on the FINAL range**, in its own dispatch (§Final branch review) —
that is also where a requirement that fell between tasks becomes visible.

The reviewer's independence comes from **fabricated context**: it receives the task contract, the
diff, the area's domain skills, and the author's report — never the session history, and never the
coordinator's opinion. The briefing template is
**[references/task-reviewer.md](references/task-reviewer.md)**; it places the spec rubric BEFORE
the report section and instructs the reviewer to form the spec verdict reading code against
contract first.

**Proportionality regulates depth, never existence:** how much each rubric investigates and how
many checks it runs scale with risk; who reviews does not — always an independent reviewer, never
the coordinator grading its own delivery.

**The per-task Definition of Done and the task's Given/When/Then scenarios are part of the
review.** `pelizzai-execute` → `references/task-cycle.md` §3 owns the list; the briefing template
makes the reviewer check each item and return Verdict 2 `No`/`With fixes` when one is missing.

**Consolidation and conflict belong to the coordinator:** it reads the two verdicts and, when they
diverge — or clash with its own knowledge — decides with its OWN evidence (running the disputed
check itself) or escalates to the user. The author's narrative never arbitrates.

### Rubric 1 — Spec compliance (formed before reading the report)

Verify that the implementer built **exactly** what was asked — nothing more, nothing less. Form
this verdict measuring the code against the request BEFORE reading any claim in the report.
**Actually read the code**, do not accept claims.

The checklist (Missing, Extra, Misunderstandings, line-level traceability — a line with no trace is
scope creep, a first-class finding) lives only in the reviewer templates: per task, inside **[references/task-reviewer.md](references/task-reviewer.md)**;
on the final range, the standalone blind dispatch uses
**[references/spec-reviewer.md](references/spec-reviewer.md)** (without running tests —
Verification belongs to the quality rubric). Outcome: **✅ Matches the spec** (everything checks
out after code inspection), **❌ Issues** (list what is missing/extra, with `file:line`), or
**⚠️ Not verifiable** → requires the coordinator's assessment against the plan before concluding
(see `pelizzai-execute` → `references/task-cycle.md` §3-§4).

### Rubric 2 — Quality/evidence

Applied after the spec verdict is formed. **This is the rubric that receives the implementer's report** and
verifies the claims — did the tests actually run? Is the proof fresh (command + output + exit
code)? Were deviations from the plan declared in the `Deviations from plan:` field? A claim you could not
confirm by running the check is **UNVERIFIED**, never ✅ (for a test claim in task review, take only
the RED and `kills:` from the report and re-run the task's applicable focused tests yourself, scoped to the
task; green is your own run. The whole suite only when it is the task's scope or the plan's test command is
the whole suite because the project has no per-file selection (outside a task whose scope is the suite, never the whole suite when
a narrower selection exists); a task with no applicable automated test gets its planned static/visual proof instead;
owner: `pelizzai-execute` → `references/task-cycle.md` §3). Use the full rubric in
**[references/code-reviewer.md](references/code-reviewer.md)**. Additionally:

```text
- Does each file have ONE clear responsibility and a well-defined interface?
- Are units decomposed so they can be understood and tested independently?
- Does the implementation follow the plan's file structure?
- Did this change create already-large files, or bloat existing files too much?
  (Do not flag pre-existing size — focus on what THIS change contributed.)
- Judge the change also against the project's DOMAIN SKILLS (`pelizzai/domain-skills.md` in a
  consumer; in source mode, the source repo's own rules/skills). In conflict with generic
  patterns, the domain skills and the project's rules PREVAIL.
```

If the diff touches a **sensitive surface** (`pelizzai-security` §When), or the reviewer flags one, trigger `pelizzai-security` (OWASP) before concluding. That is the per-task rule; the final review does not wait for a trigger — it always carries the security verdict (§Final branch review).

---

## Fresh evidence (Verification block, mandatory)

The quality reviewer selects and **actually runs** the checks that can prove the artifact
(test, lint, build, parser, render, dry-run, or scenario), pasting command, output, and exit code
into a `### Verification` block (in task review the report supplies only the RED and `kills:`; the
reviewer always re-runs the task's applicable focused tests, with the scope bounds and the
no-applicable-test case owned by `pelizzai-execute` → `references/task-cycle.md` §3). Do not impose test/lint/build when there is no executable diff or
causal relation; codebase-wide architectural review uses `pelizzai-architecture`. **Do not
infer** pass/fail by reading the diff. A relevant check that could not run is **UNVERIFIED — never ✅**.

---

## Lenses by signal

A general review does not look hard at boundaries, data, UI, or security unless the diff gives it
a reason — and pasting every lens into every review dilutes all of them. So a lens goes into the
reviewer prompt **only when its signal is present in the diff**; no signal, not pasted. The
coordinator reads the diff's signals, not the author's report, to decide.

| Signal in the diff | Lens | Pasted from |
|---|---|---|
| Limits, loops, null/empty input, shared state, async/parallel paths, retries, timeouts, multi-step writes | boundaries & concurrency | [references/lens-boundaries-concurrency.md](references/lens-boundaries-concurrency.md) |
| Schema or migration, stored/serialized format, delete or bulk update of existing data | data & migration | [references/lens-data-migration.md](references/lens-data-migration.md) |
| the diff touches what `pelizzai-interface` covers (router §3 "Overlays by signal"), or copy shown to users | interface | `pelizzai-interface` (its own design review; nothing is pasted) |
| the diff touches a `pelizzai-security` §When surface | security | `pelizzai-security` (its own triggers and, on the final range, its verdict) |

Paste the lens text into the `{LENSES}` slot of the dispatched template (`task-reviewer.md` per
task, `code-reviewer.md` on the final range — never `spec-reviewer.md`, and on the final range the
blind spec lens is re-run over the new HEAD with no fix delta), or write `none — no signal`. A lens that applies to part of the diff is
pasted whole and the reviewer scopes it. The table is the dispatch index and summarizes the signals;
the authoritative list is the "Signals that trigger it" section of each lens file (it also covers,
for example, a call that crosses a process or the network, or a change in how existing data is read,
interpreted, or defaulted), so read that section before deciding a lens does not apply.

---

## How to dispatch the reviewer

Use an **independent reviewer** — always: the coordinator never grades its own delivery. Per task,
one dispatch with **[references/task-reviewer.md](references/task-reviewer.md)** (both rubrics, in
order). On the final range, two dispatches: the blind spec lens with
**[references/spec-reviewer.md](references/spec-reviewer.md)** and quality/evidence with
**[references/code-reviewer.md](references/code-reviewer.md)**, which also returns the security
verdict. When no independent reviewer can be dispatched in the environment, the degradation is
DECLARED, never silent — and it is a last resort for environments that CANNOT dispatch (headless,
no subagent tooling), not for a dispatch that failed once: retry or repair the dispatch before
degrading, because the inline fallback is self-review by nature. Only then does the coordinator
apply the rubrics inline, in order, with the report's first line stating
`review degraded: single-context (<reason>)` — inconvenient does not count as unavailable, and a
declared degradation never blocks the delivery seal from naming it.

Read [references/dispatch.md](references/dispatch.md) when you dispatch: the slots to fill
(description, requirements, the implementer's report and who never gets it, the diff package per
task vs final, `{DOMAIN_SKILLS}`, `{VERIFICATION_STANDARD}`, `{LENSES}`, the fix delta, the risk
register, overlays) and the `review-package` commands. The domain-skill slot follows
`pelizzai-team` → `references/briefing-template.md` "The domain-skill package": with no coverage the
slot says `none` and the reviewer says so in its verdict.

---

## Review-pipeline anti-corruption

These rules protect the review's independence (the other skills reference this section):

```text
- NEVER instruct the reviewer about what NOT to flag, nor pre-classify severity in the prompt —
  if the prompt you are writing contains "do not flag…", you are pre-judging the review. The
  template's own standing valves (e.g. skipping what lint/formatter already enforce) are the same
  for every review and are not this rule's target: the rule stops the coordinator from tailoring
  the exclusions to this diff.
- A finding caused by the plan ITSELF (the implementation followed what the plan mandated) goes up
  to the human — whoever wrote the plan does not grade their own work.
- Minors accumulate in a LEDGER and are triaged at the final review — a roll-up nobody reads is a
  silent discard.
- The final review's findings are fixed by ONE single fixer (one dispatch with all the
  findings) — never one fixer per finding.
```

---

## Severity and output format

The reviewer returns Strengths, Issues grouped as Critical / Important / Minor, Recommendations, a
Verification block, and an Assessment (Yes | No | With fixes) — and, on the final range, the
`### Security verdict`; the exact format is owned by
`references/code-reviewer.md`. Categorize by REAL severity — not everything is Critical.

---

## Final branch review

When all tasks are complete, review the **entire branch** over the committed range
`<base-sha>..<HEAD>` — after the `squash-final` consolidation, when chosen — and not only per
task. Use an independent reviewer. The recommendation is the **session's tier** at the **highest effort the platform allows**; the
model and effort come from the user's ratified answer for this role, and the why and the lower
choice are in `pelizzai-execute` → `references/task-cycle.md` §8. It is step 1 of the coordinator's
**final delivery validation** (`pelizzai-execute` → "Final delivery
validation") and happens **after** the overlays that may write (security, frontend, and documentation)
and before the full suite, checklist, and `pelizzai-verify`. Open
Critical/Important findings block completion.

**The final review returns three verdicts:** spec compliance, quality/evidence, and **security**.
The security verdict is always present — a range with no sensitive surface still returns it, with
the list of surfaces checked — and `pelizzai-security` → "Security verdict" owns its format, the
scanner rule, and the risk-acceptance register. It judges the final range, so a security fix made
by the overlay in step 1 is reviewed here with the rest. Open Critical/High security findings
block completion like Critical/Important ones; a `blocked` verdict is resolved by a fix or by a
valid risk acceptance, never by the coordinator.

Any fix — from a finding, overlay, test, checklist, or visual verification — changes the candidate:
invalidate `validated-head`, consolidate the fix, re-run the affected overlays, and **reopen the
final review** over the new HEAD. "It was reviewed before the fix" does not count as approval.

The narrow **reuse exception** (a single bounded task, low risk, tree SHA identical) never waives
the security verdict, which is still produced over the final range.

**Who triggers the final review:** `pelizzai-execute` (plan closeout). A bug fix
(`pelizzai-diagnose`) uses the **standalone change review** (`references/final-review.md`) while
still in the working tree; then debugging consolidates the content, runs Verification against the
HEAD, and only then calls `pelizzai-finish`. The tweak track (`pelizzai-quick-fix`) waives formal
review as long as it stays trivial.

Read [references/final-review.md](references/final-review.md) for the reuse exception's full
conditions, how the range includes its documents, the standalone change review, the standalone
review track, and applying the findings (the ones the user authorized — all by default — in one consolidated dispatch).

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

---

## Acting on the feedback

```text
- Critical → fix immediately.
- Important → fix before moving on.
- Minor → note for the final review.
- Reviewer wrong → push back with technical reasoning.
```

**A Critical leaves the list in only two ways:** a code fix confirmed in re-review, or the
**user's** answer. The coordinator may still push back with evidence, but the decision to discard
a Critical is the user's — a Critical is where a wrong call costs most, and the coordinator is the
party with a stake in moving on. This includes the reviewer withdrawing a Critical on re-review
while the code did not change: that withdrawal goes to the user too, with the reviewer's reason.

### Re-review of a fix

After a fix round, the **same reviewer** re-reviews, so it keeps what it already understood. It
receives the fix diff **separately** from the rest of the briefing (the `{FIX_DELTA}` slot of both
templates), because a fix is new code written under pressure and the usual source of the next
defect. Two jobs:

```text
(a) Confirm each prior finding is resolved — one line per finding: resolved / not resolved, with proof.
(b) Review the delta as NEW code: both verdicts' bars apply to it, not only the prior findings.
    Then look for the same defect pattern in sibling code — the same function family, the
    callers, the parallel branches, the mirrored files.
```

If the same reviewer cannot be continued in the environment, dispatch a fresh one with the prior
findings listed and the delta in the same slot; say so in the report. The round count lives in
the cursor (`pelizzai-execute` → `references/task-cycle.md` §5).

This feeds the `pelizzai-execute` circuit breaker (5 rounds per task in three regimes, then the
breaker adjudicates; detail and resets in `pelizzai-execute` → `references/task-cycle.md` §5).
**Protected-branch handback:** if acting on the feedback means writing code and there is no
isolation in the consumer state or native execution record, go through `pelizzai-isolate`
first — so the fixes do not land on a protected branch.

---

## Receiving review feedback (technical rigor, not performance)

Do not implement before verifying; skip performed agreement; push back with technical reasoning
when the feedback is wrong for THIS project; on a GitHub PR, reply in the inline comment THREAD.
Read [references/receiving-feedback.md](references/receiving-feedback.md) when you act on
feedback you received (the response pattern READ → UNDERSTAND → VERIFY → ASSESS → RESPOND →
IMPLEMENT and when to push back).

---

## Anti-patterns / red flags

```text
- Skipping the review because "it's simple" — depth is proportional; the existence of the review is not.
- Skipping the per-task dispatch, or degrading to inline rubrics without the DECLARED
  `review degraded: single-context` first line.
- Promising domain skills to the reviewer and dispatching the briefing with the `{DOMAIN_SKILLS}` slot
  empty — the blind lens is left without the project contract it should judge against.
- Lowering the model or effort of a review (per-task or final) without the user's ratified answer
  to save cost — capacity is the user's choice, and the harness never reduces it silently.
- Ignoring a Critical, or moving on with an Important open.
- Giving feedback on code you did not actually read.
- Marking a nitpick as Critical, or being vague ("improve error handling").
- Reporting as ✅ a check that did not run (evidence inferred from the diff).
- Passing the session history to the reviewer (it receives only fabricated context).
- Performed agreement in place of verifying the feedback ("you're absolutely right", thanking).
- Inverting the rubric order (quality before spec), per task or on the final range.
- Handing the implementer's report to the final range's blind spec lens — it judges the code
  against the contract, without the author's narrative.
- The coordinator dispatching itself as the blind spec lens: it has already seen the author's report
  and reasoning, so it cannot judge blind — the blind lens is always an independent reviewer.
- Instructing the reviewer about what NOT to flag, or pre-classifying severity in the prompt.
- Fixing the final review's findings with one fixer per finding (it is ONE fixer for all).
- Using `<BASE>..<HEAD>` in the per-task review; before the commit, the scope is always `--working-tree`.
- Accepting as final a review older than the last fix or overlay that wrote files.
- A final review with no security verdict, or with a verdict that lists no surfaces checked.
```

---

## Integration

**Combines with:**

- `pelizzai-execute` — per-task review (one dispatch, both verdicts) and final review; see `task-cycle.md`.
- `pelizzai-tdd` — the tests the review checks are born from the TDD cycle.
- `pelizzai-isolate` — handback when acting on feedback turns into writing code.
- `pelizzai-security` — the review's security dimension: the per-task trigger and the final review's security verdict.
- `pelizzai-verify` / `pelizzai-finish` — completion after the final review.
