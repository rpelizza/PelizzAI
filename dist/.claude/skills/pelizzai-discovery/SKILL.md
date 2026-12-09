---
name: pelizzai-discovery
description: "Turn an idea into a design the user decides. Use before building a greenfield product or any change with open trade-offs in requirements, architecture, UX, data, or risk: 'I want to build', 'let's think through the solution', 'how should we approach this'. Not for closing a single gap mid-task — that is pelizzai-interview."
---

# PelizzAI Discovery

## Goal

Turn intent into a design decided by the user before implementation. The skill investigates,
surfaces alternatives, and recommends; it never fills in a product decision to gain speed.

**Announce**, in the conversation's language: that you are using the PelizzAI Discovery skill in `<compact|full>` mode to resolve the design decisions before implementing. Every question, native or prose, follows the conversation's language.

<HARD-GATE>
Do NOT invoke an implementation skill, write code, create scaffolding, or take any implementation
action until the design has been presented and the user has approved it. **This applies to ALL
projects, regardless of apparent simplicity** — the design can be short (a few sentences for a
truly simple scope), but it must be presented and approved.

Two exits exist, both owned by the USER, never by the classifier: (1) before this skill — a
pinpoint fix and a `bounded` lane already specified by the user are resolved by `pelizzai-router`
BEFORE discovery (see Preconditions); (2) an EXPLICIT user waiver of the design spec in
`standard`/`exploratory`, recorded as `spec: explicitly waived <YYYY-MM-DD>` in the state (or the
native execution record) — greenfield never uses it. Once inside this phase with neither exit,
the rule holds in full — "too simple to need design" is not a justification; it is the
anti-pattern the rule exists to block.
</HARD-GATE>

## Preconditions

- The router has already classified the effect, found the row, derived the lane, and named the overlays.
- For any spec/ADR/prototype write, the task/planning branch already exists.
- In the `bounded` lane of an existing product, with goal, acceptance, and approach already supplied
  by the user, return to the router and proceed without discovery, unless the user chose the N2
  spec for an N2 risk signal at kickoff, or an N2 signal surfaces later (Plan, or Execute's gap
  flow) with no approved downgrade: either moves the route to `standard`, and discovery (compact is
  fine) writes and reviews the N2 spec. Greenfield never uses this exception.
- In the `standard`/`exploratory` lanes, present the design spec before implementation unless the user explicitly waives it under the HARD-GATE; the classifier never concludes on its own that the spec can be skipped.

## Choosing depth

| Mode | When | Output |
| --- | --- | --- |
| `compact` | medium uncertainty, few decisions, cohesive scope | focused context, short design discussion and one spec approval. |
| `full` | high uncertainty, open architecture, or coupled sensitive decisions | exploration, real alternatives, proportional stress, detailed spec. |

A greenfield product/project always starts in `full`. Naming any combination of language,
framework, runtime, database, service, or platform reduces technical uncertainty, but does not
settle actors, journeys, states, rules, exceptions, or acceptance.

The lane sets discovery effort. When writing a spec, separately recommend its risk depth
at the existing kickoff. N2 applies to greenfield or a change involving authentication,
authorization, money, personal data, data migration, a public contract, concurrency,
infrastructure, cryptography, a new integration or a hard rollback. Cite the actual
surface. Greenfield is always N2. For existing projects honor ratified project-specific
triggers and record any user-approved downgrade with a one-line reason. Other specs are N1.
A high-risk change with clear requirements can keep compact discovery and still needs
the full N2 spec and review. Direct tweak
and bug tracks keep their existing compact confirmation; this rule adds no spec there.

If discovery uncovers a risk that changes the depth, explain it in the conversation's
language and ratify the revised depth before drafting or continuing the spec. Update the task record and any existing
draft. For an incoming spec without a recorded depth, apply these same signals and
confirm the depth before relying on earlier reviews. A risk that surfaces later, in planning or
execution, is scored by the same signals; a move to N2 waits for the N2 spec review (or the
exception §7 records) and the user's approval before implementation, unless the user approves a
downgrade, which exists only in existing projects (greenfield is always N2).

## Common flow

### 1. Explore focused context

