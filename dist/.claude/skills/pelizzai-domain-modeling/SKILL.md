---
name: pelizzai-domain-modeling
description: "Make the domain model explicit. Overlay for 'new domain term', 'rename this concept', 'new invariant or bounded context', 'update the glossary', 'ubiquitous language', 'document this decision (ADR)'; ADRs are written here. Not for module interfaces — that is pelizzai-module-design."
---

# PelizzAI Domain Modeling

## Goal

Make code, spec, and product language express the same model, using concrete scenarios
to expose ambiguity — without turning every noun into DDD ceremony.

**Announce when the skill will change the model (a glossary term, an ADR, a rejection record, or a renamed concept)** (not when it only reads them), in the conversation's language: that you are using PelizzAI Domain Modeling to resolve the model change.

## Effect and persistence gate

Reading existing terms/ADRs is normal investigation. This skill enters when the model will be **changed**;
the task branch must already exist before documentation is edited.

| Mode | Where to read/write |
| --- | --- |
| Consumer | glossary in `pelizzai/context.md` or `pelizzai/context/`; ADRs in `pelizzai/adr/`; rejections in `pelizzai/out-of-scope/`, created only when needed |
| Source mode | native documentation already adopted by the repo, or the plan/execution record; never create `pelizzai/`. If there is no native path and no file was requested, keep the decision in the native design artifact |

ADR/rejection recording follows the gate, never reflex:

- **Decision already ratified at a design/plan gate**, inside an authorized write flow (task
  branch open): record the ADR under §3 and tell the user its ID and title in the conversation's
  language. The user can adjust it. Keep its ID stable.
- **Emergent architectural decision** — arising during execution, in a lane without a design gate, or
  in a debugging root cause: do not record it silently. Present it to the user at the
  validation/completion edge (which is already a gate) before writing the ADR.
- Creating the ADR is the **coordinator's** action; a team member only flags the decision in
  the report, without writing.
- Do not write an ADR once final validation has captured `candidate-head` (`pelizzai-execute`,
  final validation, step 1): a doc written after that point invalidates the candidate. Pin the
  write to the cycle of the task where the decision is made (pre-seal). The one way back is to
  invalidate the candidate first (`validated-head: <none>`), then write the ADR, capture a new
  candidate, and review it again per final validation — never write over a sealed candidate.
- In read-only analysis, only **propose** the record; the write returns to the first-write gate.

Under a closed briefing (see `pelizzai-core` SUBAGENT-STOP): open no gate here; escalate to the coordinator.

## Process

### 1. Locate the real vocabulary

Read the existing glossary/ADRs/specs and look for the terms in code, schemas, APIs, and UI. Separate:

- official name;
- legitimate per-context synonym;
- collision/overload;
- divergence between documentation and behavior.

### 2. Force precision with scenarios

Use a few examples that change the answer:

```text
- identity: can two entities exist separately?
- lifecycle: which transition is valid, forbidden, or reversible?
- ownership: who may create, change, cancel, or observe?
- time: what happens before/after, expires, or is historized?
- boundary: does this term mean the same thing in every context?
```

Ask only when evidence cannot settle a decision that belongs to the user. Do not invent
new terms if the current vocabulary is already precise.

### 3. Update the smallest durable artifact

- Glossary: definition, context, and the necessary distinction; no implementation details.
- ADR: record the ratified greenfield foundation decisions from Discovery §9. Elsewhere use
  an ADR when the decision is hard to reverse, surprising without context, **and** the product
  of a real trade-off (all three together). Use [the ADR template](templates/adr.md) with
  context, decision, rejected alternatives, and consequences, no frontmatter. In a consumer, write
  it in `pelizzai/adr/`; in source mode, record it in the execution record/native design artifact
  and **offer** to materialize it as a file at the repo's native ADR path when the user wants
  durability (default: keep it in the record), without creating `pelizzai/`.
- Out-of-scope: durable rejection only; deferral/momentary capacity is not rejection.

One concept updates the existing record; do not create a file per conversation. An accepted ADR's
decision is never edited in place: a changed decision is a new ADR that supersedes it, and the old ADR's
`Status` becomes `superseded by <new ID>` (its decision text stays as recorded). Something already
implemented does not become out-of-scope. A vocabulary change must propagate to the in-scope
artifacts or leave an explicit migration — do not silently rename half the system.

### 4. Verify

Look for contradictions in the relevant consumers and validate render/lint/links when applicable.
Record in the plan/briefing the terms and invariants the implementation/review must preserve.

## Integration

`pelizzai-discovery` uses this overlay only when the model changes; `pelizzai-plan`
propagates the invariants; `pelizzai-module-design` translates the boundaries into modules; useful
reasoning is Constraint Satisfaction + Assumption Tracking.

ADR recording points (the coordinator applies §3):
`pelizzai-discovery` when saving the spec of a ratified design, and for the greenfield
foundation ADRs recorded at Discovery §9 after spec approval (auto + one-line announcement);
`pelizzai-execute` when consolidating a durable architectural decision — already ratified at
the design gate (auto, pre-seal) or emergent (presents it to the user before writing);
`pelizzai-diagnose` on a durable root cause (emergent → presents); `pelizzai-architecture`
only **offers**, being read-only.

## Red flags

```text
- Creating consumer runtime files in the source repo.
- An ADR for a routine choice outside the greenfield foundation.
- Recording a rejection/ADR during read-only without authorization.
- Using DDD as cosmetic renaming.
- Duplicating the entire spec in the glossary.
- Different terms for the same concept without explicit context.
```

## Definition of Done

```text
[ ] terms and invariants are unambiguous in the affected contexts;
[ ] durable artifacts are minimal and at the mode's correct path;
[ ] the ADR/rejection meets the criterion and belongs to the authorized scope;
[ ] plan/implementation/review received the updated vocabulary.
```
