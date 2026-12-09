---
name: pelizzai-router
description: "Use for any request that inspects or changes a project — a bug, a feature, a tweak, a question about the code. Picks the head skill and overlays and presents the route for the user to ratify before any mutating work. Also use for each new request later in the same session, even after a finished task or an unrelated earlier route. Conceptual questions with no project context skip it."
---

# PelizzAI Router

<SUBAGENT-STOP>
If you received a closed briefing, do not route again: open no gates, follow the briefing, and escalate to the coordinator whatever requires a decision (rule owner: `pelizzai-core` SUBAGENT-STOP).
</SUBAGENT-STOP>

## Purpose

Produce the smallest route that solves the task safely, as a **lookup**, not a deliberation: read the
request, find its row, recommend the route, wait for the user, invoke one head skill. The router
decides the **lifecycle**; the head skill decides the heuristics within it.

**Announce**, in the conversation's language: that you are using the PelizzAI Router skill to classify the task and propose the route.

**Every new request is routed again, in any turn.** Each request that inspects or changes the project gets its own route before its first write, including after a task was finished in the same session, after a read-only answer, or when it is unrelated to the previous one; skipping the router is how later turns mutate the product without a ratified route. The previous route's ratification covered that request's scope only and does not carry over. A small correction to the work in progress is the same task, not a new request: a new goal, scope, or surface is a new request, while adjusting what was just delivered for the same goal is not. The tasks of an approved plan
under `pelizzai-execute` are that same request, and resuming the same task in a later session keeps
its ratified route.

## 1. Effect

| Effect | The request… | Rule |
| --- | --- | --- |
| `read-only` | explains, analyzes, maps, reviews, or diagnoses without changing state | May inspect; never creates or edits state, catalog, profile, branches, or files. |
| `write-local` | changes code, files, configuration, or a versionable artifact | `pelizzai-isolate` before the first persistent write — state, spec, plan, or code. |
| `external` | pushes, opens a PR, deploys, messages, spends, grants, deletes, touches production | Authority, target, reversibility, and confirmation at the action's own gate. |

A task may start read-only and turn write-local when the user asks for the fix: reclassify **before**
the first mutation. Effect, not size, decides whether the kickoff gate stops.

## 2. Head skill (one row per request)

| The request says… | Track | Head skill | What follows the head skill |
| --- | --- | --- | --- |
| broken, error, failure, "it doesn't work", "stop guessing" | `bug` | `pelizzai-diagnose` | compact confirm → oracle → fix → `pelizzai-verify` → `pelizzai-finish` |
| a local change with no new rule, contract, or surface (text, label, color, a field on an existing screen, an obvious config, a behavior-preserving local refactor) | `tweak` | `pelizzai-quick-fix` | compact confirm → change + proof → `pelizzai-verify` → `pelizzai-finish` |
| "can we…", "is it viable…", answered cheaper by a throwaway probe than by debate | `spike` | `pelizzai-experiment` | compact confirm → probe → verdict → the real work re-enters here |
| review of a diff, working tree, branch, or PR | `review` | `pelizzai-review` | verdict; no state |
| codebase-wide review of architecture, debt, or seams | `review` | `pelizzai-architecture` | findings; no state |
| a Git conflict in progress | — | `pelizzai-merge-recovery` | resolution → the interrupted flow resumes |
| the record and Git disagree | — | `pelizzai-resume` | reconciliation → the interrupted flow resumes |
| a new product, system, service, or MVP — **even with the stack chosen** | `exploratory` | `pelizzai-discovery` | interview → spec → stress → approval → plan → stress → approval → setup → `pelizzai-execute` |
| a feature/refactor/infra whose design is approved and whose plan exists | plan's lane | `pelizzai-execute` | post-plan setup gate → tasks → final validation → `pelizzai-finish` |
| a feature/refactor/infra whose design is approved but has no plan, **or** a `bounded`/`standard` one with no separate design yet (the lanes table below sends both to the plan; the sentence below this table adds the spec-or-waiver requirement) | see lanes | `pelizzai-plan` | plan → stress when the lane asks → setup → `pelizzai-execute` |
| stress an existing design or plan; "interview me"; a flagged material gap | — | `pelizzai-interview` | one decision per turn → back to the phase that raised it |
| "bootstrap", "reinitialize", or an accepted bootstrap proposal | — | `pelizzai-onboard` | catalog + profile + domain skills → the original request |

