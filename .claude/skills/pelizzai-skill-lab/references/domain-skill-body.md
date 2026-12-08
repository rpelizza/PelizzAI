# Domain skill body — standard, origin markers and investigation

Owner of **how the body of a domain skill is written**. `SKILL.md` points here; the skeleton to
copy is [templates/domain-skill.md](../templates/domain-skill.md). Frontmatter and trigger craft
stay in [skill-authoring.md](skill-authoring.md); lifecycle, fact check and retirement live in
[domain-skill-maintenance.md](domain-skill-maintenance.md) → "Lifecycle".

A domain skill is read by an agent that has never seen the project, usually in the middle of a
task. Every part of the body exists to answer one of three questions for that reader: *does this
apply to me*, *what exactly do I do*, and *how do I know I did it*. A body that answers only the
second reads like folklore, and folklore is what ages into false assertions.

## 1. The gate (first lines of every domain skill)

Open the body with a short gate, before any rule:

```text
- Use this skill when: the observable situations in which its rules apply (paths, kinds of change).
- Stop or hand off when: the situations that look close but belong elsewhere — name the owner
  (another skill, an ADR, the user).
```

Why: the `description` decides whether the skill loads; the gate decides whether the loaded skill
applies to the task at hand. Without it the agent applies every rule it was handed, including
the ones for a neighboring area.

## 2. Current pattern, legacy and status

A table that separates what the project wants from what merely exists:

| Current pattern | Legacy it replaces | Status |
| --- | --- | --- |
| the pattern new code follows | the older pattern still present in the tree | `adopt` · `migrating` · `do-not-copy` |

Why: a repository holds the old and the new side by side, and an agent that copies the nearest
example copies whichever it finds first. The legacy column names what *not* to imitate without
turning it into a rule. Status says how to treat the legacy when touching it: leave it, migrate it
when the task already edits that code, or never reproduce it.

## 3. Rules

Each rule is one short paragraph or bullet with four parts:

```text
- Rule: the imperative, one behavior.
- Why: the consequence it prevents, so the agent can generalize to cases the rule did not name.
- Incident of origin (when one exists): the real failure behind it, linked to the learning or
  incident record — omit the line when there was none; never invent one.
- Origin marker: `source:` / `docs:` / `decision:` at the end of the rule (§4).
```

A rule with no locatable origin is not written. Ask the user or defer it.

## 4. Origin markers

A short marker closes every rule, on the same line or paragraph, so it changes together with the
text when the rule is edited:

| Marker | Use for | Target |
| --- | --- | --- |
| `source: <path>#<symbol>` | a behavior the code or a test establishes | the file and the function, type or test name that proves it |
| `docs: <lib>@<version>` | a fact about an external stack | the library's documentation at the version pinned in the lockfile (when no lockfile pins it, the version ratified in an ADR, the spec, the plan or the task record) |
| `decision: <ADR/plan/task ref>` | something the user decided | the ADR, plan or task record where the decision was ratified |

Why a marker next to the rule rather than a list at the end: an assertion that has no address
cannot be checked, and a list kept apart from the text drifts from it. With the marker beside the
rule, a reviewer — or the independent fact check in the maintenance reference — opens the target
and compares, and an edit to the rule visibly invites a new look at its marker. Comments,
identifier names and commit messages are clues, not sources: the evidence hierarchy in
[skill-authoring.md](skill-authoring.md) → "Evidence hierarchy" says what a marker may point to,
and is not repeated here.

## 5. Anti-patterns and acceptance

- **Anti-patterns:** the mistakes an agent in this area tends to make, each with the one-line
  reason it is wrong. State what the code does instead, not only what to avoid.
- **Acceptance:** how a reviewer tells the rules were followed — an observable check (a command,
  a path that must exist or must not, a test that must be present). A rule without an acceptance
  check is advice, not a rule a reviewer can enforce.

## 6. Investigation: where the facts come from

When proposing or refreshing a domain skill, look beyond the code. Each fact enters the skill
with a marker (§4); a fact with no locatable source is not written — ask the user or defer.

| Input | What it gives | Marker usually |
| --- | --- | --- |
| Code | what runs today | `source:` |
| Tests | often the only place a business rule is written down, as an executable example | `source:` |
| Business rules and API contracts | what callers and the domain require | `source:` or `decision:` |
| Authentication and authorization | who may do what, and where it is enforced | `source:` |
| Design system | the components and tokens the interface must use | `source:` or `docs:` |
| Incident history and learnings | why a rule exists, and what happened without it | the incident link, beside the rule's own marker |
| ADRs and recorded decisions | what the user ratified | `decision:` |
| External stack | the pinned version's documented behavior | `docs:` |

## 7. From code to rule, and from decision to code

What the code does is not necessarily what the project wants: a pattern found in the tree becomes
a **rule** only when the user ratifies it. Observed but unratified patterns go in the legacy
column (§2) or are left out, not asserted. The same ratification applies to a corrected rule.

In a **new project** there is no code yet. Rules are born with a `decision:` marker pointing at the
ratified spec, ADR or plan. When code later implements a rule, the marker gains a `source:`
beside the `decision:`. If the code and the decision diverge, that is a question for the user
through `pelizzai-interview` — the skill is never silently edited to match the code, and the code
is never assumed wrong.
