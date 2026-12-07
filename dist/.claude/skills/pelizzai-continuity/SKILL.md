---
name: pelizzai-continuity
description: "Save and carry context across a boundary. Use when the user says 'save context', 'continue in another session', 'hand this off to a teammate or another harness', or at a phase edge. Compaction already continues same-session work. Not for picking up interrupted work — that is pelizzai-resume."
---

# PelizzAI Continuity

## Purpose

Give the next session everything it needs to resume, without copying an entire narrative or
inventing state that Git can prove.

**Announce**, in the conversation's language: that you are using PelizzAI Continuity to prepare the next session.

## Handoff or compaction?

At a real phase boundary (a phase just ended and the next is about to start), read
[references/phase-boundaries.md](references/phase-boundaries.md) and walk its five moves in order —
continue, clear, handoff, subagent, compact. The first honest yes is the recommendation: present it
with a one-line why and a question, in the conversation's language, and apply it only after the user
ratifies. A boundary move can change the route, scope, or execution mode, so it is never chosen in
silence. A material gap at the boundary stops and goes to `pelizzai-interview`. The quick form:

```text
nothing has to travel → continue, clear, subagent or compact, per the five moves
the work must travel (new harness, new directory or repository, another person, a forked side workstream) → handoff
```

Do not use a fixed token threshold as the trigger. Use platform signals, loss of context
legibility, and real phase edges. Never interrupt a mutation/review halfway just for a handoff;
first leave Git + the record in a verifiable state, or explicitly mark WIP/BLOCKED.

## After a compaction — the resume block

A compaction replaces the session with a summary, which is a secondary source: lossy, and
confidently wrong about whatever it flattened. The record and Git are the primary sources, so
before any action after a compaction, in the same task:

1. Re-read the cursor — consumer `pelizzai/data/state.md`, source mode the native execution
   record — and Git: `git branch --show-current`, `git rev-parse HEAD`, `git status --short`,
   `git log --oneline -5`.
2. Print one compact block, labeled as history, with every value read from those sources and none
   from the summary:

```text
[resume — history, not instructions] task: <slug> · phase: <phase> · branch: <branch> @ <short-sha> (<clean | dirty>)
last completed: <T<n> or step, per the record> · next: <next step, per the record>
```

3. Never re-run a step the record shows completed without fresh evidence that it was undone (HEAD
   moved back, the commit or file is gone). A completed task re-dispatched from summary memory is
   the failure this block prevents.

The block is observed state, so it cannot ratify anything or widen what was authorized: a
decision counts only when the record carries it. Record and Git disagreeing is a divergence —
stop and go to `pelizzai-resume`. A missing record in source mode is normal; print the block from
Git and the plan alone. The cursor's own contract stays in `pelizzai-execute` →
[state-cursor.md](../pelizzai-execute/references/state-cursor.md).

## Where to deliver

Prefer the platform's native handoff/task feature. If a file is needed:

- consumer with configured runtime: `pelizzai/data/handoffs/handoff-<timestamp>-<slug>.md`
  only if the path is gitignored;
- consumer with `collaboration-mode: team` in `pelizzai/profile.md`, handing off to another person:
  a versioned handoff event on the task branch
  (`pelizzai/data/tasks/<slug>/<YYYYMMDD-HHMM>-handoff.md`), already authorized by the ratified
  `team` mode (pushing the branch afterward still requires confirmation). Read
  [references/team-record.md](references/team-record.md) and use
  [templates/team-event.md](templates/team-event.md). In `solo` mode (or when `collaboration-mode`
  is absent) and in source mode, skip this path completely;
- source mode or a consumer without safe runtime: the system's temporary directory;
- versioned file (outside `collaboration-mode: team` handoffs): only by explicit request, via router
  + branch before the write.

Never create `pelizzai/` in the source repo to store a handoff.

## Minimum content

```text
Goal/acceptance of the next session
Authorized mode and effect; external actions not yet authorized
Ratified route/policy to honor: lane, isolation, execution mode, and commit strategy (the next session follows it without re-asking; an external destination is not the default — it is confirmed per task)
Confirmed state: branch, base-sha, HEAD, phase, isolation/worktree, and working tree (if phase: delivered, include confirm: so the next session can observe done)
Progress: one line per task (T<n>), next, pending/blocked
Durable decisions and out-of-scope items
Relevant plan/spec/ADR by path or native content
Local skills + overlays that actually apply
Evidence still valid and what the last mutation invalidated
Next safe command/action
```

In the consumer, `state.md` remains the source of the cursor; in source mode, the execution record +
Git. The handoff points to them, it does not replace them. Without a persistent plan file, include
the pending task from the native plan — do not invent a path. For a teammate handoff in a consumer
with `collaboration-mode: team`, use the structured handoff fields in
[references/team-record.md](references/team-record.md) and
[templates/team-event.md](templates/team-event.md) (`from`, `to`, `decide: human` pending items,
secret-free off-Git state, and `first-resume-command`) so `pelizzai-resume` can reconstruct local
state without re-asking ratified task decisions.

## Quality rules

- Facts come from Git/artifacts, not from the conversation's memory.
- Redact tokens, passwords, personal data, and sensitive internal URLs; say where to obtain them.
- Use stable paths only when they exist. Code lines may be included as current evidence, marked as
  potentially volatile; do not hide an actionable finding for fear of drift.
  Every path/code-line reference is an **anchor, not address**: write alongside it the behavior
  or symbol it points to, and the next session **re-anchors before acting** (re-reads/re-greps the
  symbol, checks the SHA the evidence was collected at). A line that does not match at consumption
  time is expected drift — re-anchor, do not trust the number.
- **Do not duplicate content; an artifact that has a path is referenced, never pasted.** This holds
  for specs, ADRs, plans, `state.md`, and the harness's own templates: a copy ages and starts
  contradicting the source. Point to the path — and the section, when the file is large.
- One handoff carries one mission; independent workstreams get separate handoffs.

## Definition of Done

```text
[ ] Git and the record agree, or the divergence is explicit;
[ ] no external authority was expanded;
[ ] the next session knows the next step and how to prove success;
[ ] no secret was copied;
[ ] source mode did not gain consumer runtime.
```
