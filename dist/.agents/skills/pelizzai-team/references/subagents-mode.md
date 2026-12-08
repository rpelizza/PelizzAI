# Subagents Mode (fallback) — mechanics

Use when Agent Teams is not available, or when the members only need to report (no dialogue). Here **the coordinator is the entire infrastructure** that Agent Teams would provide natively. The coordination protocol (HARD-GATE, roster, briefing, verification) is in SKILL.md and is the same in both modes; this file holds only the mechanics.

**Mechanics:**

- **Tool:** inspect the session's agent API using `pelizzai-execute`'s capability contract.
  Context inheritance, persistence and messaging vary; do not assume agents terminate on return.
- **Types and write capability:** map reading/investigation and writing roles to capabilities
  confirmed in this API. Claude Code's `Explore`/`Plan` and `general-purpose` are examples only
  when exposed; other hosts may use different names or permission models. Never invent an
  `agentType`. A writer needs demonstrated write tools; reviewers receive read-only scope.
- **Parallelism:** dispatch independent members through the API's supported concurrent calls.
  Several `Agent` calls in one message apply only where that tool exists. Read-only parallelism
  is the default; concurrent writers still require the isolation and ownership checks.
- **Simulated communication (the coordinator as router):** only when the API lacks messaging,
  simulate dialogue in **rounds**:

```text
Round 1 — production:    each member executes its front and returns the deliverable.
Round 2 — confrontation: the coordinator spawns a NEW subagent with the same role and injects,
                         in the prompt, the full briefing PLUS the relevant outputs of the others,
                         asking it to refute, agree, or adjust (simulates the "scientific debate").
Round N — convergence:   stop as soon as the positions stabilize.

Caution: when the API starts fresh agents, there is no continuity across rounds. Each round and each verifier is a
NEW SPAWN, with no memory of the previous round and no access to the others' work — the coordinator
must re-inject everything into the prompt. Cap the confrontation rounds (typically 1–2) and apply
the effort budget: more rounds only if they reduce real risk.
```

- **Adversarial cross-check:** spawn **skeptical verifiers** whose only job is to try to **refute** the findings/implementations. Since the verifier is stateless, **paste into its prompt the artifact to refute**. Keep a finding only if it survives.
- **Avoiding file conflicts:** assign **disjoint files** per member. What parallel writing may do
  depends on the isolation ratified in the gate: under `isolation: branch`, one writer at a time and
  the coordinator applies the contributions serially (parallelism stays with
  investigation/reading/review); under `isolation: worktree`, fronts with **disjoint paths** may
  write in parallel inside the task's single worktree. In neither case are Git/the index, the
  review-package, or the shared directory transactional — which is why review, stage, commit,
  and cursor remain serialized by the coordinator.
- **Task list:** it is **your** roster (there is no native shared list) — update it every round.
- **Synthesis:** the coordinator integrates the deliverables and crosses the divergences via *evidence synthesis*, with *verification* as auxiliary.

> To delegate to a **single** isolated subagent (not a team), use the sibling skill `pelizzai-subagents` (the canonical home of that pattern).
