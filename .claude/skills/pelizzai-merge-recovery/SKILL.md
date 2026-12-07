---
name: pelizzai-merge-recovery
description: "Resolve git merge or rebase conflicts. Use when a merge or rebase stops with 'CONFLICT (content)' or another conflict git does not label that way (modify/delete, unmerged paths in `git status`), conflict markers in files, or the user says 'resolve the conflicts' or 'continue the rebase'. Preserves the intent of both sides; never aborts on its own — an unresolvable conflict escalates to the user."
---

# PelizzAI Merge Recovery

**Announce at start**, in the conversation's language: that you are using the PelizzAI Merge Recovery skill to resolve the conflicts.

## Process

```text
1. See the current state of the merge/rebase. Check the git history and the conflicted files
   (git status, git diff, git log of both tips).

2. Find the primary source of each conflict. Understand why each change was made and what the
   original intent was: read the commit messages (`git log`, `git blame` on the conflicted lines) and,
   when a forge CLI is available (e.g. `gh`), the PR and the issue each side came from.

3. Resolve each hunk. Three cases:
   - Compatible: keep both intents.
   - Incompatible, and the ratified goal of the merge decides it: pick the side the goal requires,
     and record that choice and why.
   - Incompatible, and the goal does not decide it: stop and escalate with both options and a
     recommendation, in the conversation's language. Picking a side here changes behavior, scope, or
     risk, which the user ratifies.
   Do not invent behavior that was on neither side. If the intent cannot be preserved safely
   (fundamentally incompatible sides, insufficient context), do not force it: escalate with the
   options, including aborting (`--abort`) and starting over with more context. The abort is the
   user's decision, since it throws away the work done so far: do not run `--abort` yourself to get
   out of the conflict.

4. Reapply the change's domain skills and overlays (frontend/security/docs when the resolution
   touches those surfaces). Run the proof appropriate to the artifact: focal/full test, typecheck,
   parser, dry-run, render, or visual QA. Do not run irrelevant formatters/checks as ritual.

5. Stage only the resolved paths, check `git diff --cached`, and confirm that
   `git diff --name-only --diff-filter=U` is empty. Continue the merge/rebase with the command
   indicated by `git status`; on each new conflict, go back to step 1. Do not use `git add -A`: it would stage files unrelated to the resolution.

6. When done, run Verification against the integrated state. If this conflict belongs to an active
   task, return control to the lifecycle; do not create a parallel closeout.
```

## Red flags

```text
- Concluding without proportional proof or without checking for unresolved conflicts: a resolution
  that parses is not a resolution that preserves both intents.
```

## Integration

**Combines with:** `pelizzai-isolate` (the base the conflict arises from), `pelizzai-finish` (the integration/PR where the conflict appears), `pelizzai-verify` (running the checks after resolving).
