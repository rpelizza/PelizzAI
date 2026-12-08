# Design spec template

Use the latest ratified depth (Discovery §Choosing depth). The lean form covers N1.
For N2 use the full form. At N1 the harness may recommend the full form (for example in exploratory
discovery); the user ratifies it.
Existing specs remain valid by heading or quoted criterion. New specs give each requirement
(`REQ-1`), business rule (`BR-1`), nonfunctional requirement (`NFR-1`), invariant (`INV-1`)
and scenario (`SC-1`) a stable ID, numbered within its type and spec. Use only the types
the design needs. Keep IDs when items move and retire deleted IDs permanently, listed on a `Retired IDs:` line so none is reused. Outside
the spec, qualify a reference with the spec path or native record name.

Link downstream: the scenario cites what it proves, the task cites its coverage, and the
proof and review cite the scenario. Keep the acceptance wording with its owner. Write one
observable outcome per scenario. Keep the Given/When/Then keywords and write the scenario
in the project's language. For example, `REQ-1 — Members can request a fresh invitation
after expiry` has the scenario `SC-2 (REQ-1) — Given an expired invitation, When a member
opens it, Then the page offers a renewal request.`

Fill in only the sections that add value; do not force empty fields. The spec points to the ADR
when one exists (via `pelizzai-domain-modeling`) and does not duplicate the decision's whole
explanation. Consumer: save to `pelizzai/specs/YYYY-MM-DD-<topic>-design.md`. Source mode: record
the content in the native execution record, without creating `pelizzai/`; materialize it as a file
only when the user asks for durability.

Every spec is born with `Status: draft`. Switch to `approved on YYYY-MM-DD` only after the user's
explicit answer at the design edge.

---

## Lean spec

```markdown
# <Title> — design

**Status:** <draft | approved on YYYY-MM-DD>
**Depth:** N1 — <ratified risk assessment>

## Goal
- Outcome and user/consumer.

## Requirements and acceptance
- REQ-1 — observable change, actor and scope.
- SC-1 (REQ-1) — Given [state], When [event], Then [observable outcome].
- Cover success and, for external input, a rejected or failed input. Include an NFR target
  only when a project constraint or risk calls for one.

## Short design
- How the change fits; contracts/patterns it preserves.

## Out of scope
- What this change does not do.

## Decisions
- Choice — reason — reversible or hard to reverse (point to the ADR if any).
```

---

## Full spec

```markdown
# <Title> — design

**Status:** <draft | approved on YYYY-MM-DD>
**Depth:** <N1 | N2> — <ratified risk assessment>
**N2 decision record (N2 only):** <N2 review per Discovery §7; user approval>

## Goal
- Outcome and user/consumer.

## Requirements and acceptance
- REQ-1 — actor, observable result, and why the requirement is critical when applicable.
- Give every behavioral requirement at least one identifiable success scenario
  (SC ID, requirement ID and Given/When/Then), including noncritical requirements.
- For each critical requirement, cover success, expected rejection, exceptional failure
  (e.g. a dependency times out), and a boundary condition. Give each applicable case its
  own SC ID and Given/When/Then. Explain any inapplicable class against that requirement.

## Nonfunctional requirements
- For performance, security, accessibility, reliability and observability, give a measurable
  target with its verification method, or explain why the dimension does not apply.

## Context and constraints
- Relevant prior art, constraints, compatibility, and recorded rejections (`out-of-scope`).

## Design and contracts
- Responsibilities and boundaries; interfaces/contracts and data flow; real test seams.

## States, failures, and security
- Risks, states and recovery. For a sensitive surface, identify who may act on which data
  and a misuse scenario with an observable safe outcome.

## Compatibility, migration, and rollback
- Existing consumers or data affected, migration order, rollback trigger and recovery path.
  Explain when migration or rollback does not apply.

## Testing & Validation Decisions
- Chosen seams and why; how the codebase already tests similar things; proof by effect.

## Out of scope
- What this change does not do.

## Hard-to-reverse decisions
- Every decision that passes the triple criterion (hard to reverse + surprising without context +
  real trade-off) points to its ADR.

## Ratified decisions and limitations
- Decisions chosen by the user, explicit waivers, and gaps converted into investigation.
```
