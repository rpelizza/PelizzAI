---
name: pelizzai-verify
description: "Evidence before assertion. Use before claiming anything is done, fixed, or passing — 'is it done?', 'all green?', 'can we merge?' — and before committing, integrating, pushing, or opening a PR."
---

# PelizzAI Verify

## Goal

Claiming work is complete without verifying is dishonesty, not efficiency. This skill is the gate
that requires **fresh evidence** before any claim of success and makes the strength of the
assertion match the evidence. Verification is a causality gate: the proof must observe the claimed
effect **after the last mutation that could alter it**.

**Announce** only when it is an explicit phase — in the conversation's language, that you are
using the PelizzAI Verify skill to confirm with evidence before declaring
done; as an embedded gate of another skill, run without a new preamble.

## Core principle

> Evidence before assertion, always. Violating the letter of this rule is violating its spirit.

## The Iron Law

```text
NO CLAIM OF COMPLETION WITHOUT FRESH VERIFICATION EVIDENCE.
```

If you do not have the output of a proof **from this round of changes**, you **cannot** claim it
passes.

**In a consumer, judge against `pelizzai/data/verification-standard.md`** — what "correct" means in
this project, its procedure, and the baseline per surface. It is **read-only during any correction**:
if an output fails, fix the output. Editing a criterion, the procedure, or a baseline row so a
failing output passes is the guardrail violation under a friendlier name, and it is the failure this
file exists to make visible. The standard changes only in a deliberate change of its own, ratified
through `pelizzai-interview` via `pelizzai-evolve`. Missing file, or source mode: say so, and judge
by the plan's acceptance criteria.

## The gate

```text
BEFORE asserting any status or expressing satisfaction:

1. IDENTIFY: what is the exact claim, and what is the smallest oracle that actually observes it?
   (in a consumer, use the target project's commands — pelizzai/data/state.md, the project: field,
   and pelizzai/profile.md; in source mode, the real manifest/script.)
2. RUN: execute the COMPLETE, fresh proof, after the last mutation that could alter the result.
3. READ: the entire output — check the exit code, count the failures, look at the delta and the limitations.
4. VERIFY: does the output confirm the claim?
   - If NO: state the REAL status with the evidence, or reduce the claim to what was proven.
   - If YES: make the claim TOGETHER with the evidence.
5. ONLY THEN: make the claim. In a Git delivery, seal the same HEAD that will be integrated.

Skipping any step = lying, not verifying.
```

“Fresh” does not mean “in the same message”: do not re-run the whole suite for every sentence. It
means the evidence:

- was produced in this round of changes or is an identified verifiable artifact;
- postdates the last code/config/doc/overlay/fix that affects the result;
- matches the same relevant environment, inputs, and HEAD;
- was not invalidated by a commit, amend, merge, rebase, codegen, formatter, or a test that writes.

A conversation-only change does not invalidate proof. A product change does.

### Proof must finish before the commit

The proof owns its exit code. Prefer running it without a pipe. If output is redirected or
filtered, retain the full log and capture the proof process's status immediately: in Bash use
`${PIPESTATUS[0]}` for the first process (and check the other pipeline stages); in PowerShell
capture the native command's `$LASTEXITCODE` before another native command overwrites it.
`tail`, `head`, `tee`, a successful wrapper, or the last printed line is not the test result.

When a tool returns a running session/job ID, the proof is still pending. Wait for that same
process's completion, then read its final status and output. A launch acknowledgment, partial
log, or unrelated success never opens the commit gate. Missing status is unverified.

Run the proof and `git commit` in **separate tool calls**, with the agent reading the completed
result between them. Never put a commit in the same shell chain, script, or tool batch as the
proof, even with `&&` or `pipefail`: those cannot prove that the agent inspected the result.
On failure, fix the cause and rerun the affected proof before a later commit call.

Consumption scenarios for this boundary: [proof-before-commit.md](evals/proof-before-commit.md).

## Proof by effect

| Claim/effect | Adequate evidence | Not enough |
| --- | --- | --- |
| bug fixed | the symptom's oracle now green + relevant regression | diff “looks right” |
| new/changed behavior | contract test; RED observed when TDD was the strategy | tautological test or snapshot only |
| preserving refactor | characterization/equivalent suite before and after | new test invented on green |
| build/type/lint | the matching canonical command + exit code | extrapolating one check to another |
| config/schema/migration/IaC | parser/validate/plan/dry-run, delta, and applicable rollback | unit test without observing the artifact |
| service starts (boot/runtime) | process/stack started and observed healthy (healthcheck, readiness, startup log) in that stack's environment, against the data state it actually has | green suite; test that calls the migration functions outside the service lifecycle |
| integration | real fixture/sandbox/contract at the boundary | mock that removes the boundary |
| harness installation/update | payload parity AND the consumer's actual lint/format checks, with managed scripts/vendor accounted for and product checks preserved | export exit 0; ownership hashes; harness-only tests |
| UI | `pelizzai-interface`: app running, states, viewports, accessibility/visual | green build or a single screenshot without the flow |
| docs/prompt/policy | lint/render/links/schema/grep or a consumption scenario | fabricating a unit test |
| domain skill / doc asserting code behavior | every behavioral assertion checked against the code it points to: the pointer (file + symbol) resolved AND the cited excerpt read and matched against the claim (for an external-stack claim, the docs of the version `pelizzai-skill-lab`'s version rule gives play the excerpt's role) | frontmatter/links/schema green; grep that the cited symbols exist |
| plan requirements | traceability requirement → task/diff/proof | “the tests pass” |

