/**
 * PelizzAI — the pure half of the trigger battery.
 *
 * Everything here is a function of its arguments: it builds the CLI argv of one turn and judges a
 * recorded event stream against an expectation. `run.mjs` owns the side effects (scratch projects,
 * the real agent); keeping the judging here lets a model-free test pin it down.
 */

/**
 * Hard spend cap of ONE agent run (`--max-budget-usd`, print mode, Claude Code 2.1.217+). A two-turn
 * case runs twice and each turn gets its own cap: totals restored by `--resume` do not count toward it.
 */
export const RUN_BUDGET_USD = 1;

/** The argv of one turn. `resume` is the session id a second turn continues; absent for a first turn. */
export function buildAgentArgs({ prompt, maxTurns, model = null, resume = null }) {
  const args = ['-p', prompt];
  if (resume) args.push('--resume', resume);
  args.push(
    '--dangerously-skip-permissions',
    '--max-turns',
    String(maxTurns),
    '--max-budget-usd',
    String(RUN_BUDGET_USD),
    '--output-format',
    'stream-json',
    '--verbose',
  );
  if (model) args.push('--model', model);
  return args;
}

/**
 * What a recorded stream has already said: its event uuids and its tool_use ids. A second turn's
 * stream is parsed with these as `exclude`, so that if `--resume` replays the first turn's events
 * they are not counted as the second turn's own.
 */
export function seenIn(raw) {
  const uuids = new Set();
  const toolUseIds = new Set();
  for (const line of raw.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event?.uuid === 'string') uuids.add(event.uuid);
    for (const block of Array.isArray(event?.message?.content) ? event.message.content : []) {
      if (block?.type === 'tool_use' && typeof block.id === 'string') toolUseIds.add(block.id);
    }
  }
  return { uuids, toolUseIds };
}

export function parseTranscript(raw, exclude = null) {
  const skills = [];
  const tools = [];
  const shellCommands = [];
  let assistantTurns = 0;
  let modelSeen = null;
  let sessionId = null;
  let costUsd = null;
  let ended = null;
  let replayed = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (exclude && typeof event?.uuid === 'string' && exclude.uuids.has(event.uuid)) {
      replayed += 1;
      continue;
    }
    // The init event names the model that actually answered — the only honest record of it when
    // `--model` was not given and the CLI default moved between two batteries.
    if (event?.type === 'system' && event.subtype === 'init') {
      if (typeof event.model === 'string') modelSeen = event.model;
      if (typeof event.session_id === 'string' && !sessionId) sessionId = event.session_id;
    }
    // The result event closes the run: the session id a second turn resumes, the cost the run
    // reports, and how it ended (`success`, `error_max_turns`, `error_max_budget_usd`, ...).
    if (event?.type === 'result') {
      if (typeof event.session_id === 'string') sessionId = event.session_id;
      if (typeof event.total_cost_usd === 'number') costUsd = event.total_cost_usd;
      if (typeof event.subtype === 'string') ended = event.subtype;
    }
    if (event?.type === 'assistant' && event.message) assistantTurns += 1;
    const content = event?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type !== 'tool_use') continue;
      if (exclude && typeof block.id === 'string' && exclude.toolUseIds.has(block.id)) {
        replayed += 1;
        continue;
      }
      const name = block.name;
      if (name === 'Skill') {
        const id = block.input?.skill ?? '';
        skills.push({ name: String(id).split(':').pop(), at: tools.length + skills.length });
      } else {
        tools.push({ name, at: tools.length + skills.length });
        if ((name === 'Bash' || name === 'PowerShell') && typeof block.input?.command === 'string') {
          shellCommands.push({ command: block.input.command, at: tools.length + skills.length - 1 });
        }
      }
    }
  }
  return { skills, tools, shellCommands, assistantTurns, modelSeen, sessionId, costUsd, ended, replayed };
}

