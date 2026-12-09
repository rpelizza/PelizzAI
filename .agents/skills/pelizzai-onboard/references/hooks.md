# Hooks — offering and installing

Read when offering or installing the opt-in hooks (SKILL.md §6). The offer rules (identify the
host, read-only `--check` first, one by one with confirmation, never impose) stay in the body.

- **Cadence hook** (`pelizzai-cadence.mjs`/`.ps1`, `UserPromptSubmit`): non-blocking reminder to
  review the domain skills (see `pelizzai-skill-lab` →
  `references/domain-skill-maintenance.md`); a no-op without a ledger.
- **Git guard hook** (`pelizzai-guardrails.mjs`/`.ps1`, `PreToolUse` matcher `Bash|PowerShell` in Claude Code): blocks,
  before they run, `push --force` (except `--force-with-lease`), `reset --hard`, `clean -f`,
  `branch -D`, `checkout .`, and `restore .` — executable enforcement of the fail-closed gates
  that, without it, depend only on model obedience.
- **SessionStart hook** (`pelizzai-session-start.mjs`/`.ps1`, matcher
  `startup|resume|clear|compact`): re-injects the harness entry point (core → router), warns of an
  active task in `state.md`, and recaps the already-ratified execution policy — most valuable on
  `clear` and on platforms that do not re-inject the always-loaded entry point.
- **Writegate** (`pelizzai-writegate.mjs`/`.ps1`, `PreToolUse` on the matchers
  `Write|Edit|MultiEdit|NotebookEdit` **and** `Bash|PowerShell` in Claude Code): fail-closed safety net that blocks product
  writes on a protected/detached branch (Rule A) and, in a consumer, while `kickoff: ratified` is
  not yet recorded in `pelizzai/data/state.md` (Rule B — skipped in source mode, where the marker
  lives in the native execution record) — it moves the invariant "isolation before the first
  write" from model obedience to executable enforcement.
  It does NOT enforce the greenfield approval steps: the kickoff menu remains the harness's, not
  the hook's. Fail-open on any error of the hook itself (always exit 0 when it cannot decide).

Only edit settings after confirmation, and respect the granularity of the answer: use
`node scripts/install-hooks.mjs --platform <host>` when the user accepts all four. If they accept only a subset, use
`--only <ids>` (`guardrails`, `writegate`, `cadence`, `session-start`, comma-separated) and pass
the same `--only` to `--check` and `--remove` — never batch-install what was not accepted, and do
not hand-edit the platform settings for a subset the installer already handles in its canonical
form. `--only` is additive (it does not drop a hook the user had already accepted), bare `--check`
is an inventory in which a deliberate partial install is not a failure, and `--check --only <ids>`
turns into a turnstile that requires those hooks to be registered (it checks presence, not exclusivity: other hooks may be registered too). The installer merges
`.claude/settings.json` (Claude) or `.codex/hooks.json` (Codex) without overwriting existing
hooks/permissions and is idempotent. Codex uses a native `apply_patch` matcher and resolves scripts
from the active Git root, including when the session starts in a subdirectory. Install at the Git
root with Git and Node on PATH; migrate legacy absolute-path commands by reinstalling only the
previously accepted hooks. Registration is not host trust or proof
of dispatch: Codex requires project and definition trust in the host. Explain that step without
granting or bypassing trust, then observe a harmless invocation before claiming the hook works.
The export flag `--install-hooks` retains Claude as its default; use the platform installer for Codex.

`PreToolUse` has **two** groups: the writegate also runs on the shell tools to catch writes made
through the shell. In Claude Code the shell group covers both the Bash and the PowerShell tools
(matcher `Bash|PowerShell`; Codex keeps `Bash` and `apply_patch`). This is the Claude Code
registration shape:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell",
        "hooks": [
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-guardrails.mjs\"" },
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-writegate.mjs\"" }
        ]
      },
      {
        "matcher": "Write|Edit|MultiEdit|NotebookEdit",
        "hooks": [
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-writegate.mjs\"" }
        ]
      }
    ]
  }
}
```

Cadence and SessionStart live on their own events (`UserPromptSubmit` and `SessionStart` with
matcher `startup|resume|clear|compact`).

**Migration note (a Claude Code install registered with matcher `Bash` only):** run
`node scripts/install-hooks.mjs --check`; if it reports missing coverage, run the installer again
with the same hooks (the same `--only` list, including the ids it reports). The reinstall moves
the PelizzAI handlers to the `Bash|PowerShell` group in place, without duplicating them, and
leaves the user's own handlers where they were; ask before running it, as with any registration.
Until then the PowerShell tool is not covered, and on Windows without Git Bash it is the only
shell tool. `--check` recognizes only the `.mjs` registrations the installer writes: whoever
registered the `.ps1` variants by hand changes the matcher from `Bash` to `Bash|PowerShell`
themselves.

**Declared guarantee and known gaps.** Enforced in Claude Code for the Bash and PowerShell tools;
other tools are unchanged. The PowerShell modes are best-effort — each hook's header is the
complete list of what they do not read; for example, for the writegate: .NET calls, nested
interpreters, a command held in a variable, a script run by path, splatting; for the guardrails: a
command or flag resolved at run time, splatting, `ssh`/`node -e`/`python -c`, quoting nested more
than one level, text piped into an interpreter more than 16 pipeline elements back; plus the
fail-closed false positives of the guardrails. Say so when offering the hooks; do not present
them as a sandbox. The `.ps1` variants require PowerShell 7+.

The `.mjs` hooks and the Node installer are portable across Windows, macOS, and Linux; the `.ps1`
variants remain as a Windows fallback.