When two rows fit, ask **one** question in plain language. A `standard` or `exploratory` route to `pelizzai-plan` still needs an approved spec or the user's recorded waiver (`pelizzai-plan` → Preconditions); a waiver exists only at N1, so an N2 risk signal needs the spec, or a user-approved downgrade to N1 before any waiver (Discovery §Choosing depth); without an approved spec or a recorded waiver, it goes through `pelizzai-discovery` first. `bounded` needs neither, except
that an N2 risk signal on a `bounded` route (a new public contract, say) is shown at kickoff and
the user chooses: the N2 spec through `pelizzai-discovery` (the lane becomes `standard`), or keep `bounded` with the downgrade
recorded (existing projects only; greenfield is always N2). Lines and files are signals of growth, never
the criterion: a public surface, a new rule, or an open design decision is what promotes a tweak.

### Lanes for feature, refactor, and infra

| Lane | Predicate | Depth |
| --- | --- | --- |
| `bounded` | one cohesive behavior, clear acceptance, low risk, no architectural decision | `pelizzai-plan` in compact mode; no discovery forced |
| `standard` | medium risk or a few parts/contracts, solution and acceptance clear | `pelizzai-plan` once a spec or waiver exists (see the sentence under the table above); a compact discovery also when a real trade-off remains |
| `exploratory` | high uncertainty, or high risk that demands design mitigation; architecture or coupled decisions | full `pelizzai-discovery` + proportional stress → plan |

Greenfield is always `exploratory`: the stack removes technical uncertainty and decides nothing about
users, flows, states, policies, UX, data, or acceptance. Each artifact of that chain is skipped only by
the user's explicit waiver, recorded in the plan header.

### Before the row: bootstrap, state, source mode

- **Consumer without `pelizzai/domain-skills.md`** (first interaction, or the user typed `bootstrap`):
  propose the bootstrap through `pelizzai-onboard` as the first thing in the turn, even in `read-only`,
  and wait. "No" or "later" returns the request to its row without creating anything; "yes" makes the
  effect `write-local`. A purely conceptual question never triggers it. The modes and the
  situation table live in `pelizzai-onboard` §Choosing the mode.
- **`pelizzai/data/state.md` exists**: read it without writing. `slug: <none>` or `phase: done` → no
  active task. `phase: blocked` → present the blocker first. `phase: delivered` → reconcile the previous
  delivery (`pelizzai-execute/references/delivery-seal.md`) before classifying. An active task that matches the
  request → validate against Git and resume without re-asking ratified decisions; one that does not →
  report the conflict and decide with the user. A divergence that risks work → `pelizzai-resume`.
- **Consumer with `collaboration-mode: team` in `pelizzai/profile.md`** (skipped completely when
  `solo`/absent or in source mode): once the request's effect is mutating, before choosing the
  row, read the board (`git fetch` + remote refs under `pelizzai/data/tasks/`) per
  [team-record.md](../pelizzai-continuity/references/team-record.md), show the active tasks (slug,
  owner, branch, goal), and — only when active tasks exist — ask one short question: does the
  request match one of them (continue it, or pick it up via its handoff or wait for one)? The
  exact-slug double-claim warning runs later, in `pelizzai-isolate`.
  An explicit board query ("board", "who is working on what", "active tasks") also refreshes the remote
  refs and reports the board directly, without creating task state or a branch. Other read-only
  requests skip the lookup.