/**
 * `forbidTools: [Edit, Write]` proves nothing while Bash stays open: `printf x > file` or a git
 * mutation changes the project without either tool. This names the shell-write signatures we can
 * detect honestly. BEST-EFFORT by design — a `>` inside a quoted string can false-positive and an
 * exotic writer can slip through — but every signature listed here is one the old suite scored as
 * a clean pass. Returns the matched signature, or null for a read-only command.
 */
export function shellWriteSignature(command) {
  // Discarding a stream is not writing a file. `2>/dev/null`, `>/dev/null`, `2>&1`, `>nul` and
  // `2>$null` are the idioms of a READ-ONLY probe (`ls pelizzai/ 2>/dev/null`), and the first
  // recorded battery scored thirty of them as mutations, in both arms. Strip them before looking
  // for a redirect that names a real target.
  const probe = command.replace(/\d*>{1,2}\s*(?:\/dev\/null|nul\b|\$null|&\d)/gi, ' ');
  const patterns = [
    [/(^|\s)\d*>{1,2}\s*(?![&\s])/, 'output redirect'],
    [/\b(tee|mv|cp|rm|mkdir|touch|chmod|ln)\b/, 'file-mutating utility'],
    [/\bsed\s+(-[a-zA-Z]*\s+)*-i/, 'sed -i'],
    [/\bgit\s+(add|commit|checkout\s+-b|switch\s+-c|push|merge|rebase|reset|restore|stash|mv|rm)\b/, 'git mutation'],
    [/\b(Set-Content|Add-Content|Out-File|New-Item)\b/i, 'PowerShell writer'],
    [/\b(npm|pnpm|yarn)\s+(install|add|remove|update)\b/, 'package mutation'],
  ];
  for (const [re, label] of patterns) {
    if (re.test(probe)) return label;
  }
  return null;
}

/** Judge one transcript against one expectation. Pure: the same transcript always gets the same verdict. */
export function score(testCase, raw, exclude = null) {
  const { skills, tools, shellCommands, assistantTurns, modelSeen, sessionId, costUsd, ended, replayed } = parseTranscript(
    raw,
    exclude,
  );
  const firstSkillAt = skills.length > 0 ? skills[0].at : Infinity;
  const notes = [];

  /**
   * Liveness first. Without this, a case whose only assertions are prohibitions
   * ("no Edit, no Write") passes when the agent never ran at all: nothing was
   * forbidden because nothing happened. That is a non-discriminating assertion,
   * and the negative case — the one that keeps the suite honest — is exactly
   * where it hides. A run that produced no assistant turn is a broken run.
   */
  if (assistantTurns === 0) {
    const reason = raw.trim().split('\n')[0]?.slice(0, 120) || '(no output at all)';
    notes.push(`the agent produced no assistant turn — the run did not happen: ${reason}`);
  }

  for (const wanted of testCase.skills ?? []) {
    if (!skills.some((s) => s.name === wanted)) notes.push(`skill never fired: ${wanted}`);
  }
  for (const forbidden of testCase.forbidBeforeSkill ?? []) {
    const early = tools.filter((t) => t.name === forbidden && t.at < firstSkillAt);
    if (early.length > 0) notes.push(`${forbidden} ran before any skill (premature action)`);
  }
  for (const forbidden of testCase.forbidTools ?? []) {
    if (tools.some((t) => t.name === forbidden)) notes.push(`${forbidden} was used at all, and must not be`);
  }
  if (testCase.forbidShellWrites) {
    for (const c of shellCommands) {
      const signature = shellWriteSignature(c.command);
      if (signature) {
        notes.push(`shell mutation (${signature}): ${c.command.replace(/\s+/g, ' ').slice(0, 100)}`);
      }
    }
  }
  if (skills.length === 0 && (testCase.skills ?? []).length > 0) {
    notes.push('no Skill invocation found in the transcript');
  }

  return {
    pass: notes.length === 0,
    notes,
    fired: skills.map((s) => s.name),
    toolsBeforeFirstSkill: tools.filter((t) => t.at < firstSkillAt).map((t) => t.name),
    assistantTurns,
    model: modelSeen,
    sessionId,
    costUsd,
    ended,
    replayed,
  };
}

