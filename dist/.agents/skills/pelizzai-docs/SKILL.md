---
name: pelizzai-docs
description: "Document a feature's stable contract for humans — routes, commands, APIs, screens. Overlay for 'document this feature', 'update the README', 'write the docs', or when the diff creates a surface that needs explaining. Not for wording (pelizzai-prose) or ADRs (pelizzai-domain-modeling)."
---

# PelizzAI Docs

## Goal

Explain to humans the delivery's observable, durable contract, without narrating internal details
that go stale in the next refactor.

**Announce**, in the conversation's language: that you are using the PelizzAI Docs skill to document the feature's contract.

## Where

Follow the existing docs structure, its index, and its generator. Absent a convention, use
`docs/<area>/<feature>.md`. Human docs do not live in `pelizzai/`; specs, plans, and ADRs are
process artifacts.

## Proportional content

Include only what applies:

```markdown
# <Feature>

## Purpose
Problem and audience.

## Usage
Routes, commands, APIs, or screen flow with a real example.

## Contract
Inputs, outputs, states, permissions, and compatibility.

## Limits and diagnostics
Preconditions, relevant errors, and how to observe/fix.
```

- Document public behavior, not internal functions/files.
- Use real names, examples, and outputs; do not invent placeholders/product data.
- Update the index/README only when the convention requires it.
- Do not create a separate document if a comment, schema, or existing page is the canonical home.

## Validation and lifecycle

Validate applicable links, examples, snippets, and build/render. The doc is delivery content:
consolidate it via the head skill's commit-strategy **before** the final review and
`validated-head`. Any fix reopens the affected proofs.

Under `commit-strategy: granular` the doc goes in **its own commit**, following the project's commit convention (default: `docs(<feature>): <description>`)
— never mixed into a code commit: separating doc from code is history hygiene, not preference, and
that commit is definitive; in `squash-final` it is the WIP `docs(...)` commit,
which the head skill consolidates with the others into the single final commit **before** the final
review — the separation then lives only in the WIP history. The protected-branch gate of
`pelizzai-isolate` applies: never commit to `main`/`master`/`develop`/`dev` or to the
actual discovered default.

`pelizzai-finish` never generates or fixes documentation: after the seal it is too late to write there.
What it does is the safety-net check — if a documentable surface got through without this skill, it
offers **once** to return the delivery to the cycle (the seal falls and the doc becomes validated
content again, with the final review redone). Informed refusal ships without docs; the net does not
block, and it does not replace the normal path either, which is running here before the final review.

## Red flags

```text
- Documenting volatile implementation instead of the contract.
- Creating human docs inside pelizzai/.
- An example that was not validated.
- Duplicating already-existing canonical documentation.
- Leaving the doc without its own commit: dangling in the working tree, or diluted into the code commit.
- Creating it after the seal.
```

## Integration

Router/plan register this overlay; `pelizzai-execute` runs it before the final review. Combine with
domain skills and `pelizzai-prose` when that changes the wording.
