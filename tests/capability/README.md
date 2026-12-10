# Capability probes (Claude Code)

Seven probes that ask the installed Claude Code what it actually does, so the
harness designs against observed behavior instead of documentation alone. They
are **paid** (every probe calls `claude -p`) and are **not part of the gate**.

```bash
node tests/capability/run.mjs --evidence <dir out of Git> [--cap 5] [--only 1,3]
```

- `--evidence` receives the raw stream of every call, copies of the
  transcripts the hook payloads point to, a `ledger.jsonl` with the cost read from each `result` event,
  and one `probe-<n>.result.json` per probe. Keep it out of Git: the stream's
  init event names the user's plugins, skills and paths.
- `--cap` (default 5, in US dollars) is checked before each call against the
  ledger plus that call's `--max-budget-usd`, which is not a hard limit (one
  call ended slightly above it), so the cap is the guard.
- A call's cost is the sum of `model_usage_since_last_result` over its
  `result` events. `total_cost_usd` is cumulative per session, `--resume`
  included, so summing it over-counts. A call that times out or ends without a
  `result` per message sent (a multi-turn call needs one per turn) is charged at
  least its whole budget and fails the probe.
- An evidence folder whose real path is inside the repository is refused
  unless Git ignores the whole folder and tracks no file in it (a folder whose
  files are ignored one by one, as with `/ev/*`, is refused too); every write
  uses the real path. One run per evidence folder: a
  `run.lock` file keeps a second run out until the first ends. The ledger stays at the
  folder's root and adds up across runs; each run writes its artifacts to its
  own timestamped subfolder, named in every ledger line. That subfolder is
  private to the current user: mode 0700 on POSIX, and on Windows a new ACL,
  not inherited, with full control for the current user only. The root, which
  holds the ledger and the lock, is created the same way when missing; an
  existing root is refused if anyone but the current user, SYSTEM and
  Administrators can write to it (on POSIX, if it has group or other bits).
- Copied transcripts hold the context Claude Code loaded, the user's global
  CLAUDE.md included; that is why the evidence folder stays out of Git. Probe 7
  compares the global heading in memory, runs with `--no-session-persistence`,
  and writes no raw stream: only its structured summary is kept.
- Each probe builds a throwaway project in the system temp folder with its own
  `.claude/settings.json`, whose hooks record every payload to `.probe/log/`.
  The child process runs without the parent's `CLAUDE*`/`ANTHROPIC*` variables
  and, unless the probe says otherwise, with `--setting-sources project,local`.
  Sessions are persisted (the probes read their transcripts), so each run
  leaves a session under the user's Claude Code projects folder.
- Verdicts come from hook payloads, transcripts and the stream, except where
  only the model can report: probe 6 reads its final answer, and probe 7
  compares the `CLAUDE.md` heading the model quotes. Probe 4 records the
  canaries the model lists back but does not count them.

| # | Probe | Question |
|---|---|---|
| 1 | `1-subagent-events.mjs` | Which hook events fire when a subagent starts and stops, with which fields |
| 2 | `2-subagent-input-rewrite.mjs` | Can `PreToolUse` rewrite the request a subagent receives |
| 3 | `3-skill-paths-in-subagent.mjs` | Does a skill with `paths` reach a subagent that touches a matching file (main-session control) |
| 4 | `4-additional-context.mjs` | Which events deliver a hook's `additionalContext` (one canary per event) |
| 5 | `5-model-in-hook.mjs` | Which payloads carry the model id; foreground versus background subagent |
| 6 | `6-headless-user-answer.mjs` | How a headless run receives the user's answer (`--resume`, `--continue`, stream-json input, the question tool) |
| 7 | `7-isolated-profile.mjs` | Is there a launch that isolates the user's global configuration and keeps the login |

Known traps the probes account for:

- In a folder that was never trusted, `-p` ignores the project's
  `permissions.allow` (stderr says so) while its hooks still run. A probe that
  needs an edit sees it denied; read the denial from the tool result before
  calling a feature broken.
- Probe 7 never reads or copies credentials. It compares the first heading the
  model quotes from a user-level `CLAUDE.md` with the file's heading locally
  and reports only whether they match.
