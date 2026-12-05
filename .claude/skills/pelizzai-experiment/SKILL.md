---
name: pelizzai-experiment
description: "Answer a feasibility question with a throwaway experiment. Use for 'can we', 'is it possible', 'spike', 'prototype', 'proof of concept', 'quick and dirty is fine'. The output is an answer, not code you keep. Also an overlay when such a question arises mid-route."
---

# PelizzAI Experiment

## Goal

A prototype is **throwaway code that answers a question** — and the question decides the format.
Buy information with the smallest possible experiment: **one** question per prototype; when the
answer appears, it ends.

**Announce**, in the conversation's language: that you are using PelizzAI Experiment to answer `<question>` with a throwaway experiment. Everything this flow says to the user — questions, proposals, evidence, verdicts, confirmations, closeouts — follows the conversation's language, even when this skill is read in isolation.

## Gate

Use only when:

```text
[ ] there is a material, falsifiable uncertainty;
[ ] analysis, prior art, or a smaller test cannot answer at lower cost;
[ ] the answer can change the design;
[ ] there is a stop criterion and a destination for the code.
```

The items above are the suitability test (deciding that a spike is the right move remains your
job); on their own they do **not** authorize writing the experiment. A throwaway prototype is a
structural decision and requires the **user's explicit approval**, ratified at the right gate — not
at the skill's internal gate:

- with discovery/plan → propose the spike at the discovery gate (`pelizzai-discovery`) or at the post-plan setup gate;
- writing track without a plan → include the spike in the head skill's kickoff confirm.
- the spike IS the request (router row `spike`) → the route below: the compact confirm is the kickoff.

Recommend and wait, in the conversation's language (the quoted shape below is the CONTENT, not the
wording): ask whether you may spend `<timebox>` on a throwaway spike to answer `<question>`, with
`destination: <delete|absorb|turn into a task>` named. Without a "yes", do not write the experiment.

## Spike route (head skill)

When the router lands here directly — the request IS the feasibility question ("can we", "is it
possible", "would X work here") — this skill owns the whole route. The router does not issue its kickoff block for a spike with a
stated question (a third exception, with tweak and bug; an open-contract or promoted spike stays at
the router's gate): the kickoff collapses to the cheapest **legitimate** form —
this skill's compact confirm **is** the kickoff, one stop before the first write, never two. An
experiment writes code, so the affirmative stays mandatory, but it is ONE compact line, never a spec
or a plan:

```text
Kickoff: spike on branch spike/<slug> @ <base-ref> (<short-sha>) — question: <question> · probe: <what will be built> · isolation: branch · mode: inline · timebox: <cap> · destination: delete (default) | absorb | task. Ok? (overrides: worktree · subagents/team · different name/base · different destination)
```

When the route will dispatch a subagent, its model and effort travel inside this same line (`subagent <role>: <model>/<effort>`, recommended one first, no extra stop) and are recorded per `pelizzai-execute` → `references/task-cycle.md` §8; an inline route adds nothing.

After the "ok": `pelizzai-isolate` creates the branch; then record `kickoff: ratified <YYYY-MM-DD>`
(with isolation/mode/timebox/destination) in the consumer state or, in source mode, in the native
execution record — this skill owns the marker on this track, as quick-fix and diagnose do on theirs
— BEFORE the first probe write; then build the minimum probe → run it → read the output →
answer. The route's deliverable is the **answer with its evidence**, not the code. Close out below
applies in full — including the possibility that the honest answer is "no spike needed: the code
already shows X" (reading first is part of the probe).

Under a closed briefing (SUBAGENT-STOP / TEAM-MEMBER-STOP), do not produce route analyses or open gates: apply the briefing and escalate to the coordinator whatever requires a decision.

A prototype writes: go through `pelizzai-isolate` first. Use an ignored temporary path or a
prototype path the project has already adopted. Source mode never creates `pelizzai/` runtime;
prefer system temp or native structure. Do not include unnecessary secrets/real data.

## Choose the form by the question

| Question | Likely experiment |
| --- | --- |
| State/rule/algorithm | minimal script/CLI with cases that discriminate between the models |
| Integration/feasibility | thin spike at the real boundary, sandbox/fixture, and an explicit timeout |
| UI/flow | one or more variants only when there are real alternatives; `pelizzai-interface` overlay and plausible content |

Do not force several “radically different” variants when one hypothesis is enough. Do not use UI to
answer a domain question, or a mock to remove precisely the boundary being tested.

## Experiment contract

This is the record written **after the yes**, before coding, in the plan/execution record. Question, timebox, and destination are copied from the confirm line the user just answered (never asked twice); the other fields are filled by you from what you know of the question:

```text
question
hypothesis/material alternatives
observation that confirms or refutes
timebox/maximum cost
what will deliberately lack production quality
destination: delete | absorb | turn into a task
```

Implement the minimum that runs. “Throwaway” cuts polish and abstraction; it does not remove basic
security or the proof that answers the question. Run the scenario, preserve output/limitations, and
stop at the criterion.

## Close out

1. Summarize evidence, answer, and confidence; inconclusive is a valid result.
2. Update the native design/plan with the decision. An ADR only if authorized, with the correct
   path, and passing the `pelizzai-domain-modeling` criterion; never record automatically in `pelizzai/`.
3. Delete the throwaway code, or absorb only the parts that go through the normal
   implementation/test/review cycle. Never commit on the spike branch the `pelizzai/data/history/`
   stamp written by the previous delivery's reconciliation: the default destination deletes that
   branch and the stamp would go with it. Leave the stamp uncommitted, so it travels in the working
   tree into the commit of the next real task (as `pelizzai-quick-fix` and `pelizzai-diagnose`
   include a pending history file). For the same reason, a spike that carries a pending stamp stays on
   `isolation: branch`: the move to a worktree (`pelizzai-isolate` §6) would checkpoint the stamp on
   the spike branch.
4. Confirm that no prototype, sensitive fixture, dependency, or temporary flag remains before the
   final review/seal.

## Red flags

```text
- A prototype without a falsifiable question.
- Becoming a mini-product with polish, abstractions, and scope creep.
- Keeping experimental code without an explicit decision.
- Declaring feasibility using a mock that removes the real risk.
- An automatic ADR, or consumer runtime in source mode.
- Skipping frontend on a visual prototype, or treating it as final production QA.
```
