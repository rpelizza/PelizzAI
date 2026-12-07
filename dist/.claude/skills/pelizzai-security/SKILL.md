---
name: pelizzai-security
description: "Security overlay for any diff touching auth, untrusted input, queries, sensitive data, uploads, CORS/SSRF, dependencies, integrity, or logging — web, API, or AI systems, whatever the stack. Use for 'is this change secure', 'security review of this branch or PR'. Also owns the security verdict of the final review and the risk-acceptance record. Scoped to a diff or range, not a whole-repo audit. A general code review is pelizzai-review."
---

# PelizzAI Security

## Goal

Review the diff and the affected trust boundaries, finding plausible paths of exploitation or of
safe failure before integrating — whatever the stack. The skill is stack-aware: the SURFACE picks
the lens set, and the web OWASP taxonomy is one lens set among several, never the whole skill.

**Announce**, in the conversation's language: that you are using the PelizzAI Security skill to review this change's security surfaces. Everything this flow says to the user — questions, proposals, evidence, verdicts, confirmations, closeouts — follows the conversation's language, even when this skill is read in isolation.

## Choose the lens set by the surface

| Surface in the diff | Lens set |
| --- | --- |
| Web app, API, service | OWASP Top 10 (table below) |
| **AI/LLM feature** — prompts, tools, agents, RAG, model calls | LLM lenses: prompt injection (direct and via retrieved/ingested content), tool authority (what the model can invoke and with whose credentials), output handling (model output treated as data, never executed or rendered raw), data exfiltration through outputs/logs, training/context data leakage, model and prompt supply chain. Baseline: the current OWASP LLM Top 10. |
| Infra/IaC, CI/CD, containers | secrets in state/env/history; least privilege on roles and tokens; pinned actions/images with provenance; network exposure defaults; destructive-change blast radius |
| Data pipeline / analytics | PII classification and minimization at each hop; retention; access to raw vs derived data; poisoning of ingested sources |
| Desktop/CLI/mobile | local storage of secrets, IPC/URL-scheme surfaces, update integrity, filesystem/permissions scope |

A diff can cross sets (an AI feature behind a web endpoint takes both). For each set, confirm the
current official edition of its taxonomy — when citing it in a finding or maintaining this skill,
never from memory, and do not preserve old categories; the tables here are lenses, not tickboxes.

## When

The router/plan records this overlay as soon as the scope or diff touches auth, authorization,
external input, queries, secrets/PII, uploads, network/URLs, dependencies/build, integrity,
logging/alerting, or failure handling. Review can promote it when it discovers an unanticipated
surface.

## Scope

- task not yet committed: the full working tree, including staged/untracked;
- final candidate: `base-sha..candidate-head`;
- read-only request: an explicitly delimited range/PR, without creating state.

List inputs, actors, trust boundaries, assets, and external effects. Do not review the whole repo
by reflex, but follow a chain called from the diff when that is necessary to prove authorization
or sanitization.

## OWASP Top 10:2025 — the web/API lens set