- **Source repo** (sentinel `scripts/pelizzai-source-repo.txt`, the sole criterion): no consumer runtime,
  no `pelizzai/` files, no bootstrap; the cursor is the platform's native execution record.

## 3. Overlays by signal

| Signal in the request or the diff | Overlay |
| --- | --- |
| screen, component, CSS, layout, UX, accessibility | `pelizzai-interface`, from design through visual QA |
| any sensitive surface in `pelizzai-security` §When (auth, external input, queries, secrets/PII, uploads, network/URLs, dependencies, integrity, logging, failure handling) | `pelizzai-security` before final validation |
| project-specific patterns | domain skills from `pelizzai/domain-skills.md` (source repo: its own rules) |
| human documentation in scope | `pelizzai-docs` before final validation |

`pelizzai-preferences` is the behavior floor of every non-trivial task, not an overlay to choose.
Overlays propagate to the plan, the task brief, the review, and Verification.

## 4. Proposal analysis (mutating, non-trivial)

Before the kickoff gate, when a mutating request still has an open scope, UX, architecture, security,
or data reading, run [references/proposal-stress.md](references/proposal-stress.md): ≤6 bullets of
material assumptions, gaps, risks, and alternatives. It feeds the **Discovery** line of the gate; each
gap that belongs to the user is later closed by `pelizzai-interview`, one question at a time. In
`read-only` and in a tweak, bug, or spike with a stated contract it collapses to nothing; in `bounded` to one
line ("no material gaps; stated contract: …"); in greenfield it never collapses. Under a closed briefing
(see `pelizzai-core` SUBAGENT-STOP), skip it and escalate open decisions to the coordinator.

## 5. Kickoff gate

Every mutating route that will produce a plan or a spec stops here — `bounded` included.
Three routes do not: a **tweak**, a **bug**, or a **spike** (a feasibility question whose probe is
throwaway) whose goal and acceptance the user already stated — for a spike, the question is the
goal — hands off directly, and the head skill's one-line compact confirm (branch, base, isolation,
mode, commits or probe timebox and destination, and, when a subagent is dispatched, its
model/effort — all named, one "ok") **is** the kickoff of that
track — one stop before the first write, never two. A tweak, bug, or spike whose contract is still
open, or that the proposal analysis promotes, stops here like the others. `read-only` review, analysis, or explanation informs the route and proceeds. The router
is the sole issuer of this block; the head skill is the sole issuer of the compact confirm and, after its
"ok", the sole owner of the marker `kickoff: ratified <YYYY-MM-DD>` in that track (consumer state, or the
native execution record in source mode), written BEFORE the first product write — without it the writegate
(Rule B) blocks the write and resumption does not recognize the gate.

```text
**Kickoff gate — proposed route:**
- Understanding: <X> as a <feature|tweak|bug|refactor|spike>
- Lane: <bounded|standard|exploratory|—> — <one-line justification>
- Spec depth, when a spec is in scope or a `bounded` route has an N2 signal: <N1|N2> — <observed risk signal per Discovery §Choosing depth>
- Head + overlays: <head skill> + <overlays or "none">
- Discovery: <"no material gaps" | numbered gaps → compact | full pelizzai-discovery | focused pelizzai-interview>
- Artifacts: <spec/plan/ADR expected | "none beyond the native plan">; greenfield with a missing catalog or a new stack also lists "stack domain skills (proposed at the design edge)"

Recommendation: accept this route because <reason>.
Single question: May I proceed with this route? (yes or adjust)
```

Use `pelizzai-interview` §How to ask: Codex numbered chat options and end of turn; Claude Code's
blocking selector when available. Translate the gate example above into the conversation's language;
keep skill names and mode identifiers unchanged.
**Silence is not a yes**: without the affirmative answer, hold the turn — no
branch, no file, no head skill. The user may adjust lane, discovery, artifacts, or overlays; a
claimed prior approval that the transcript cannot show re-opens this gate rather than skipping it.
When the user seems non-technical or the intent admits two material readings, the first line
re-presents the understanding in plain words and `audience: layperson` is recorded.

