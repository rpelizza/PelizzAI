# Capability detection and mode choice

Depth behind `pelizzai-team` §Capability detection and mode choice (Agent Teams specifics). The
generic capability evidence — task worktree, delegation, concurrent writers, team coordination,
independent review — is `pelizzai-execute` → `references/capabilities.md`; a platform name is not
evidence there either.

Before assembling the team, determine the mode:

```text
1. Is the platform Claude Code?
   - No (Codex, Gemini CLI, Copilot CLI, etc.) → Subagents Mode (or the platform's subagent mechanism).
   - Yes → continue.

2. Is Agent Teams enabled? (heuristic — confirm what you can)
   - The feature is turned on with the env var CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1.
   - Check, in this order: the env var in the environment; then the "env" block of the project's
     settings.json (.claude/settings.json). Never read the user's global configuration
     (~/.claude/settings.json) to detect it — it may hold secrets/keys the skill has no reason to
     see; if the project sources do not confirm the capability, treat detection as indeterminate.
   - Enabled → Teammates Mode is POSSIBLE.
   - Disabled → Subagents Mode.

3. Do the members need to talk to each other (debate, mutual refutation, live hand-off)?
   - Yes, and the feature is enabled → Teammates Mode.
   - No → Subagents Mode (cheaper), even with the feature enabled.

Indeterminate detection: if the capability cannot be confirmed, state the limitation and recommend
Subagents as the more available/cheaper fallback. Ask whether the user accepts the fallback; do not
swap the ratified mode on your own. The same holds when Teammates Mode was already ratified and a
later check finds it unavailable: falling back to Subagents needs the user's explicit acceptance,
after you explain the cause once in the conversation's language.
```

**If the user explicitly asked for teammates but the feature is disabled:** explain how to enable it and offer the fallback. Do not enable it on your own without confirmation.

Detection never reads the global `~/.claude/settings.json`; if the user wants the flag there, they add it themselves (a safe merge would require reading it).

```json
// .claude/settings.json
{
	"env": {
		"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"
	}
}
```

> On Windows (PowerShell): even with Agent Teams enabled, a split-pane display (`auto`/`tmux`/`iterm2`) requires tmux or iTerm2 and does **not** work in Windows Terminal, the VS Code integrated terminal, or Ghostty. On Windows, use the **in-process** display mode (the default). This does not prevent teammates — only the pane visualization.

```mermaid
flowchart TD
    A[Task that calls for a team] --> B{Is a team worth it?}
    B -- No --> Z[Single session or pelizzai-subagents]
    B -- Yes --> C[Decompose into roles and contracts]
    C --> D{Claude Code with Agent Teams enabled?}
    D -- No --> S[Subagents Mode]
    D -- Yes --> E{Do members need to talk to each other?}
    E -- Yes --> T[Teammates Mode]
    E -- No --> S
    T --> R[Roster + briefings + delegation]
    S --> R
    R --> V[Adversarial cross-check]
    V --> Y[Synthesis and conclusion]
```