Combine rows for mixed tasks. Do not run unrelated checks just to inflate output volume.

**A domain skill is a set of assertions about the code — form checks cannot reprove a false
one.** Valid frontmatter, resolving links, root parity, and a `grep` proving every cited symbol
exists establish that the skill is well formed; none of them observes whether the claimed
behavior is what the code does. The proof for each behavioral assertion is reading the cited
excerpt and confirming it sustains the claim — cheap, but a different act from checking
existence. The source follows the claim type: an assertion about the repository's code is proved
by the cited excerpt; an assertion about an external stack is proved against the documentation
of the version `pelizzai-skill-lab`'s version rule gives (context7 or current official docs), which plays the excerpt's role
there; a recorded decision is proved at its source (ADR/issue/PR discussion). Two rules sharpen
it:

- **The re-verification scope of an edit is the BLOCK, not the sentence.** Editing one assertion
  can change the antecedent of an untouched neighbor (“those four”, “the same way”, “it”) and
  make it false without touching it. Re-check every assertion in the same bullet/paragraph
  against the code, not only the sentences the edit rewrote.
- **An enumeration of code artifacts is an assertion with an expiry date.** It ages with every
  new member, and a symbol `grep` cannot reprove it because the error is an ABSENCE from the
  list, not a dead name. Either state the discriminating rule and
  name only the exceptions, or back the list with a mechanical set comparison — member identity,
  not a bare count: a swap preserves cardinality — that fails on divergence.

**When the project has a runnable surface, the service-starts row is mandatory for a diff that
touches initialization, migration, index, schema, runtime configuration, a dependency, or that
surface's application code.** A project with no service or stack — a purely static build, a
library — has no boot to prove. A green suite proves units; it does not prove the process
initializes. When the project runs in containers (or any managed stack), the final verification
**brings the affected stack back up and observes the service become healthy** — per touched
surface:

```text
frontend touched            → production build + the frontend's own suite and lint; an SSR or
                              containerized frontend is ALSO a runnable surface (stack up +
                              readiness) — only a purely static build has no boot to observe
backend/service touched     → stack up + readiness/healthcheck observed
database/migration/index    → the migration executed in the service's REAL lifecycle (boot or
                              deploy hook), against the data state that environment actually has
.env / build inputs touched → the stack RECREATED without cache before observing health
```

The proof only counts if the observed process **contains the diff**: a change that enters the
image or the environment at build time (Dockerfile, `.env` consumed by containers, build args,
dependencies) requires the no-cache path — e.g. `docker compose down` → `docker compose build
--no-cache` → `docker compose up` — because a reused image or stale container proves the OLD
artifact, not the change. A change that enters at boot requires at least a fresh restart. And a
test that exercises migration functions outside the application lifecycle is not proof that the
boot works: the real environment carries historical state no fixture reproduces, because fixtures
are born clean.

**Scope during a task, whole suite at the end.** A task proves the files it touched; the full
suite — and the stack bring-up, when the delivery runs as a service — runs once, before the final
review, and neither is optional: that final position is the only one placed to catch an
interaction no single task could see. Two exceptions, both narrow: a task whose subject is
itself cross-cutting (a shared type, a global config, a migration) has no meaningful touched-files
scope and runs the suite; and a red inherited from an already-failing module is named in the
briefing, or it gets reported as this task's failure. See `pelizzai-execute` →
`references/task-cycle.md` §2, which owns this rule.

**Atomic transition / guarded write.** Enumerate ALL writers of the same field/document → each one
honors the guarantee → seal. ❌ "The path I changed is atomic" (the guarantee belongs to the set of
writers, not to the one path the diff touched — the writer the PR did not touch is the one that
undoes it).

Worked examples of evidence versus assertion for the common claims (tests, regression test, build,
requirements, subagent delegation): read [references/key-patterns.md](references/key-patterns.md) when you need a concrete
model.

## TDD and regression

If the RED→GREEN cycle was already observed in this round, before the fix, and recorded with its
`kills:` line and evidence of the defect, it already is the proof: do not revert the final content to stage another RED — re-run GREEN and the affected
regression checks. When there is no evidence that the test detects the defect, the red-green
cycle ([references/key-patterns.md](references/key-patterns.md), "Regression test") is mandatory,
by one of the safe means `pelizzai-tdd` defines (§1 RED) with its `kills:` line, always restoring and re-verifying the state. Do not use destructive
reversion or leave the working tree ambiguous. Do not force TDD/mutation testing on an artifact
with no automatable behavior.