Baseline: [OWASP Top 10:2025](https://owasp.org/Top10/2025/0x00_2025-Introduction/).

| # | Category | Question for the diff |
| --- | --- | --- |
| A01 | Broken Access Control | Authorization per object/action? IDOR? SSRF/internal access controlled? |
| A02 | Security Misconfiguration | Defaults, debug, CORS/headers, permissions, or fail-open? |
| A03 | Software Supply Chain Failures | Dependencies/build/publish necessary, pinned, and with provenance/integrity? |
| A04 | Cryptographic Failures | Secret/data in the clear? Algorithm, keys, storage, and transport adequate? |
| A05 | Injection | Does input reach SQL, shell, template, LDAP, or an interpreter without parameterization/escaping? |
| A06 | Insecure Design | Were trust boundaries, abuse, rate/size limits, and business rules modeled? |
| A07 | Authentication Failures | Session/token, expiration, rotation, brute-force, and recovery correct? |
| A08 | Software or Data Integrity Failures | Does deserialization, an update, an artifact, or data cross a boundary without integrity? |
| A09 | Security Logging & Alerting Failures | Does the event produce a log without secrets/PII and an actionable alert? |
| A10 | Mishandling of Exceptional Conditions | Do errors, timeouts, retries, partial failures, and abnormal states fail safely? |

Load only the categories touched. OWASP is a taxonomy of lenses, not a list to tick without
evidence.

## Finding and proof

For each suspicion:

```text
category + severity
file:line
precondition → input → boundary → effect → impact
observed evidence
minimal fix
test/check that fails before and passes after, when automatable
```

Without a plausible path, downgrade or withdraw it; do not invent an exploit. A new dependency
requires an official source and an available scanner/lockfile, without claiming CVE absence when
the lookup never ran.

## Security verdict

The final review (`pelizzai-review` → "Final branch review") always returns this verdict, in
addition to the spec and quality/evidence verdicts, over the exact range
`base-sha..candidate-head` — a reviewer that skips it would leave "no security surface" as a
silent assumption instead of a checked fact. This section owns its format; the review's template
only points here. The per-task review stays conditional: it triggers this overlay when the diff
touches a sensitive surface.

```text
### Security verdict
Surfaces touched: each §When item the range touches, with the paths; when none, say so AND list
                  the items checked (auth, authorization, external input, queries, secrets/PII,
                  uploads, network/URLs, dependencies/build, integrity, logging/alerting,
                  failure handling)
Lenses applied:   the lens set per surface (§Choose the lens set by the surface)
Scanner evidence: per category — secrets, dependencies, SAST — command + output + exit code, or
                  `UNVERIFIED — no scanner the project runs`
Register:         entries read for the touched surfaces (§Risk acceptance), each with its expiry
                  state — or `none`
Findings:         each in the §Finding and proof format, with severity — or `none`
Verdict:          pass | blocked | pass with accepted risk
```

- **No sensitive surface:** the verdict is `pass`, carrying the surface list — a bare "no security
  impact" names nothing the next reader can check.
- **Sensitive surface:** apply that surface's lenses, load only the categories touched, and give
  every finding the full proof. Critical/High (§Lifecycle) make the verdict `blocked`.
- **`pass with accepted risk`:** only when every finding that would otherwise block has a valid,
  unexpired acceptance in the §Risk acceptance format.
- **Scanners:** run only what the project already runs — read it from the CI config,
  `pelizzai/profile.md`, `pelizzai/data/verification-standard.md`, and the manifest scripts; in
  source mode, from the repo's real scripts. Run each on the range or the touched files and paste
  command, output, and exit code. A category with no scanner is stated as an UNVERIFIED
  limitation: it does not block by itself, and the verdict carries it as a limitation. A scanner
  the project does run that failed to execute is not a category without a scanner — the run
  failed, so report it and fix or rerun it. Never install a scanner, and never claim the absence
  of a CVE or a secret without the run.

## Lifecycle

A security fix changes the candidate: implement before the seal, run the proof, consolidate, and
reopen the affected categories/reviews. Critical/High block `validated-head`; the only way past
one without a fix is a risk acceptance (below). `pelizzai-finish` never runs this overlay.

## Risk acceptance

Accepting a risk is the owner's decision (`pelizzai-interview` closes it), never the harness's:
the acceptance is the user's explicit answer in chat — never inferred, never given by an agent.
A member under a closed briefing returns the finding to the coordinator instead. Record it in
this format, so that the next reader can tell what was accepted and when it lapses:

```text
id + title:  a short identifier and a one-line title for the entry
finding:     category + severity + file:line
risk:        what is accepted, in one sentence
accepted by: the user's explicit answer in chat (who, when)
reason:      why it is accepted now
mitigation:  what limits the exposure meanwhile
expires:     YYYY-MM-DD
covers:      the surface and paths this acceptance applies to
```

An acceptance past its `expires` date no longer holds: the finding blocks again in the next review
that touches the same surface. No script checks the date yet, so the reviewer compares it with
today's date for every register entry it reads. The same comparison runs at two later points:
`pelizzai-verify` checks the `expires` date of every acceptance the delivery relies on before it
seals, and `pelizzai-finish` checks again at its closeout gate (§1) — a review can pass
days before the delivery lands. An expired acceptance goes back to the user: renew it with a new
date, or fix the finding. Renewing is a new acceptance by the user, written
as a new entry — never an edit of the old date, which would erase what was accepted and when.

The durable record is `pelizzai/data/risk-register.md` in a consumer — versioned, created from
[templates/risk-register.md](templates/risk-register.md) on the first acceptance, and read by
every security review or verdict for the surfaces it touches. In source mode the record is the
native execution record; never create `pelizzai/`, and paste the entries of that record to the
reviewer, which has no other way to see them.

Writing the entry changes the candidate, so it follows the fix cycle: write it BEFORE the seal,
commit it (consumer), invalidate `validated-head`, and reopen the final review over the new HEAD.
The new verdict reads the entry and only then may be `pass with accepted risk`. The entry is
reviewed delivery content, sealed with the rest; it is not part of `pelizzai-finish`'s closure
allowlist.

## Red flags

```text
- A late offer in `pelizzai-finish`.
- A ten-category checklist unrelated to the diff.
- A theoretical critical finding without boundary/path.
- Approving input/authorization without following the data to the enforcement point.
- Consulting CVEs/dependencies from memory.
- Fixing after validated-head without invalidating the seal.
- A security verdict with no surface list, one that claims a scan that never ran, or one that
  honors an expired acceptance.
```

## Integration

It is an overlay of the router/`pelizzai-plan`/`pelizzai-execute`/review and composes with domain
skills. Use Evidence Synthesis when logs/scanners/sources diverge; do not turn the taxonomy into
universal reasoning.
