# Execution capabilities

Read before recommending isolation or an execution mode. Recheck after changing platform,
checkout or runtime. Record evidence in the task record; a platform name is not evidence.

| Capability | Evidence needed | If unavailable or unknown |
| --- | --- | --- |
| Task worktree | Git supports it, project policy permits it, dependencies/config can be reproduced, ports/databases/volumes can be isolated | Use a branch in the current checkout |
| Delegation | A callable agent tool is available and authorized in this session | Implement inline and declare review limitations |
| Concurrent writers | Task worktree is feasible and selected; disjoint owned files; shared services and integration serialized | One writer: inline coordinator |
| Team coordination | Delegation plus actual messaging/lifecycle tools and a task needing coordination | Do not offer team implementation |
| Independent review | Read-only agent, contract and raw diff; clean context when supported | Declare self-review; never call it blind |

Offer only feasible implementation modes. Without a feasible task worktree, offer inline
implementation, optionally with independent read-only research/spec/quality review if delegation
exists. Read-only agents do not need worktrees. Do not create a worktree solely to unlock a menu.
The same framework is not a blocker; shared runtime resources or project policy can be.

Before delegating, determine whether context is inherited, whether agents can communicate,
whether they persist, and whether model and effort selection is supported. Do not generalize one
client's Agent/Task API to another. Dispatch with the model and effort the user ratified per role
(task-cycle §8); without a ratified answer, reopen that role's question (task-cycle §8). When the
platform cannot select model or effort for a role, follow the same section: say so once, record it.
Use fresh context for blind review when the API allows it; disclose inherited context otherwise.

Separate installation from execution: hook file present, registered in the correct event/matcher,
trusted by the host, and observed firing are four different claims. Record only proven claims.
Codex hooks use `.codex/hooks.json`; Claude Code uses `.claude/settings.json`. A changed Codex
definition requires renewed trust in the host; never grant or bypass trust from the installer.

For a required user decision, follow `pelizzai-interview`: Codex numbered chat options followed
by end of turn; Claude Code's blocking question tool when available. An asynchronous return
does not contain a user's answer.

## Execution modes: tie-breaker and recording

There is no universal ranking; use the least coordination that preserves quality. The three-row
mode table lives in `pelizzai-execute` SKILL.md.

**Tie-breaker:** team when members need to talk/negotiate dependencies; subagents when each unit
only needs to report; inline when the work is short and serial. Parallelism alone does not
require team. Inline is an adequate choice, not an inferior fallback.

Record the mode in the consumer `state.md` or the native execution record
(`execution-mode: team | subagents | inline`).

- **Team** (`pelizzai-team`): use when fronts need to coordinate dependencies. The lead delegates
  briefings with domain + overlays and synthesizes. Investigation is always parallelizable;
  writing follows the ratified isolation (below). Review, cursor, and commit are serialized by the
  coordinator in every case.
- **Subagents** (`pelizzai-subagents`): one **fresh subagent per task**, dispatched by the
  coordinator, with isolated context. The coordinator routes, dispatches the one review at the
  task's recorded depth, and consolidates. Continuous execution between tasks; no per-task pause.
- **Inline**: for a small, sequential plan, the coordinator executes in its own session following
  the same cycle.

In any mode, "go all the way" authorizes executing the ratified plan **without asking permission
at every task**; it does not authorize filling product gaps — a material gap interrupts the loop
(task-cycle §0). Record `phase: blocked`/a pending item when the front cannot continue without
the answer.

## Isolation and parallelism

As the user ratified at the gate. The shared working tree does NOT isolate agents from each
other — this rule serializes, not Git:

```text
- isolation: branch → ONE integration working tree, ONE writer at a time. The coordinator applies
  the writes serially; parallelism stays with what does not write (investigation, reading, review,
  decomposition). Before the per-task review, quiesce writers and generate
  `review-package --working-tree`, which must represent only the task under review.
- isolation: worktree → fronts write in parallel INSIDE the task's single worktree, as long as
  they touch DISJOINT PATHS. Disjointness is the CONDITION, not advice: a real conflict proves
  the pair was not disjoint — replan the decomposition instead of forcing it.
  Never one worktree per agent.
- Review with parallel writing in progress (worktree): the working tree contains WIP from OTHER
  fronts. (a) scope the package to the paths of the front under review; (b) instruct the reviewer
  to IGNORE changes outside them (they are not "extras" of this task — they belong to another
  front); (c) for the test evidence, run the front's subset or quiesce the others before the full
  suite — an intentional RED from another front does not fail this task.
- Under any isolation, review, stage, commit, and cursor are serialized by the coordinator.
```
