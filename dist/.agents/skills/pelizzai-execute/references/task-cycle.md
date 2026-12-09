# Per-task cycle — detailed protocol

The protocol each task follows during the execution of a plan, valid in all three modes (team,
subagents, inline). The proof and the shape of the review vary by artifact and risk; the scope,
quality, and evidence gates remain observable.

0. [Autonomy between tasks and the material-gap stop](#0-autonomy-between-tasks-and-the-material-gap-stop)
1. [Self-sufficient briefing](#1-self-sufficient-briefing-by-file-when-the-scripts-exist-by-pasting-otherwise) — after the Ready (DoR) check
2. [Choosing the strategy by artifact](#2-choosing-the-strategy-by-artifact) — including test scope
3. [Task review: one independent reviewer, both verdicts](#3-task-review-one-independent-reviewer-both-verdicts) — including the per-task Definition of Done
4. [Member status](#4-member-status)
5. [Review-loop circuit breaker](#5-review-loop-circuit-breaker) — five rounds, then adjudication
6. [Commit as a gate](#6-commit-as-a-gate)
7. [Advancing the cursor](#7-advancing-the-cursor)
8. [Model and effort per role](#8-model-and-effort-per-role) — asked per role, ratified, recorded
9. [Phase timing](#9-phase-timing-lightweight-instrumentation)

## 0. Autonomy between tasks and the material-gap stop

The coordinator runs the cycle below end to end **without asking leave at every step**: inside a
ratified plan, a mechanical, verifiable step gets executed — no asking "continue?" at the end of
each task, no permission requests for reversible local commands. The autonomy is one of
**execution**; the decision still belongs to the human.

Outside `BLOCKED` and the circuit breaker (§5), the only thing that interrupts a workstream
mid-flight is a **material gap**: a requirement, scope, UX, architecture, data, security, cost,
accepted risk, or acceptance criterion the spec and the plan did not decide. It has a fixed path;
it is not a vague pause:

```text
1. The member STOPS their task and NAMES the gap: what is undecided, what it changes in the
   delivery, and the 2–3 options they see, with the recommended one. They return NEEDS_CONTEXT.
   They never fill it (`pelizzai-interview` owns the no-fill rule) and never talk to the user
   directly.
2. The coordinator does NOT decide in their place nor on their own. They check whether the answer
   is already in the plan/spec: if it is, it was missing context — provide it and re-dispatch. If
   not, it is a material gap.
3. The coordinator CONSOLIDATES the open material gaps — consolidating means grouping and ordering by
   dependency, NEVER deciding — and takes them to the human via `pelizzai-interview` in gap
   mode: one question at a time, with real options and the recommended one (one-line why).
4. The ratified decision is recorded in the plan (`## Technical decisions in this plan`, origin:
   execution interview; the gap leaves `## Exposed material gaps` as resolved) and the workstream
   resumes where it stopped, with the briefing updated. If the decision brings an N2 risk signal
   (Discovery §Choosing depth) or materially changes an approved N2 design (Discovery §8), the
   work does not resume yet: write the decision into the spec
   (create it if none exists), run Discovery §7 on that text (N2 review, or the exception §7
   records) and the user's approval, then return to Plan to update and approve the affected task
   cards. In an existing project the user may approve a downgrade, which waives only the N2
   review: the spec and the affected task cards are still updated and approved. Greenfield is
   always N2.
```

**A DOMAIN SKILL gap is a different thing and follows a different path:** the member flags it
(`DONE_WITH_CONCERNS`), execution does **not** stop, and the coordinator accumulates the gaps for a
single proposal at closeout (§4). One is a user decision and stops the workstream; the other is
catalog maintenance and never becomes a per-task gate. A contradicted rule of an existing skill is
neither: it follows the update path in §3 ("A diff that contradicts a domain skill"), not a gap.

## 1. Self-sufficient briefing (by file when the scripts exist; by pasting otherwise)

The member (teammate/subagent) **never reads the plan file** — this avoids context pollution and keeps the focus. The coordinator is who delivers the context, through one of these two channels:

- **By FILE (preferred, when the script exists **and** a compatible persistent Markdown plan exists):** run `task-brief <plan> <N>` — it extracts Task N + the Global Constraints into the safe handoff dir (gitignored in the consumer; temp in source mode), and the briefing points to THAT file. The report goes to the same directory and the chat reply stays at **≤15 lines**. For review, `review-package --working-tree` includes staged, unstaged, and untracked. The `<base-sha> <HEAD>` range is final-only. The principle "context is built, never inherited" holds.
- **By pasting (fallback, no script or no persistent plan):** the coordinator extracts the **full text** of the task from the native plan/execution record and pastes it into the member's prompt. Do not create a consumer file just to satisfy the helper.

**Check the task's Ready (DoR) before dispatching it.** The Ready checklist in the plan's task block
(`pelizzai-plan` → `templates/plan.md`) is the coordinator's gate. A missing item is the coordinator's to close, never the implementer's — dispatching with the hole
only moves the guess to someone with less context. A mechanical gap (a path, a command, a skill)
goes back to the plan and is amended; a decision gap (a behavior, a scope, an acceptance) becomes
a `pelizzai-interview` question (§0).

Each task's briefing includes:

```text
- Full text of the task (from the file brief, or pasted from the plan, with exact values to use
  verbatim) — including the Global Constraints from the plan header.
- Applicable domain skills from the catalog (pasted, or their key points) — the member does not
  inherit your context. In doubt whether a catalog domain skill applies to the task, include it:
  the cost of including is lower than the cost of ignoring a project rule. If the task's surface
  touches a stack with NO domain skill covering it, the member applies what they have and FLAGS
  the gap in the return (`DONE_WITH_CONCERNS`); they never create a skill mid-task.
- Cross-cutting skills in `overlays:` in the state (frontend, security, documentation, etc.), with
  the gates each one requires. Propagate them to the implementer **and reviewers**; naming them is
  not enough.
- The necessary conventions and contracts (paths, interfaces, decisions already made).
- Give the task card verbatim to the executor and the task reviewer: paste it, or hand over the
  `task-brief` file that holds it unchanged. For a legacy plan whose
  task cites spec sections without the text, paste the cited text into both briefs. Keep each
  scenario ID (or its title when no ID exists), qualified with its spec path or record name (with no spec, the ratified request), on its proof (test name/comment, or a pointer to an existing test or static artifact).
- The **Active rules** of `pelizzai/data/learnings.md`, PASTED (the short section; never the
  Incident log). They are what this project already paid to learn, and the member has no other way
  to reach them — a rule the coordinator read but did not paste never reaches the code. Empty
  section, or source mode: say so explicitly, so nobody assumes coverage that is not there.
- Global layer: apply `pelizzai-preferences` (language, secrets, .env, production quality) and
  reason deliberately; on conflict, the DOMAIN SKILLS pasted into this briefing and
  the project rules PREVAIL over preferences/reasoning.
- Test/validation strategy chosen by the matrix in §2, WITH THE COMMAND SCOPED to the paths this
  task touches, and the explicit line that the full suite is not this task's job — except when it is
  the task's scope or the plan's test command (no per-file selection), in which case the briefing
  says which case applies. For external APIs, ground it in Context7
  for the observed version; current official documentation is the fallback, never memory.
- For a behavioral task, its Given/When/Then scenarios (they ride in the task text) as the source
  of the RED tests under TDD/regression (otherwise the strategy's proof, DoD item 1). For every task, behavioral or not, the
  Definition of Done (§3) pasted — so the member works to the bar the
  reviewer applies, including running the project's CI static checks on the files the task
  touched and reporting each command with its exit code.
- Reasoning: when the task involves uncertainty, a decision, or a diagnosis, the suggested
  dominant technique (decomposition, RCA, comparison, verification —
  see the skill's matrix); omit it for a mechanical task with a clear contract — do not impose a
  technique without a trigger.
- The task review shape: ONE independent dispatch with both verdicts (§3); the truly blind spec
  lens runs on the final range, not per task.
- The expected return format and status (see below), including the mandatory field
  `Deviations from plan:` (or `none`).
- Operational deviation test (canonical phrase, in the briefing TEXT):
  "if the decision is not written in the plan or the spec, it is not approved — present it before implementing".
  A technical, scope, or approach decision that emerges during implementation and is not in the
  plan/spec interrupts the task: the member NAMES the gap and returns `NEEDS_CONTEXT` **with 2–3
  options and the recommended one** (one-line why); it is never filled in silently nor returned
  as an open question without options. The coordinator is who takes the gap to the human, via
  `pelizzai-interview` in gap mode (§0) — the member does not talk to the user.
- Escalation safe-conduct (canonical phrase, in the briefing TEXT): "It is always OK to stop and
  say 'this is too hard for me'. Bad work is worse than no work. You will not be penalized for
  escalating (report BLOCKED)."
```

Answer the member's questions **before** the work starts; re-dispatch if context is missing.

## 2. Choosing the strategy by artifact

Do not force TDD where no observable executable behavior exists. The briefing declares **one
primary strategy** and the expected evidence; mixed tasks may combine lines. The strategy per
task is the plan's choice (`pelizzai-plan` → "Strategy per task"); the minimum evidence for each
row is `pelizzai-verify` → "Proof by effect" — this table only maps the artifact to the strategy:

| Artifact / intent | Primary strategy |
| --- | --- |
| New executable behavior or reproducible bug | **TDD** (`pelizzai-tdd`) |
| Refactor or legacy without a safe contract | **Characterization** |
| Config, schema, migration, script, build, or integration | **Validate** |
| UI, layout, responsive states, or visual interaction | **Visual + functional** (functional test when useful + the app running via `pelizzai-interface`) |
| Docs, Markdown, prompts, policies, or static artifact | **Static/scenario** — never a fictitious test just to say "TDD" |

TDD is the primary strategy when the skill's suitability gate passes; being able to write just any
test is not enough. For deletions and purely mechanical changes, use the regression suite +
proportional static checks. The member tests/validates, self-reviews, and **does not commit**.

### Scope during a task, whole suite at the end

A task proves the files it touched. Scoping is not proving less — the evidence the row above demands
is unchanged; what changes is that a member neither pays for nor gets blocked by a red in a module
it never opened. The briefing must say so, because "run the tests" resolves to the whole suite by
default in most repositories:

```text
Tests to run: <the command scoped to the touched paths>
Full suite: NOT in this task — the coordinator runs it at the end.
            (or: it IS this task's scope / the plan's test command, because the project has no
            per-file selection — state which)
```

**The full suite runs once, before the final review**, and is neither optional nor delegable: it is
the only run positioned to catch an interaction the per-task scopes could not see, and nobody
holding one task's context reads a cross-task regression correctly. Two exceptions, named in the
briefing when they apply: a task whose subject is itself cross-cutting (shared type, global config,
migration) has no touched-files scope and runs the suite; and a module already red is declared as
such, or the member reports someone else's failure as its own.

The same position holds the **startup proof**: when the delivery runs as a service or stack
(containers included) and the diff touched a runnable surface — or initialization, migration,
index, schema, runtime configuration, or a dependency — the coordinator brings the affected
stack back up and observes it healthy — healthcheck, readiness, or the startup log — before the
final review. `pelizzai-verify` → "Proof by effect" (service starts) owns what counts
as healthy and when the bring-up must invalidate caches (build-time inputs like
Dockerfile/`.env`/dependencies → recreate without cache). The suite proves units; only the
running process proves the boot.

A red in the final run is not the last member's fault by default — find which task introduced it
(`git bisect` over the task commits) before dispatching a fix.

## 3. Task review: one independent reviewer, both verdicts

Every task passes through the **spec** and **quality/evidence** rubrics, in this order, applied by
**ONE independent reviewer in ONE dispatch** — in any lane, including bounded. There is no profile
to pick and no downgrade to ratify. The reviewer's independence comes from **fabricated context**:
it receives the task contract, the diff, the domain skills, and the author's report — never the
session history. The briefing (`pelizzai-review` → `references/task-reviewer.md`) places the spec
rubric BEFORE the report and instructs the reviewer to form the spec verdict reading code against
contract first. The truly BLIND spec lens belongs to the FINAL range, in its own dispatch — that
is where a requirement that fell between tasks becomes visible (issue #49 holds the cost analysis
that moved it there).

Proportionality: what varies with risk is the **depth** of each rubric — how much gets
investigated and how many checks get run — never the existence of the review or who reviews
(always an independent reviewer, never the coordinator grading its own delivery).

```text
(0) Material: generate `review-package --working-tree`; the same package covers staged, unstaged,
    and untracked. Do not use a range before the task is committed.
(1) ONE dispatch, TWO verdicts, in order:
    (a) Spec rubric — formed BEFORE the report section: the reviewer compares the real
        implementation vs the requirements LINE BY LINE, hunting for omissions, extras (scope
        beyond what was asked), and misunderstandings, with the area's domain skills as part of
        the contract.
    (b) Quality / evidence rubric — receives the author's report and VERIFIES the claims — tests
        run? FRESH proof? deviations declared? — on top of readability, design, reuse, and
        security. It does not blindly trust the report: it actually re-runs the task's applicable
        focused tests and the other checks applicable to the artifact (static analysis, build, lint, type check)
        and pastes output + exit code. From the report it takes only the RED and the `kills:` line,
        which the reviewer may re-check but need not reproduce; green is its own run. An inferred "tests pass" does
        NOT count as approved; a check that did not run = UNVERIFIED, never ✅.
```

The reviewer always re-runs the task's APPLICABLE focused tests — "run the check yourself" in
`task-reviewer.md` — scoped to the task. The whole suite only when it IS the task's scope (a
cross-cutting task, §2) or the plan's command is the whole suite because the project has no
per-file selection; outside a task whose scope is the suite, never the whole suite when a narrower
selection exists (§2 owns the suite's single
position in the cycle). A task with no applicable automated test (CSS, docs, a local config with no test in scope) gets the
planned visual/static proof and the other checks, with no forced test run. The author's pasted output is never evidence of green: a run made before a later edit
would otherwise pass review (`pelizzai-team` evidence gate, `pelizzai-verify`).
Warnings or other noise in the reported test output are findings — test output should be pristine.

Approval requires **both** verdicts: spec ✅ **and** quality ✅ — a report missing either verdict
is incomplete, never approved. Conflict between the verdicts (or with the coordinator's own
knowledge) → the coordinator decides with their OWN evidence or escalates; the author's narrative
never arbitrates. "⚠️ not verifiable" items require the coordinator's assessment against the plan
before marking them complete.

### A diff that contradicts a domain skill

When the reviewer's finding cites a rule of a domain skill that the diff contradicts, the
coordinator does not rewrite the skill alone and does not drop the finding. If the task is right
and the rule is stale, the skill update is a proposal to the user. When it is not evident whether
the code or the rule is right, that is a decision gap: ask the user (`pelizzai-interview`).

```text
1. Show the user the skill diff (the rule, its origin marker, and the proposed change) and ask
   for approval.
2. Approved → run the independent fact check on the edited blocks (`pelizzai-skill-lab` →
   `references/domain-skill-maintenance.md` "Lifecycle"), dispatched with the task reviewer's
   model and effort from the `role-models` map (§8). The approved, checked skill edit travels in
   the task's commit, with the catalog entry and, when maintenance is armed, the ledger row
   (consumer; source mode: the native execution record).
3. Declined → the task's code or the skill stays as the user decides, and the divergence is
   recorded under `## Pending divergences` in the ledger (consumer with maintenance armed;
   otherwise, and in source mode, in the task record).
```

If instead the diff is wrong and the rule holds, it is an ordinary review finding to fix.

### Definition of Done (per task)

A task is done when all five hold. The reviewer checks items 1–4; item 5 is its own two verdicts.
A missing item makes Verdict 2 `No` or `With fixes` — otherwise "done" is the author's feeling,
not something a second reader can verify.

```text
1. Scenarios: every Given/When/Then scenario of the task, or cited in its Coverage, has the proof its strategy in §2 demands,
   and that proof passes. A scenario under TDD/regression has a test whose RED was observed with a
   `kills:` line (the record `pelizzai-tdd` §1 defines) and which is now green. A visual or static
   scenario uses the proof its §2 row demands (minimum evidence: `pelizzai-verify` → Proof by effect), as recorded in the plan: a RED is not
   fabricated for CSS or docs. A task with no scenario of its own or in its Coverage (config, docs,
   style) skips this item and keeps the evidence its row in §2 demands.
2. Static checks: the project's own CI static checks — lint, format, typecheck, whichever the CI
   actually runs — pass on the files the task touched. Discover them from the project's CI config,
   `pelizzai/profile.md`, or `pelizzai/data/verification-standard.md`; in source mode, from the
   repo's real scripts. A check the CI does not run is not invented here.
3. NFRs: each NFR the card covers was verified by its named method, with the evidence recorded.
4. Cleanliness: no new TODO, debug output, or dead code in the diff.
5. Review: the task review returned both verdicts approved.
```

Pipeline anti-corruption (full rules in `pelizzai-review`): do not instruct the reviewer on what NOT to flag nor pre-classify severity; a finding caused by the plan itself goes up to the human; Minors accumulate in a ledger triaged at the final review; the final review's findings are fixed by ONE single fixer.

## 4. Member status

The member reports one of these statuses:

| Status               | Meaning                                         | Coordinator's conduct                                          |
| -------------------- | ----------------------------------------------- | -------------------------------------------------------------- |
| `DONE`               | Work complete                                   | Proceed to the review                                          |
| `DONE_WITH_CONCERNS` | Complete, but with caveats                      | Read the caveats before proceeding; a domain skill gap goes to the record and is accumulated for the adoption-driven axis at closeout (it does not become a per-task gate) |
| `NEEDS_CONTEXT`      | Missing information **or** a named material gap | Context you have (it is in the plan/spec): provide it and re-dispatch. Material gap (user decision): consolidate it and take it to the human via `pelizzai-interview` before the workstream continues — consolidating is not deciding (§0) |
| `BLOCKED`            | Cannot finish                                   | Assess: give context → change the approach/split the task → escalate to the human (model and effort come from the ratified role map — see §8) |

Every task report — in any status — includes the mandatory field **`Deviations from plan:`**
(or `none`): technical, scope, or approach decisions that departed from what the plan/spec wrote,
with the rationale for each one. The coordinator **checks that field before accepting `DONE`**: an
unratified material deviation does not become complete — by the operational deviation test, it goes
back to the user via `pelizzai-interview` (gap mode, §0) before the review, is never absorbed
silently, and is never ratified by the coordinator themselves.

Never ignore an escalation nor re-dispatch without changing anything.

## 5. Review-loop circuit breaker

Five rounds in three regimes. The regime matters more than the count: a loop that only counts higher
never changes what it is doing.

```text
Rounds 1-3  SAME implementer, same approach. Ordinary correction, nothing escalates.
Round 4     FRESH implementer, approach MUST change — dispatched WITHOUT the loop's history,
            which after three rejections is arguing with itself. State what was tried and
            rejected. Recommend a more capable model here and wait: per §8 the bill is the
            user's. A "no" costs nothing; round 4 runs either way.
Round 5     Last attempt, with whatever was ratified.
At the cap  The BREAKER adjudicates — the human is not the next step.
```

**The breaker** judges the disagreement instead of continuing it, because after five rounds the
likeliest reading is that both sides are right about different things. It receives the task, the
diff, and each rejection in order — **never** the loop's conversation — and returns one of:

```text
IMPLEMENTER_RIGHT  the rejection does not hold. Accept the work; record the concern as an
                   observation. A reviewer is a subagent and can be wrong. A Critical is not
                   dropped by this verdict: its discard goes to the user (`pelizzai-review` →
                   "Acting on the feedback").
REVIEWER_RIGHT     the defect is real. Name it in ONE sentence the implementer can act on; if
                   that sentence cannot be written, this is not the verdict.
BOTH_PARTIAL       they answer different questions. Name both, and which one the task is for.
UNDERSPECIFIED     neither can be right: the plan/spec does not decide it. Ends the loop and goes
                   to the human — and reaching it early is a win, not a failure.
```

A verdict is not an approval to ship: `IMPLEMENTER_RIGHT` returns to normal close-out, everything
else buys one bounded fix or escalates.

```text
- Limit: 5 fix→re-review rounds PER TASK — the task review is one dispatch, so the two verdicts
  share a single counter. The re-review is SCOPED to the fix's diff (reviewed as
  new code), each rejection's subject, and siblings of the fixed pattern; it is not a fresh hunt
  over the whole task.
- The same issue rejected 2x → do not spend rounds 2 and 3 repeating it: jump to the round-4
  regime (fresh implementer, changed approach) on the 2nd.
- Structural rejection ("the approach is fundamentally wrong") → straight to the breaker; rounds
  do not fix a wrong approach.
- The count is written, not remembered: every fix round updates `review-rounds:` in the cursor
  (consumer `## Progress`; the native execution record in source mode), e.g. `review-rounds: T3=2`,
  BEFORE the re-review is dispatched. The breaker reads the count from there — after a compaction
  memory is not a source. A resume with no field reads as zero rounds only when the record shows
  no fix was made; otherwise rebuild the count from the record and reports and write it before
  dispatching, and if it cannot be rebuilt, ask the user.
- On a fix round the coordinator sends the reviewer the fix delta SEPARATELY, in the re-review
  slot, and the same reviewer re-reviews (`pelizzai-review` → "Re-review of a fix"). A Critical
  leaves the findings only by a confirmed fix or the user's answer, never by round attrition.
- Resets (do not give up too early): zero the counter on full approval (both verdicts ✅) and
  when starting a new task — a loop in Task N does not affect N+1; clear the task's
  `review-rounds:` entry with it.
- Does NOT count as a cycle (avoids false positives): BLOCKED (it is already an escalation, never
  a tally); DONE_WITH_CONCERNS whose caveats are observations and the review passes; an
  implementer who CONTESTS the rejection ("the reviewer says X is missing, but it is on line Y")
  → treat it as NEEDS_CONTEXT and reconfirm with the reviewer (reviewers are subagents and make
  mistakes). A reconfirmation that would drop a Critical does not drop it: the discard goes to
  the user (`pelizzai-review` → "Acting on the feedback").
- On reaching the cap: dispatch the BREAKER first — the human is not the next step, the
  adjudication is. `IMPLEMENTER_RIGHT` closes the task normally (a Critical's discard still goes to the user). `REVIEWER_RIGHT` or
  `BOTH_PARTIAL` buys ONE bounded fix against the named sentence, and that fix does not reopen
  the counter: if it fails, escalate.
- On escalating (the breaker returned `UNDERSPECIFIED`, or the bounded fix failed): stop
  dispatching; write `phase: blocked` in the consumer state or native
  execution record. In the consumer, log the blockage in `## Progress` → `pending` (task, stage,
  number of failed rounds, the distinct rejection reasons
  IN ORDER, the fixes attempted, the pattern — independent issues / same recurring issue /
  structural conflict — and the breaker's verdict); this is a local cursor write, never a commit (the cursor is git-ignored; source mode has no cursor file); escalate to the
  human with an ACTIONABLE message (what was done + each reason + fixes + pattern + verdict + options:
  clarify the spec via pelizzai-plan / split the task / revise the plan);
  leave the working tree INTACT (never git reset --hard). If the human says to continue,
  re-dispatch reusing the WIP — do not restart from scratch.
```

## 6. Commit as a gate

```text
- The member does NOT commit. The work stays in the working tree until BOTH lenses pass.
- Only after spec ✅ and quality ✅ (with fixes applied) does the COORDINATOR consolidate.
- Follow `pelizzai-verify`'s proof-before-commit boundary (it owns the contract: the proof's own
  exit code, a separate tool call for the commit, never chained, a running background job is
  pending).
- The coordinator stages the task's exact paths only — plus, in the first commit of a new task
  branch, the `pelizzai/data/history/` file stamped by the previous delivery's reconciliation;
  the git-ignored cursor is never staged; inspects
  `git diff --cached` and never uses `git add -A`.
- To allow safe reuse of the review in a single-task bounded delivery, require that no
  unstaged/untracked content of the task remains, capture `reviewed-tree = git write-tree` before
  the commit, and compare it afterward with `git rev-parse HEAD^{tree}`. Divergence invalidates
  the reuse.
- Granular: one DEFINITIVE commit per task. In the consumer, the cursor advances as a local file
  write that no commit carries; in source mode, the native execution record advances with no file.
  History is kept.
- Squash-final: one WORK commit per task (`wip(<slug>): <task>`) — never accumulate the entire
  working tree without a commit until the end (a crash would lose everything). After the tasks and
  overlays, `pelizzai-execute` consolidates the WIPs into a single commit **before** the
  final review and `validated-head`. `pelizzai-finish` does not rewrite history. In the
  consumer the cursor advances locally and no WIP carries it; in source mode there is no cursor file.
```

## 7. Advancing the cursor

In the consumer, once the task's commit has succeeded (on failure the task stays pending and the
cursor does not move) update `pelizzai/data/state.md` (in `## Progress`, append
**one line** `T<n> ✅ <sha|date> — <note ≤1 line>` — a long report goes to
`pelizzai/data/reports/` with only the link —, adjust `next` and `pending`, keep `phase: exec`).
The cursor is local and git-ignored (see [state-cursor.md](state-cursor.md)): a plain file write
outside the task's stage — the definitive commit (granular) or wip (squash-final) carries only the
task's exact paths, and **there is no metadata-only commit to start the task**. On concluding the
plan and sealing the content, `pelizzai-finish` seals `phase: delivered` in the cursor and makes the
single metadata-only closure commit, which carries the `data/history/` file the migration of the
task's intact block produced (plus any ratified knowledge files) — the cursor returns to template
size and `done` is observed afterward.

In source mode, advance the native execution record after the commit and do not create
state/closure.

## 8. Model and effort per role

Harness policy — **model and effort are asked per dispatched role, ratified at the setup gate,
and never switched silently**. The orchestrator is the session itself, and the harness cannot
switch the session's model: for it, the harness only recommends the session's tier at the highest effort. Every dispatched role is a
question at setup-gate step 4 (one per turn, only for roles this task dispatches; in inline mode
the implementer is the session and is not asked). When every dispatched role has a saved
`role-models-default`, the setup gate's compact confirmation line names each role's model/effort and
the user's confirmation of that line is the per-role ratification — `role-models-default` alone
never is; a role without a default is asked individually as above (the line and the contract:
[setup-gate.md](setup-gate.md) → "Saved defaults"). The roles, with the recommendation each starts from:

```text
implementer          the session's tier, or a mid tier when the tasks are mechanical against a
                     ratified plan; effort by the task's risk.
task reviewer        the session's tier at the highest effort the platform allows.
final reviewer       the session's tier at the highest effort the platform allows — the final
                     blind review, the final validation dispatches, and the per-task loop
                     breaker (§5); the breaker never runs below the ratified task reviewer.
research /           the weight of the question: a mid tier for bounded lookups, the session's
exploration          tier when the answer feeds a decision.
diagnosis            the session's tier at high effort — a wrong root cause misleads the fix.
```

Roles that **judge** (reviewers, the breaker, final validation) are recommended the session's
tier at the highest effort, and the question says why (the `final-reviewer` question also says it
arbitrates the per-task loops, §5): plans and reviews concentrate the
judgment, and a weaker reviewer or orchestrator is what ships planted defects. The user may
choose lower; when they do, the question has stated the risk in one line and the ratified choice
is honored — lowering is capacity the user owns, and a lowered review is never the harness's
own initiative. Each question offers the real options the platform can select, with the
recommended one and a one-line why.

Persist the answers as a per-role map — `role-models` in the state (consumer) or in the native
execution record (source mode) — one line per role, `<model>/<effort>` (`n/a` for a role this
task does not dispatch). On the light tracks without a setup gate (tweak, bug, spike), a route
that will dispatch a subagent carries its model and effort inside the compact confirm line, with
no extra stop, and the answer is recorded in the same map; an inline implementation needs nothing
more, except on the bug track, whose closeout always dispatches an independent reviewer, so its
line always carries `reviewer: <model>/<effort>`. A dispatch outside both the setup gate and a
compact confirm — discovery research or spec review, a standalone `pelizzai-subagents`
delegation, a tweak promoted to independent review — asks its model and effort in one line,
with the recommendation, before dispatching, and records the answer the same way.

Specify model and effort explicitly on EVERY dispatch, taking them from the persisted map and
never from memory of the gate: after a resumption the record is what was ratified. A `pending` or
missing role means it was never ratified — reopen that role's question instead of defaulting.
The same holds when the answer cannot be honored: if the ratified model is unavailable, or the
round-4 escalation of §5 wants more capability, stop and ask — recommend and wait, never switch
silently.

**Record of what ran.** Every dispatch records `requested: <model>/<effort>` for its role in the
same record, appended to the task's progress line like the §9 timing. Dispatches with no task line — research,
diagnosis, the final review — record on the progress line of the step they serve (for the final
review, the final-review line of the record); before any task record exists, as with discovery
research, in the native record or the History entry of that phase. When the platform's return
identifies the model actually used, also record `confirmed: <model>`; otherwise record
`requested, unconfirmed`. Never write `confirmed` without that evidence. If the platform cannot
select model or effort for a role (see `capabilities.md`), say so once and record it; do not
simulate the capability.

The harness elevates the reasoning of **any** model: the right technique, a verifiable protocol,
and fresh evidence do not depend on the model's capability. Proportionality still applies to the
depth of the process (interview, discovery, TDD, overlays) — and it is **never lowered to
compensate for a smaller model**: a mid-tier executor demands an intact process, not a shallower
one, and the review is exactly the net under it.

Escalating capability is always **recommend and ratify** — the bill is the user's, never an
automatic swap. The two places it happens: round 4 of the fix loop (§5), and a BLOCKED whose
context, tooling, and decomposition were already fixed. The coordinator records concerns, does
not feign certainty.

## 9. Phase timing (lightweight instrumentation)

Stamp wall-clock timings as the cycle advances, so slowness is measurable instead of anecdotal:
per task, note the elapsed time of the implementation, of the review, and of the fix rounds,
appended to the SAME progress line the cursor already writes (`## Progress` in the consumer state;
the native execution record in source mode) — e.g.
`T3 ✅ <sha> — <note> [timing: impl 14m · review 9m · fix-rounds 1 (7m)]` — the task review is one
dispatch, so it is one duration (the final range, with its own dispatches, may log
`final-review spec 6m · quality 9m`). It is a suffix of the existing line, not a second one — the
one-line-per-task Progress hygiene still holds. No new file and no commit of its own: the timing
travels with the record that already exists, under the same rules. The final report aggregates the
totals per phase — that aggregate is what proves, or refutes, where the delivery's time went.
