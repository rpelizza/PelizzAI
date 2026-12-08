---
name: <project>-<descriptive-verb>
description: "<what the skill does AND the observable signals or phrases that should trigger it; name the near misses; never summarize the workflow>"
---

<!-- Skeleton for a domain skill. Standard and rationale: references/domain-skill-body.md.
     Replace every <placeholder>; delete these comments. -->

# <Title>

## Gate

- **Use this skill when:** <observable situations: paths, kinds of change>.
- **Stop or hand off when:** <near-miss situations> — owner: <skill / ADR / ask the user>.

## Current pattern and legacy

| Current pattern | Legacy it replaces | Status |
| --- | --- | --- |
| <what new code follows> | <older pattern still in the tree> | adopt / migrating / do-not-copy |

## Rules

- **<Rule, imperative, one behavior>.** Why: <the consequence it prevents>.
  Incident: <link to the learning or incident record> (omit when none).
  `source: <path>#<symbol>` | `docs: <lib>@<version>` | `decision: <ADR/plan/task ref>`
- **<Next rule>.** Why: <...>. `<marker>`

## Anti-patterns

- <Mistake an agent tends to make here> — <one-line reason; what to do instead>.

## Acceptance

- <Observable check a reviewer runs to tell the rules were followed: a command, a path, a test>.
