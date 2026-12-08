---
name: pelizzai-module-design
description: "Design deep modules: decide where a seam goes, shrink an interface, make code more testable and navigable. Use when designing or restructuring a module — 'what should the interface look like', 'this is too shallow', 'hard to test'. Not for a repo-wide debt review (pelizzai-architecture) or naming domain concepts (pelizzai-domain-modeling)."
---

# PelizzAI Module Design

Design **deep modules**: lots of behavior behind a small interface, at a clean seam, testable through the interface itself. Use this language and these principles whenever code is being designed or restructured. The goal is leverage for callers, locality for maintainers, and testability for everyone.

**Announce on start (only when the user asks for module design directly; when another skill consults this vocabulary, stay silent)**, in the conversation's language: that you are using the PelizzAI Module Design skill to design deep modules.

## Glossary

Use these terms **exactly** — do not swap in "component", "service", "API", or "boundary". Consistent language is the point.

```text
- Module: anything with an interface and an implementation. Scale-agnostic: function, class, package, slice.
- Interface: everything a caller must know to use it correctly — the type signature, but also
  invariants, ordering, error modes, required config, performance characteristics. (Broader than "signature".)
- Implementation: what is inside the module. Distinct from Adapter.
- Depth: the ratio of behavior behind an interface to the size of that interface. DEEP = lots of
  behavior behind a small interface; SHALLOW = an interface almost as complex as the implementation
  (avoid).
- Seam (Michael Feathers): a place where you can change behavior without editing there; the LOCATION of the interface.
  Where to put the seam is a design decision distinct from what goes behind it. (Say "seam", not "boundary".)
- Adapter: a concrete thing that satisfies an interface at a seam (a role, not a substance).
- Leverage: what callers gain from a deep module — one implementation serves N call sites and M tests, so each caller learns little and gets a lot.
- Locality: what maintainers gain — change, bugs, knowledge, and verification concentrate in one place.
```

## Deep vs shallow

```text
DEEP module    = small interface + lots of implementation (few methods, simple params, hidden complexity).
SHALLOW module = large interface + little implementation (it only passes through) — AVOID.

When designing the interface, ask:
- Can the number of methods be reduced?
- Can the parameters be simplified?
- Can more complexity be hidden inside?
```

## Principles

```text
- Depth is a property of the INTERFACE, not the implementation. A deep module may have small,
  mockable internal parts — they just are not part of the interface (internal seams vs the external seam).
- The deletion test: imagine deleting the module. If the complexity disappears, it was a pass-through; if it
  reappears across the N callers, it was paying its own cost.
- The interface is the test surface. Callers and tests cross the same seam. If you want to test BEYOND the
  interface, the module probably has the wrong shape.
- One adapter = a hypothetical seam. Two adapters = a real seam. Do not create a seam without something that actually varies at it.
```

## Designing for testability

Testable: the dependency is passed in, and the function returns a result.

```typescript
function processOrder(order, gateway) { /* uses gateway */ }
function computeDiscount(cart): Discount { /* returns the discount */ }
```

Hard to test: the dependency is created inside, and the function mutates its input.

```typescript
function processOrder(order) { const gateway = new StripeGateway() /* ... */ }
function applyDiscount(cart, discount): void { cart.total -= discount.amount }
```

Small surface: fewer methods = fewer tests; fewer params = simpler test setup.

## Design the interface twice

When the interface's shape is uncertain and the impact is high, **design it in several radically different ways** and compare them by depth, locality, and seam position. Use `pelizzai-team` or `pelizzai-subagents` to generate the alternatives: in parallel only when the exploration is read-only analysis or each alternative writes to disjoint paths under the ratified isolation, and serially when prototypes share paths. Then compare the alternatives (a search with pruning works when their trade-offs interact) and recommend one. Choosing among them is architecture, which is the user's decision: present the recommended one for ratification, in the conversation's language, and take any material gap to `pelizzai-interview`.

## Integration

**Used by:** `pelizzai-tdd` (planning — deep modules and testability), `pelizzai-discovery` (isolation and clarity), `pelizzai-plan` (file structure), `pelizzai-architecture` (the deletion test and this vocabulary guide the proactive review; a missing seam caught by `pelizzai-diagnose` in the regression test is an architectural finding that lands there as a candidate).

**Combines with:** `pelizzai-domain-modeling` (the domain vocabulary that names these modules).
