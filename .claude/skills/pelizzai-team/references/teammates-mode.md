# Teammates Mode (native) — mechanics

Use when Agent Teams is enabled **and** the members need to talk to each other. The coordination
protocol (HARD-GATE, roster, briefing, verification) is in SKILL.md and is the same in both modes;
this file holds only the native mechanics.

**Mechanics:**

- **Enable:** `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` (env var or `settings.json`). Experimental; Claude Code only.
- **Create members:** describe in natural language how many and with which roles. The user confirms. The lead gives each teammate a **name** — ask for predictable names (e.g., `researcher`, `backend`, `sec-reviewer`) to reference them later. As of v2.1.178 and later (this is experimental behavior: check the installed version), creating a teammate **requires no prior setup** and there are no `TeamCreate`/`TeamDelete` tools; an eventual `team_name` field on the `Agent` tool is accepted but **ignored**.
- **Reusable roles:** a teammate can be created from a **defined subagent** (an `agentType` from project/user/plugin), e.g., "create a teammate using the `security-reviewer` agent type". It honors the definition's `tools` and `model`; the team tools (`SendMessage`, task management) are always available.
- **Shared task list:** populate it with right-sized tasks (~5–6 per teammate), with **dependencies** where they exist. Claiming uses file-locking; dependent tasks unblock on their own when the predecessor completes.
- **Communication:** `SendMessage` by name; delivery via mailbox. To address everyone, send one message per recipient. When a teammate goes idle, it notifies the lead.
- **Plan approval:** for risky fronts, require the teammate to **plan before implementing** (it stays in read-only plan mode until the lead approves). Give approval criteria in your prompt (e.g., "only approve plans with test coverage").
- **Model and effort:** teammates do **not** inherit the lead's `/model` by default — configure it in `/config` → "Default teammate model". They inherit the lead's **effort**, so the per-role choice does not fully apply here: follow `pelizzai-execute` → `references/task-cycle.md` §8 (say so once, record it).
- **Display:** `teammateMode` / `--teammate-mode` accept `in-process` (default, teammates in the main pane, any terminal), `auto` (split panes inside tmux, or in iTerm2 with `it2` on PATH or tmux installed; in-process otherwise), `tmux` (split panes via tmux or iTerm2, detected from the terminal), and `iterm2` (iTerm2 native split panes through the `it2` CLI). `split-panes` is not a valid value. **On Windows, use in-process** (see the Windows note in `capability-detection.md`).
- **Quality gates via hooks:** `TeammateIdle`, `TaskCreated`, `TaskCompleted` (exiting with exit code 2 sends feedback and blocks the action).
- **Shut down:** request the shutdown by name; the teammate may accept or refuse with justification. Team cleanup is automatic when the session ends.

**Feature limitations (experimental) — the coordinator must compensate:**

```text
- /resume and /rewind do NOT restore in-process teammates. After resuming the session, recreate the members.
- Task status can lag (a teammate forgets to mark "completed" and blocks dependencies).
  → confirm yourself that the work is done and nudge the teammate.
- Shutdown is slow (the teammate finishes its current request before exiting).
- One team per session; no nested teams; the lead is fixed (no leadership transfer).
- Teammates inherit the lead's permission mode at spawn (including --dangerously-skip-permissions).
- Pre-approve common operations in permissions before creating teammates, to reduce interruptions.
```
