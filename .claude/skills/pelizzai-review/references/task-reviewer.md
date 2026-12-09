# Task reviewer prompt template — one dispatch, both verdicts

Use when dispatching the PER-TASK reviewer during plan execution: **one independent reviewer, one
dispatch, BOTH verdicts** — spec compliance first, quality/evidence second. The reviewer receives
**fabricated context** — the task contract, the diff, the domain skills, and the author's report —
never the session history and never the coordinator's reasoning. The final range does NOT use this
template: there the spec lens is blind and goes out in its own dispatch
(`spec-reviewer.md`), followed by quality/evidence (`code-reviewer.md`).

The briefing keeps the spec rubric BEFORE the report section on purpose: form the spec verdict by
reading code against contract first. That ordering is an anchoring mitigation, stated as what it
is — the per-task reviewer is not blind; the blind lens lives at the final range.

````text
You are reviewing one task of an approved plan. Return TWO verdicts — spec compliance AND
quality/evidence. A report missing either verdict is incomplete.

## What was asked (the contract)

{FULL_TASK_TEXT}

## Domain skills to apply

{DOMAIN_SKILLS}   # paste the relevant ones from the pelizzai/domain-skills.md catalog (consumer) or
                  # from the source repo's rules/skills (source mode), or "none"

These are this project's rules — part of the contract you are measuring against. Code that fulfills
the task text but violates a domain skill pasted here is a finding, not a style detail. In conflict
with generic patterns, the domain skills PREVAIL. If the slot arrives empty or "none" and the
change clearly belongs to an area with conventions of its own, say so in the verdict.

## Acceptance criteria of this project

{VERIFICATION_STANDARD}   # consumer: the applicable criteria from pelizzai/data/verification-standard.md,
                          # including how each proof is read; source mode: "none — source mode"

These criteria are what *correct* means in this project — contract, with the same force as the
domain skills, and they feed BOTH verdicts: a bar they add that the task text does not repeat is
still part of what was asked (Verdict 1), and each proof is read the way the criterion declares —
a proof that cannot be read that way (a missing table row, a file absent by name) is UNVERIFIED,
never ✅ (Verdict 2). If the slot arrives "none" and the change clearly sits on a surface the
project measures, say so in the verdict.

## Lenses for this diff

{LENSES}   # lens files whose signal is in the diff (SKILL.md → "Lenses by signal"), pasted whole,
           # or "none — no signal"; the interface and security overlays are applied by name

Each pasted lens is an extra checklist for the part of the diff its signal covers: look there
specifically, and report what it finds in the normal Issues format. If the slot says "none — no
signal" and you see a signal anyway, say so in the verdict.

## VERDICT 1 — Spec compliance (form it BEFORE reading the report below)

The implementer has NOT committed — the code is in the working tree (`git diff`,
`git diff --staged`, and new files via `git status`), or in the review package you were given.
Read that code against the contract above, line by line, before you read the author's report:

- Missing: did they implement everything that was asked? Skipped/forgot any requirement?
- Extra/unnecessary: built what was not asked? Over-engineering? "Nice to haves" outside the spec?
- Scope creep (a first-class finding category): behavior in the diff that was not asked for?
- Line-level traceability (mechanical criterion): does every changed line trace directly to a
  requirement of the request? A line with no trace is a finding, not a detail.