Setup stays out of this block. Compute the recommendation silently — `isolation: branch`,
`execution-mode: inline` for tweak, bug, spike, and `bounded`, plus `commit-strategy: granular` for all
but the spike (a throwaway probe commits nothing; anything absorbed goes through the normal implementation cycle); a worktree and
subagents/team only for truly independent fronts, `squash-final` only when the intermediate history has
no value; a value ratified in `pelizzai/profile.md` §Ratified execution defaults replaces the default —
and hand it over: the tweak/bug/spike head skill emits the **one-line compact confirm**; tracks with a plan
ratify at the **post-plan setup gate** of `pelizzai-execute`, after its capability check filters modes. The router
never applies `worktree` or `squash-final` on its own and never repeats the question.

## 6. Hand off

After the "yes" — immediately, for a tweak, bug, or spike with a stated contract — **invoke the head skill** (the Skill tool in Claude Code; the platform's equivalent elsewhere) — exactly one — and pass what you understood: the row, lane, effect, overlays,
audience, the state read, and the recommended setup. Announcing the head skill in prose and working on
is the measured failure; the hop is an invocation. In a
consumer, record `slug`, `track`, `lane`, `effect`, `overlays`, `audience` in `pelizzai/data/state.md`
and leave `kickoff: pending`: the `kickoff: ratified <YYYY-MM-DD>` marker belongs to the head skill's
compact confirm or to the post-plan gate, before the first product write (the writegate's Rule B reads
it; see `pelizzai-onboard` `references/hooks.md`). A new task never inherits `lane`, `kickoff`, `audience`, base, branch, or strategy from the
previous one; the profile's ratified policy is a pre-selected recommendation, not inheritance.

When a spec is in scope, or a `bounded` route kept with a downgrade, pass the ratified N1/N2
depth, its risk signal and any downgrade reason to the head skill. Record them in the task's Progress (native execution record in source mode) when
isolation permits the first write. Discovery carries the current decision into the spec.

For a mutating task in Git, observe reality before proposing: `git status --short --branch`,
`git log --oneline <base>..HEAD`, and `git fetch` + `HEAD..origin/<base>` when a remote exists. Re-read
only the relevant delta; do not fetch in a read-only analysis without need.

A material gap that appears **after** kickoff — in spec, plan, implementation, debugging, review, or
closeout — stops the work and returns to the user through `pelizzai-interview` (the rule lives in
`pelizzai-interview`). The router does not re-run; the head skill raises it.

## Red flags

```text
- Narrating the route and jumping to the head skill: the hop is a Skill invocation, not a sentence.
- Writing state, spec, plan, or code before pelizzai-isolate.
- A mutating bootstrap, or a missing catalog met with silence, instead of a proposal and a "yes".
- Forcing discovery on a bounded feature — or calling a greenfield bounded because the stack was named.
- Promoting a tweak to a plan because the acceptance is clear (a spec to rename a button is the historical failure).
- Applying worktree, squash-final, or a mode without ratification; scattering the setup across micro-questions.
- Filling a scope/UX/architecture/data gap with Context7, convention, or a "safe default" as the user's vote.
- Several head skills at once; a second route inside a closed briefing.
```

## Regression evaluation

When changing routing, discovery, or authority rules, run [evals/adaptive-user-control.md](evals/adaptive-user-control.md)
and the trigger battery (`tests/trigger`, `--runs 5`, compared A/B against the previous checkout).

## Final instruction

Classify the effect, find the row, derive lane and overlays, run the proposal analysis when a material
reading is open, and **invoke the head skill**: right away for a tweak, bug, or spike
with a stated contract (its compact confirm is the stop), only after an explicit "yes" at the kickoff
gate for every other mutating route. Greenfield always discovers, specifies, stress-tests, and plans
before implementing. The route is the harness's recommendation; the decision is the user's.
