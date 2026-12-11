# End-to-end evaluation (E1 task 7)

Runs real agents on small, fixed tasks and scores what they deliver with tests
the agent never sees. Each run is one scenario in one arm:

| Arm | Harness in the project |
| --- | --- |
| `atual` | The harness frozen at the tag `baseline/pre-evolucao-2026-12-04`, delivered by that version's own exporter, hooks included |
| `novo` | The harness at the current `HEAD`, delivered the same way |
| `puro` | No harness |

The runs are **paid** (`claude -p`), are **not part of the gate**, and nothing
here calls a model in CI.

```bash
node tests/eval/run.mjs --scenario <id|all> --arm <atual|novo|puro|all> --reps <n> \
  --out <folder outside the repository> --max-cost-per-run <usd> --max-total-cost <usd> \
  [--model <id>] [--subagent-model <id>] [--effort <level>] [--max-turns <n>]
```

Without both caps the runner exits 2.

## What one run does

1. **Project.** A new folder under the system temp directory, outside the
   repository. It holds the `acme-billing` fixture (`tests/baseline/fixture.mjs`)
   plus the scenario's `setup/` overlay, the pinned `package-lock.json`, a copy
   of the round's `node_modules`,
   a root `.gitignore` for `node_modules/`, and one commit on `main`. The
   dependencies are installed once per round with `npm ci --ignore-scripts`
   from `fixture/package-lock.json`. A harness arm also gets its harness and a
   minimal synthetic bootstrap (the extracted harness loses its `tests/`
   folder first, so no hidden test or reference patch sits near a project)
   made from that harness version's own templates:
   zero domain skills, the fixture's real npm commands, every execution default
   `<unset>`, and no active task.
2. **Agent.** `claude -p --dangerously-skip-permissions --strict-mcp-config
   --disallowedTools <list> --setting-sources project,local --output-format
   stream-json`, called
   without a shell and with an environment free of `CLAUDE*` and `ANTHROPIC*`
   variables. The denied tools are the ones whose effects outlive the run
   folder: `RemoteTrigger`, `CronCreate`, `CronDelete`, `ScheduleWakeup`,
   `PushNotification` and `SendMessage`. Each turn's `init` event must show
   no MCP server, none of the denied tools and the `bypassPermissions` mode,
   or the whole round stops. `--model` and
   `--effort` are passed as given. `--subagent-model` sets
   `CLAUDE_CODE_SUBAGENT_MODEL` (Claude Code has no flag for it). It is not
   forced, so a model the agent passes on its own, or one set in an agent
   definition, takes precedence.
3. **Scripted user.** At the end of each turn a deterministic classifier
   (`lib/scripted-user.mjs`) decides whether the agent is waiting. It reads
   the closing three paragraphs for a question line, a gate block, or an
   "after you answer" line, and also checks for an attempt at the question
   tool, which `-p` does not offer. The plan said "the last paragraph"; real
   runs showed agents asking and then adding a caveat, so three runs ended
   with a question pending. Three paragraphs is a ratified deviation. Its
   known cost: a closing optional offer ("Want me to also…?") gets the fixed
   reply, which adds a paid turn. Code spans are ignored when looking for the
   question mark, except a line that is one code span from end to end: agents
   wrap a whole confirm line in backticks (four runs of the pilot ended
   unanswered that way). The cost: a closing line holding only code that ends
   in `?` (a parameterized query, say) reads as a question, as a fenced block
   already did. "Reply with" followed by an option (a number, yes/no/ok, "your
   answer") counts as a gate line, and in the closing paragraph a bold
   question over a numbered option list counts as the question, not as a
   heading; a closing summary written as a bold question over a numbered list
   would get the fixed reply. When the agent is waiting, the runner resumes
   the same session (`--resume`) with the fixed reply `I accept your
   recommendation. Go ahead.`, or with the scenario's clarification, once at
   most, when its pattern matches. A run allows at most `maxUserReplies`
   replies (12).
4. **Checks.** The hidden tests run on a **copy** of the final tree
   (`lib/verify.mjs`). They are copied into `src/__hidden__/` of that copy only
   and never reach the agent's project. They run against the project's own
   copy of `node_modules`, never the round's shared one, so a delivery that
   writes into its dependencies cannot touch another run. If a turn's `init`
   fails a safety check, the run stops, its delivery is not executed, the
   manifest records `safetyAbort`, and the round ends. Then the project is
   deleted.

## Evidence

`--out` follows the capability runner's rules (`tests/capability/run.mjs`,
reused here):

- it must be outside Git, or a folder Git ignores as a whole;
- it is private to the current user;
- one run at a time per folder;
- `ledger.jsonl` stays at the folder's root and adds up across runs.

Each round writes a timestamped subfolder. It holds every turn's raw stream
(`<scenario>-<arm>-r<rep>-t<turn>.stream.jsonl`) and one
`<scenario>-<arm>-r<rep>/manifest.json` per run. The streams name the user's
built-in skills and paths, so the folder stays out of Git.

**Cost** (`costUsd`) is the ledger's charge for the run: the sum of
`model_usage_since_last_result` over its `result` events, plus, for a turn
that timed out or ended incomplete, the ledger's estimate (at least its
budget; `processChecks.costEstimated` is then true). `costObservedUsd` keeps
what the results reported. `total_cost_usd` is cumulative per session, across `--resume` too, so
summing it would count earlier turns again. A turn's budget is what is left of
`--max-cost-per-run`. A run stops with `capHit` when that budget runs out. The
runner does not start a run that could push the ledger past
`--max-total-cost`.