## Warning signs — STOP

```text
- Using "should", "probably", "it seems".
- Expressing satisfaction before verifying ("Great!", "Perfect!", "Done!").
- About to commit/push/PR without verification.
- Trusting a subagent's success report.
- Leaning on partial verification.
- Thinking "just this once".
- Fatigue and the urge to finish.
- ANY phrase that implies success without having run the verification.
```

## Rationalization prevention

| Excuse                                    | Reality                  |
| ----------------------------------------- | ------------------------ |
| "It should work now"                      | RUN the verification     |
| "I am confident"                          | Confidence ≠ evidence    |
| "Just this once"                          | No exceptions            |
| "The linter passed"                       | Linter ≠ compiler        |
| "The subagent said it worked"             | Verify it yourself       |
| "I am tired"                              | Exhaustion ≠ excuse      |
| "A partial check is enough"               | Partial proves nothing   |
| "Different words, the rule does not apply" | Spirit above the letter  |

## Delegation and review

An agent's report is not proof by itself. Check the artifact/diff and run the evidence that is the
coordinator's responsibility. In the per-task review, the Verification block covers the quality
lens; on the final candidate, the coordinator revalidates the consolidated range/HEAD according to risk.

`UNVERIFIED` is a valid, honest state. Say what could not run and limit the conclusion; do not
convert a missing tool into approval.

## Frontend

Any change to a page, component, CSS, layout, visual state, or UX applies
`pelizzai-interface` as an overlay: green tests and an ok build do **not** prove the page renders
correctly. Approved spec/Figma/design system prevail over heuristics; anti-AI-slop, states,
responsiveness, accessibility, and visual QA remain part of the proof.

Playwright, the browser, and screenshots are tools, not substitutes for the frontend contract. If
the UI cannot run, do the planned static review and declare that visual validation remains pending.

## Sealing the Git content

After all product mutations and the final commit strategy:

```text
1. Confirm a clean working tree and validated-head: <none>.
2. Capture candidate-head = git rev-parse HEAD.
3. Confirm the evidence of the overlays already completed and run the final review,
   checks/checklist, and this Verification against candidate-head; any fix or reopened overlay
   restarts the candidate. When the delivery went through the final review (planned tracks), it
   must carry its security verdict (`pelizzai-security` → "Security verdict"); without it there
   is no seal. Check the `expires` date of every risk acceptance the delivery relies on
   (`pelizzai-security` owns the rule); an expired one goes back to the user, not to the seal.
4. Confirm HEAD is still candidate-head.
5. Consumer: record the full candidate-head in state as validated-head, without committing.
   Source mode: record it in the execution record and keep the working tree clean.
6. Hand over to pelizzai-finish.
```

Verification seals the content; it does not declare `done`. What happens from the hand-over on —
the entry checks, the `delivered` closure commit and its allowlist, source mode, and `done` as a
later observation against `confirm:` — belongs to `pelizzai-finish`; the cursor's seal and
reconciliation mechanics are in `pelizzai-execute` → `references/delivery-seal.md`.

When recording `validated-head`, confirm that the state/execution record carries `kickoff: ratified`:
the sealed content was born from a ratified structural route, not from silent defaults. If the
marker is `pending` on a planned delivery, the route was not ratified — resolve it at the right
gate before sealing. It is a one-line anchor, not a new checklist; read-only/trivial does not seal
and does not require it.

Any product mutation after the seal invalidates `validated-head`: go back to the
overlays/review/proofs, commit the new candidate, and seal again. Never “fix just one more thing”
in `pelizzai-finish`.

## When to apply

```text
ALWAYS before:
- Committing, sealing a Git delivery, pushing, opening a PR, integrating, or completing the task.
- Any external effect whose safety depends on the result.
- Incorporating as done the work returned by a subagent/member.
- Moving to the next task, and at the task/phase gate when the head skill requires it.
```

Do not trigger a final validation for every tool call, intermediate question, or delegation
dispatch. Local evidence may guide the next action without a claim of completion.

## Integration

- `pelizzai-execute` — gate before declaring the task/plan complete (final review →
  verification → `pelizzai-finish`).
- `pelizzai-finish` — verifies before consolidating and before any push/PR; receives the
  content already sealed.
- `pelizzai-review` — the reviewer's `Verification` block is this same discipline (fresh evidence;
  UNVERIFIED never ✅), per task and in the final review; this skill is the gate for the whole delivery.
- `pelizzai-tdd` — red-green produces the test and its recorded RED (with the `kills:` line) is the
  regression proof; reverting the fix → MUST FAIL → restore is required here only when no RED is on
  record (see §TDD and regression).
- `pelizzai-interface` — performs the visual verification of the running UI (browser/screenshot,
  mobile and desktop) that this skill requires for interface changes.

The head skill decides when the gate enters; this skill decides whether the evidence supports the
conclusion.