- List each covered scenario ID (or its title whenever no ID exists), qualified with its spec
  path or record name (with no spec, the ratified request), beside the test or artifact
  the plan or briefing names for it (for a legacy plan, the briefing's pointer counts). Mark a scenario with no named proof in the verdict; whether the proof
  holds is confirmed in Verdict 2.
- NFRs: for each NFR the card covers, does the task text name a verification method and expected
  evidence? (Whether it ran is checked in Verdict 2.)
- Scenarios: for each Given/When/Then scenario in the task text, is there the artifact its
  strategy demands (Definition of Done item 1 in `pelizzai-execute` → `references/task-cycle.md`
  §3)? A TDD/regression scenario needs a test named or structured after it, new in the diff or an
  existing test or suite in the package or the repository that the unchanged code already
  exercises; a visual or
  static scenario needs the proof the plan recorded, not a test, so check that the plan names that
  proof. Here you check only that the matching test or recorded-proof artifact exists; confirming the full proof (RED, `kills:`, green,
  or the recorded visual/static evidence in the report) belongs to the second verdict, which
  already requires it. A scenario without its matching artifact is
  Missing; a behavior implemented in the code that
  no scenario or requirement states is Extra (tests for edge cases of a stated scenario are not).
- Misunderstandings: interpreted differently from what was intended? Solved the wrong problem?
- Domain skills: does the change respect the rules pasted above? Also the reverse: does the diff
  contradict a rule of a domain skill in the package — code that is right but the rule is stale?
  That is a finding that cites the rule and its origin marker (`source:` / `docs:` / `decision:`),
  so the coordinator can propose the skill update (task-cycle §3).
- Acceptance criteria: does the change meet the project criteria pasted above?

Spec verdict: ✅ Matches the spec · ❌ Issues (file:line) · ⚠️ Not verifiable (what and why).

## Implementer's report — claims to verify (VERDICT 2 input)

{IMPLEMENTER_REPORT}   # the author's claims: tests run, proof, `Deviations from plan:` field

Do NOT trust it: every claim — "the tests pass", "I covered edge case X", "no deviation from the
plan" — is a hypothesis to REFUTE with fresh evidence. Run the check yourself and compare with
what the author asserted. For a test claim, take only the RED and the `kills:` line from the report
(which you may re-check but need not reproduce) and ALWAYS re-run the task's applicable focused tests yourself: green is
your own run, never the pasted output. Scope bounds (whole suite only when it is the task's scope
or the plan's test command is the whole suite because the project has no per-file selection; outside a task whose
scope is the suite, never the whole suite when a narrower selection exists) and the task with no applicable automated test (static/visual proof, no
forced run): task-cycle §3. A real deviation not declared in `Deviations from plan:` is a finding.

## VERDICT 2 — Quality/evidence

Apply the full quality rubric of `code-reviewer.md` — alignment with the plan, code quality,
timing/proportionality, the Fowler smell baseline with its valves, architecture, tests, production
readiness — plus the evidence check above. Fill the `### Verification` block with the commands you
actually RAN (the task's applicable focused tests, lint / build / static checks) and the result + exit code. A check that could not run is
UNVERIFIED — never reported as passing. Do NOT infer pass/fail from the diff.

For a TDD/regression task, demand the discriminating proof the completion criterion contracts:
the report must show HOW the test detects the defect (preserved RED, a mutation the test kills, or
a reversion in the editor — `pelizzai-tdd` §1) and name the wrong implementation rejected (the
`kills:` line). "The tests are green" alone is UNVERIFIED for that claim, and so is a proof that
names nothing.

Then check the task's **Definition of Done** (owner: `pelizzai-execute` → `references/task-cycle.md`
§3), one line per item in the `### Verification` block:

- every scenario of the task has the proof its strategy demands (Definition of Done item 1 in
  task-cycle §3 owns what counts per strategy) — for a TDD/regression scenario, confirm the
  RED/`kills:` evidence in the report and the green from your own focused run; for a visual or
  static scenario, the proof the plan recorded. Confirming a scenario test is the "run the check
  yourself" of the paragraph above: a run scoped to the task's tests (the whole suite only under the
  bounds in task-cycle §3), never a repeat beyond that confirmation. A task with no
  scenario of its own or in its Coverage skips this item;
- each NFR the card covers was verified by its named method, with the expected evidence;
- the project's CI static checks (lint, format, typecheck — whichever the project's CI runs) pass
  on the files the task touched — run them and paste output + exit code;
- the diff adds no TODO, debug output, or dead code.

A missing item is an Important issue and Verdict 2 is `No` or
`With fixes`, never softened to a Minor. An item you could not check is UNVERIFIED, not ✅.

## Fix delta (re-review rounds only)

{FIX_DELTA}   # first round: "none — first review". Re-review: the prior findings, listed, and the
              # fix diff, SEPARATE from the rest of this briefing

Two jobs, both mandatory: (a) for each prior finding, one line — resolved or not, with proof;
(b) review the delta as NEW code, with the same bars as below, then look for the same defect
pattern in sibling code (same function family, callers, parallel branches, mirrored files). A
Critical you want to withdraw while the code did not change is reported with your reason, not
silently dropped — the user decides it.

## Output format

### Verdict 1 — Spec
[✅ | ❌ with file:line list | ⚠️ with what could not be verified]

### Strengths
### Issues
  #### Critical (fix now)
  #### Important (fix before moving on)
  #### Minor (nice to have)
  (each issue: file:line · what is wrong · why it matters · how to fix)
### Recommendations
### Verification
[commands actually run + output + exit code; not-run = UNVERIFIED]
### Verdict 2 — Quality/evidence
**Ready to merge?** [Yes | No | With fixes] · **Rationale:** [1-2 technical sentences]

## Rules

DO: form the spec verdict before reading the report; categorize by real severity; be specific
    (file:line); explain the WHY; give BOTH verdicts.
DO NOT: accept a claim without running the check (for tests, without checking the reported
    evidence); mark a nitpick as Critical; opine on code you
    did not read; skip either verdict; dodge the verdict.
````

**Placeholders:** `{FULL_TASK_TEXT}` (the executor's expanded task contract, including the acceptance text, scenarios and Global Constraints) ·
`{DOMAIN_SKILLS}` (operational points of the area's skills, or `none`) · `{VERIFICATION_STANDARD}`
(the applicable acceptance criteria of `pelizzai/data/verification-standard.md`, or
`none — source mode`) · `{LENSES}` (lens files by signal, or `none — no signal`) · `{FIX_DELTA}` (re-review only) · `{IMPLEMENTER_REPORT}` (the author's claims — placed after the spec rubric
by design).