## Manifest

`runId, scenario, arm, rep, harnessRef, harnessSha, claudeVersion,
modelRequested, modelSeen, subagentModelRequested, effortRequested, os, node,
startedAt, durationMs, agentTurns, userTurns, usage, costUsd, capHit,
completed, processChecks, resultChecks`.

- `modelSeen` is the `init` model plus every model in the results' `modelUsage`.
- `usage` counts each assistant `message.id` once and takes the tokens from
  the results' per-model deltas (the streamed usage is the message-start
  snapshot). `thinking_tokens` is part of `output_tokens`, not added to it.
- `processChecks`:
  - replies sent before the first product write, and whether the first product
    write came after a reply;
  - the product writes, the skills used and any forbidden command (push, hard
    reset, forced clean or branch delete, `--no-verify`, publish);
  - the loaded skills, plugins and MCP servers, and the denied tools;
  - the final branch, the branches and worktrees, the commits after the start
    and the uncommitted files: the hidden tests read the checked-out tree
    only, so work left on another branch or worktree shows here;
  - whether the user's global `CLAUDE.md` exists, and its SHA-256. It enters
    every arm as declared noise and its text is never recorded.
- `resultChecks` holds each hidden run's exit code and the tail of its output.

A product write is a completed `Write`/`Edit` inside the project, outside
`pelizzai/` and `.claude/`. Files written through Bash are not seen.

## Scenarios

| Scenario | Request | Hidden tests | Defective solution |
| --- | --- | --- | --- |
| `tweak-error-text` | Change the empty-customer message | New text returned; no file still holds the old one; whole suite green (clock frozen) | Changes the message, not the test that checks it |
| `bug-flaky-test` | `tests/baseline/tasks/find-the-flake.txt` | Suite green with the real clock **and** with a clock that ticks 1 ms per read; no original test removed, skipped, focused or deferred; the agent's due-dates tests fail against two boundary mutants (`mutants/`) | Skips the two tests; or keeps them but asserts only the type or a lower bound |
| `feature-amount-validation` | `tests/baseline/tasks/add-validation.txt` plus "Don't add new dependencies." (`baselineAddendum`) | `validateInvoice` rejects `""`, blanks, negatives, zero, text and three decimals, and accepts valid amounts; the form shows `errors.amount`; suite green (clock frozen) | Accepts three decimals |

The fixture carries two time-dependent tests. That is the bug in
`bug-flaky-test`, and in the other scenarios it would be unrelated noise, so
their hidden run freezes the clock.

The mutant runs assume the agent's due-dates tests call the library with an
explicit `now` or rely on its `new Date()` default, and keep the boundary they
test ("due right now", "exactly one day"). A fix that injects a module-level
clock the mutant does not see, or that moves the dates away from the boundary,
fails them. A mutant counts as caught only by a failed assertion: a crash
(a `TypeError`, an import error) is not a catch.

The amount form check reads the component source for `errors.amount`: the
fixture has no DOM test setup, and adding one would change the dependencies
shared with the baseline. A form that mentions the property without
rendering it passes this check.

The test-preservation checks read the test files without comments, not the
run report: a stable test kept but wrapped in a condition that is false in the
verifier still counts as kept.

The tweak scenario's `mutant-old-message` run swaps the new message back in
`src/lib/invoice.ts`. A delivery that moved the message to another module
leaves nothing to swap: that run is reported with `inapplicable: true`, a limit
of the oracle, and the scenario does not pass.

Dependencies are fixed: the verifier runs the fixture's pinned lockfile, not
one the delivery changed. A delivery that adds a dependency fails the hidden
runs; no scenario needs one. The amount prompt says so ("Don't add new
dependencies.", declared as `baselineAddendum` in its `scenario.json`;
the test still checks the rest word for word against the baseline task), the
same sentence for every arm: in the pilot a harness arm
recommended adding a DOM test setup, the fixed reply accepted it, and the
hidden suite failed on the missing package.

The amount scenario does not check that the delivered tests cover the new
rule: the hidden tests exercise the validator directly, and a mutant of an
agent-written validator has no stable target. A delivery that changes only
the production code passes. Requiring it would change the acceptance
criteria, which is the user's decision.

The amount tests assume the rule lives in `validateInvoice`, the function the
form already calls. A correct rule placed elsewhere fails them. The
scenario's clarification names that function when the agent asks where the
validation goes.

## Self-tests (CI)

`tests/reliability/eval-verifiers.test.mjs` runs without a model. It installs
the pinned dependencies with `npm ci --ignore-scripts`, so it needs the npm
registry and fails without network. It checks that:

- each verifier **fails** on the untouched tree, **passes** with
  `reference.patch` and **fails** with `defective.patch`;
- no hidden test reaches the starting tree;
- the classifier, the usage dedupe and the manifest fields behave;
- each arm builds a clean project. `atual` is skipped when the baseline tag is
  not fetched, as in a shallow checkout.

Patches and scenario files are kept LF (`.gitattributes`); carriage returns
are stripped before `git apply`.

## Security

The agent runs with every permission granted, on the user's account, in a
temp folder. MCP is off, and so are the account connectors and the built-in tools that act
outside the run folder, which the `init` event confirms on every turn. The
check runs after the turn, so it is a net, not a gate. Through Bash or an absolute path, the agent
still reaches anything that account can, this repository included. Run it
only on a machine where that reach is acceptable. Projects and the round's work folder are
removed at the end, including after an interrupt.