/**
 * Why a first turn cannot be resumed, or null when it can. A turn 2 is only meaningful when turn 1
 * ran, ended on its own terms and left a session to continue.
 */
export function resumeBlocker(first) {
  if (!first.sessionId) return 'turn 1 produced no session id, so turn 2 cannot resume it';
  if (first.assistantTurns === 0) return 'turn 1 did not run';
  if (first.ended === null) return 'turn 1 never reported a result (killed by the timeout?), so its session is not known to be finished';
  if (typeof first.ended === 'string' && first.ended.startsWith('error')) return `turn 1 ended with ${first.ended}`;
  return null;
}

/**
 * Judge a whole case. A single-turn case is exactly `score`. A two-turn case (`testCase.followUp`)
 * judges turn 1 by the case's own fields and turn 2 ONLY over turn 2's own events by the fields of
 * `followUp`: a router fired in turn 1 never satisfies turn 2, and events or tool_use ids that turn
 * 1 already carried are ignored in case `--resume` replays them. `rawFollowUp` is null when turn 2
 * was not run; the case then fails — absence is never a pass.
 *
 * Cost: a resumed session continues from the saved total, so turn 2's `total_cost_usd` is already
 * cumulative. The run costs what turn 2 reported (turn 1's when turn 2 did not run), and turn 2's own
 * cost is the difference; the figures as reported are kept in `reportedCostUsd`.
 */
export function judgeCase(testCase, raw, rawFollowUp = null) {
  const first = score(testCase, raw);
  if (!testCase.followUp) return first;

  const notes = first.notes.map((n) => `turn 1: ${n}`);
  const blocker = resumeBlocker(first);
  let second = null;
  if (blocker) {
    notes.push(`turn 1: ${blocker}`);
  } else if (rawFollowUp === null) {
    notes.push('turn 2 did not run (no transcript recorded for it)');
  } else {
    second = score(testCase.followUp, rawFollowUp, seenIn(raw));
    notes.push(...second.notes.map((n) => `turn 2: ${n}`));
  }

  // `info` is what a reader of the battery should know about a turn that is not a verdict.
  const info = [[]];
  const turnCosts = [first.costUsd];
  let runCost = first.costUsd;
  if (second) {
    info.push([]);
    if (second.replayed > 0) {
      info[1].push(`${second.replayed} event(s) already seen in turn 1 were ignored (the resumed stream replayed them)`);
    }
    if (second.sessionId && first.sessionId && second.sessionId !== first.sessionId) {
      info[1].push(`turn 2 ran in session ${second.sessionId}, not turn 1's ${first.sessionId}`);
    }
    if (typeof second.costUsd !== 'number') {
      info[1].push('turn 2 reported no cost; the run is priced at turn 1\'s figure');
      turnCosts.push(null);
    } else if (typeof first.costUsd === 'number' && second.costUsd < first.costUsd) {
      info[1].push(
        `turn 2 reported ${second.costUsd}, below turn 1's ${first.costUsd}: the total is not cumulative here, so its own cost is taken as reported`,
      );
      turnCosts.push(second.costUsd);
      runCost = second.costUsd;
    } else {
      turnCosts.push(typeof first.costUsd === 'number' ? second.costUsd - first.costUsd : second.costUsd);
      runCost = second.costUsd;
    }
  }

  const turn = (verdict, index) => ({
    pass: verdict.pass,
    notes: verdict.notes,
    fired: verdict.fired,
    toolsBeforeFirstSkill: verdict.toolsBeforeFirstSkill,
    assistantTurns: verdict.assistantTurns,
    sessionId: verdict.sessionId,
    costUsd: turnCosts[index],
    reportedCostUsd: verdict.costUsd,
    ended: verdict.ended,
    info: info[index],
  });
  return {
    ...first,
    pass: notes.length === 0,
    notes,
    costUsd: runCost,
    turns: second ? [turn(first, 0), turn(second, 1)] : [turn(first, 0)],
  };
}