Consumer: read all Active rules in `pelizzai/data/learnings.md` before choosing approaches.
For an existing territory or prior decision, query `scripts/project-memory.mjs --query` with
the task's terms, then inspect the relevant sources; missing retrieval is unknown. Source mode
uses project rules and the native execution record without consumer files.

Read only what you need to answer:

```text
- Where does the change fit?
- Which existing contracts/patterns must it preserve?
- Is there testing and implementation prior art?
- Which decisions are already recorded in ADR/out-of-scope?
- Which domain skills and overlays apply?
```

Use a read-only subagent only when the search has independent fronts. Do not run a full repo scan by reflex. Before dispatching, ask model and effort in one line with a recommendation, and record the answer per `pelizzai-execute` → `references/task-cycle.md` §8.

When external technology affects feasibility or options, identify the version in manifests/lockfiles
and consult Context7 before formulating the question. In greenfield with no dependencies
installed, consult the current documentation of the stated or candidate stack. Use that evidence
to discard incompatible options and explain trade-offs;
the choice stays at the user's gate.

### 2. Fix goal and boundaries

Define:

- outcome and user/consumer;
- observable acceptance criteria;
- out of scope;
- constraints and compatibility;
- reversible vs hard-to-reverse decisions.

Never ask for facts already observable. For user decisions, ask **one question at a time**, even
when they seem independent: each answer can reshape the next ones. Each discovery turn contains:

```text
Decision: <why this changes the solution>
Real options: <2–3 when they help>
Recommendation: <best option> — <one-line reason>
Question: <a single question>
```

This block is the content contract. Follow `pelizzai-interview` §How to ask: Codex uses numbered
chat options and ends the turn; Claude Code prefers a blocking native selector. An open question
is valid when options would bias the answer. Never hide a decision inside a "safe assumption".

### 3. Run discovery when there is a material gap

When context and goal reveal gaps in scope, UX, architecture, security, or data, do not resolve
them by assumption. Order the gaps internally by dependency and impact, but present only the next
decision, in the section 2 turn format — the same delivery rule applies. The turn stops after the
question. Silence, a recommendation, and Context7 do not count as an answer. After the choice, record the decision, recompute the gaps, and ask only the next question.
Skipping the entire discovery requires an explicit request AND is only available in
`standard`/`exploratory` at N1 — greenfield never has this exit (the HARD-GATE's rule), and N2
needs a user-approved downgrade first (§Choosing depth). Record the
waiver (`spec: explicitly waived <YYYY-MM-DD>`) and do not invent answers: record the untaken
decisions as limitations and confirm the approved design is still implementable.

Do not reopen what the router's kickoff gate has already ratified: group only the material gaps still open. In `bounded` with no material gap, the gate does not appear.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

### 4. Explore alternatives when they exist

Present 2–3 approaches only if they are genuinely valid and materially different. Compare by what
matters and recommend one. Ask for the user's choice before folding it into the design.

If a single approach is compatible with the contracts, explain it directly; do not invent alternatives to satisfy ritual.

### 5. Design the solution

Cover proportionally:

```text
responsibilities and boundaries
interfaces/contracts and data flow
states and error handling
compatibility/migration/rollback when applicable
validation strategy and real seams
observability/security when risk demands it
```

For UI, apply the `pelizzai-interface` overlay at design time: real flow, states, content, existing system, accessibility, and visual direction. This does not authorize implementing before approval.

For modules, use `pelizzai-module-design` only when boundaries/seams are still a decision. For the domain, use `pelizzai-domain-modeling` when the vocabulary/ADR actually changes — not merely to read the glossary.

### 6. Proportional stress

When stress-testing the design, hunt gaps ACTIVELY and present them as a numbered list — do not let one slip by just because the user did not mention it. Look only for the failures plausible for the real surface:

```text
unhandled cases and undefined states
missing validation
authorization/security failure or data exposure
compatibility/migration/rollback
unconfirmed scale or integration assumption
contradiction between spec, plan, and code
```

Full mode/greenfield: the stress with `pelizzai-interview` is **MANDATORY**, not an offer.
Announce it in the conversation's language — that you are going to interview the user to
stress-test this design and expose the weak points before moving on — and run the interview. Every new decision that belongs to
the user comes back one question at a time, with a recommendation. Each gap is resolved, explicitly
accepted, or converted into an investigation task before leaving the design edge.

Compact mode: do a short counterexample pass. Escalate to an interview only if you find material ambiguity.

Do not require stress twice on the same decisions. `pelizzai-plan` tests the plan's executability
without reopening the approved design absent new evidence.

### 7. Approve at the right edge

Draft the spec with [the spec template](templates/spec.md) before asking for approval (with a
recorded spec waiver, present the design itself for approval). A spec waiver applies only at N1:
N2 keeps the full spec and its review unless the user first approves a downgrade (§Choosing
depth).
Self-check the draft against the request on N1 and N2, and fix it before approval (with a
waiver there is no draft: check the presented design only for placeholders, contradictions and
scope):

- no placeholders or TBD;
- IDs unique and never renumbered;
- every scenario cites a requirement, and every behavioral requirement has at least a success scenario;
- one behavior per scenario;
- no internal contradiction;
- every requirement verifiable;
- no scope beyond the request and the decisions ratified during discovery;
- N2 only: success, failure, exception and boundary scenarios for each critical
  requirement (or a one-line reason a class does not apply), and every NFR has a target with its
  verification method or `n/a: <reason>`.

On N2, dispatch the [spec document reviewer](spec-document-reviewer-prompt.md) on this draft
before approval. In a consumer, first recommend committing the draft at its §8 path on the task
branch, so the review can be tied to a SHA that contains it; make that recommendation in the
conversation's language and wait for the user's answer. If the user declines, record that choice: the review then has no
revision, and Plan offers a fresh review or the user's explicit acceptance of the gap. Ratify the reviewer's model and effort, asked in the conversation's language, per `pelizzai-execute` →
`references/task-cycle.md` §8. Give a read-only reviewer a fresh context with the draft (in a consumer, the text committed at
the recorded SHA; with `revision: none`, the current draft) and its governing constraints. Resolve findings against the evidence; return choices about
behavior or risk to the user; a finding the user explicitly accepts as risk is recorded beside
it, and the verdict stays as given. Re-review after fixing an `Issues found` verdict and after any later edit outside the §8
administrative lines (even a typo, since §8 compares exact text), before
presenting the candidate, so the recorded verdict is `Ready for user approval` (or `Issues found`
with every remaining finding accepted by the user); in a consumer, recommend
committing the revised draft the same way before each re-review, so the verdict carries the SHA
it covered (declined: `revision: none`, §8).
If a clean independent review is unavailable, disclose the gap in the conversation's language and let the user choose
another reviewer, defer, or explicitly accept the gap. Record that decision with the spec.
A deferral keeps the spec in draft: the approval question waits for the review or an explicit
acceptance of the gap.
An inline read cannot supply the independent verdict.

Present the whole design at proportional size and ask **one approval question** at the edge.
In greenfield/`standard`/`exploratory`, the spec is the artifact presented before any plan or
implementation, unless a recorded waiver applies (§7: present the design itself). The user approves, requests an adjustment, or — in `standard`/`exploratory` at N1 only (§7) —
explicitly waives (the HARD-GATE's waiver, recorded as `spec: explicitly waived <date>`).

The user does not need to approve every paragraph, every seam, and then the same content again in the spec.

### 8. Persist the spec

Persist the exact draft the user approved. Record an authorized spec waiver in the
state/execution record. For an approved spec:

- consumer: save to `pelizzai/specs/YYYY-MM-DD-<topic>-design.md` on the task branch;
- source mode: record the design in the native plan/execution record, without creating `pelizzai/`, verifiably in the record; offer to materialize it as a file at the repo's native path when the user wants durability;
- a versioned file in the source repo only when it is an explicitly requested artifact, at the
  project's native path, and after the first-write gate.

Keep the ratified depth and risk signal with the spec. For N2, record the review verdict
(even when clean, or the recorded exception per §7) and the user's approval with the spec,
each with the revision it covered (§7: the draft commit SHA in a consumer, the native record
entry in source mode). When the user declined the draft commit, record `revision: none`
instead: that record cannot be compared, so Plan treats it as its preconditions say for a
record with no revision. The design is unchanged when the reviewed text and the current text differ only in
the spec's `Status` and `N2 decision record` lines and in added references to the §9 ADRs: in a consumer, check
`git diff <sha> -- <spec-file>` and `git diff --cached <sha> -- <spec-file>` at the §8 path (a path absent at that SHA is a divergence; other files changed since, such as the §9 ADRs, do not count);
in source mode, compare with the reviewed design text the record entry keeps.
A material edit to the design after review returns to §7, and so does superseding or reverting an ADR the spec
cites.

Include only durable content (see `templates/spec.md`):

```text
Goal and acceptance criteria
Relevant context/constraints
Design and contracts
Applicable states/failures/security
Testing & Validation Decisions
Out of scope
Hard-to-reverse decisions
```

Use `pelizzai-domain-modeling` for decision records. Reference an accepted ADR once.

### 9. Transition

- Normal flow: hand the approved spec to `pelizzai-plan`.
- New project — design-edge closeout checklist, each step mandatory before leaving design:
  1. After spec approval, settle stack, architecture and infrastructure with the user before
     planning. For example, establish where the product runs, where data lives and who operates
     it. A local-only product can record that deployment choice. Ask one open decision at a time, in the conversation's language;
     reuse earlier ratifications and cite their origin. Record the accepted choices as ADRs
     via `pelizzai-domain-modeling`. A decision that changes the approved design returns to §7.
  2. Use those ADRs to propose the initial domain skills: in a consumer via `pelizzai-onboard`,
     creating the ratified set and recording the decision where onboard does (if the user declines the bootstrap write, in the
     task record instead). In source mode
     that gate does not run and there is no catalog: propose the set directly, in the conversation's
     language, record the user's
     decision in the native execution record and create no `pelizzai/`.
  3. Proceed to `pelizzai-plan` when the original request includes building the product; stop after design/bootstrap only when that was the requested scope.

## Prototypes

Use `pelizzai-experiment` only when a state/logic/visual-form question cannot be answered economically by analysis. The prototype:

- is born on the task branch or in an ignored ephemeral directory;
- answers one explicit question;
- gets no production polish/abstraction;
- is absorbed or removed before final validation.

## Visual Companion

Offer it only when the user will understand better by seeing than by reading. Examples: wireframes, layouts, diagrams, or visual comparisons. Do not use it for textual choices or requirements.

Short offer:

> "This decision is clearer visually. Want me to open a companion with the options?"

If accepted, read [visual-companion.md](visual-companion.md), use only documented/tested flags, and stop the session when the phase closes.

## Anti-patterns

```text
- Full discovery for a bounded feature.
- Treating a greenfield project as bounded because the stack was stated.
- Full repo scan without a concrete question.
- A question whose answer is already in the code/spec.
- Always inventing three alternatives.
- Asking several discovery questions in the same turn.
- Offering a recommendation and treating it as the user's choice.
- Mandatory interview on a low-uncertainty design.
- Treating the stress with `pelizzai-interview` as an optional offer in greenfield/full mode.
- Implementing, scaffolding, or "just getting a head start" on code before design approval, claiming simplicity.
- Writing a spec/prototype before the task branch.
- Using frontend only as late QA instead of as a design overlay.
- Reopening an approved decision without new evidence.
- Silently assuming a scope/UX/architecture decision with a material gap instead of proposing discovery.
- Using Context7 to invent a requirement, persona, business rule, or acceptance criterion.
- Suppressing the spec of a standard/exploratory lane without the user's explicit waiver.
- Closing the design edge on a new project without presenting the domain skills proposal.
```

## Definition of Done

```text
[ ] material gaps were exposed and each is resolved or explicitly accepted;
[ ] full mode/greenfield: the stress with `pelizzai-interview` happened and the design was
    approved by the user before any implementation action;
[ ] acceptance criteria and out of scope are verifiable;
[ ] overlays and validation strategy are identified;
[ ] standard/exploratory: the proportional spec was produced by default and presented at the edge,
    or the user explicitly waived it (waiver recorded); the consumer saves it on the task branch,
    source mode records it in the native execution record without consumer runtime;
[ ] N2: the review per §7 and the user's approval are recorded with the spec;
[ ] new project: foundation ADRs and the domain skills decision from §9 are recorded;
[ ] the next skill receives enough context without repeating the interview.
```
