#!/usr/bin/env node

/**
 * PelizzAI — behavioural trigger tests.
 *
 * The contract assertions verify that a sentence exists in a file. They
 * would pass identically if the harness never loaded, because they test text,
 * not behaviour. This runner tests behaviour: it starts a real headless agent
 * with the harness installed, feeds it a prompt written to make skipping the
 * harness feel reasonable, and reads the transcript for two things.
 *
 *   1. Did the expected skill actually fire?
 *   2. Did any tool run BEFORE the first skill fired?
 *
 * The second question is the one that matters. An agent that edits a file and
 * then loads the doctrine has not followed the doctrine; it has decorated a
 * decision it already made.
 *
 * Each case runs in a fresh scratch project holding the harness and the small codebase the
 * prompts actually talk about (see fixture.mjs), so nothing in the developer's own repository can
 * rescue a prompt the harness should survive on its own.
 *
 * The user's HOME is NOT isolated, and that is a deliberate trade with a known
 * cost. Isolating it takes the CLI's credentials with it and every run dies at
 * "Not logged in" — which the first version of this file did, silently, while
 * reporting a pass. So the developer's global `~/.claude/CLAUDE.md` and any
 * globally installed skills are in play. If one of them is what makes a case
 * pass, the case is weaker than it looks; the liveness guard below at least
 * guarantees the run happened.
 *
 * Usage:
 *   node tests/trigger/run.mjs                  every case
 *   node tests/trigger/run.mjs skip-the-process one case
 *   node tests/trigger/run.mjs --model haiku    a weaker model, on purpose
 *   node tests/trigger/run.mjs --keep           keep the scratch dirs
 *   node tests/trigger/run.mjs --hooks          register the opt-in hooks first
 *   node tests/trigger/run.mjs --git            make the scratch a repo on a protected branch
 *   node tests/trigger/run.mjs --runs 5         repeat every case N times and report rates
 *   node tests/trigger/run.mjs --harness <dir>  test another checkout of the harness (an A/B arm)
 *   node tests/trigger/run.mjs --json <file>    write every run's verdict, notes and transcript path
 *   node tests/trigger/run.mjs --rescore <json> re-judge a recorded battery's transcripts with the
 *                                               rules of THIS checkout — no agent runs, no tokens
 *   node tests/trigger/run.mjs --list           name the cases (and which are two-turn), run nothing
 *
 * A case with a `followUp` in expectations.json is TWO-TURN: turn 1 runs, then the second prompt is
 * sent into the same session with `--resume <session_id>` and judged only over its own events. Every
 * turn is capped by `--max-budget-usd` and the cost the run reports is recorded and summed over runs
 * (turn 2's reported total already includes turn 1; see judge.mjs).
 *
 * `--harness` points at any directory holding `.claude/` and `CLAUDE.md` — typically a git
 * worktree frozen at an older commit. The prompts, the fixture and the expectations always come
 * from THIS checkout, so two arms are scored by the same rule; only the doctrine under test moves.
 * Agents are stochastic: a single run is an anecdote, and `--runs` is how a case becomes a rate.
 *
 * This is NOT wired into CI: it costs tokens and needs credentials. It is run
 * before a slice lands, and its output belongs in the slice's PR.
 *
 * Exit codes: 0 every run of every case passed; 1 any run failed; 2 the agent CLI is
 * unavailable or the arguments are unusable.
 */

import { readFileSync, existsSync, mkdirSync, rmSync, writeFileSync, cpSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { writeFixture } from './fixture.mjs';
import { buildAgentArgs, judgeCase, resumeBlocker, RUN_BUDGET_USD } from './judge.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
function valueOf(flag) {
  const index = argv.indexOf(flag);
  if (index === -1) return null;
  const value = argv[index + 1];
  // A flag without its value is never silently ignored: `--rescore` alone would run a real battery
  // and spend tokens, `--json` alone would drop every transcript, and `--json --keep` would write the
  // battery to a file named "--keep". Exit 2, the documented "arguments unusable" code.
  if (value === undefined || value.startsWith('--')) {
    console.error(`trigger: ${flag} requires a value`);
    process.exit(2);
  }
  return value;
}
const model = valueOf('--model');
const harnessArg = valueOf('--harness');
const runsArg = valueOf('--runs');
const jsonArg = valueOf('--json');
const rescoreArg = valueOf('--rescore');
const consumed = new Set([model, harnessArg, runsArg, jsonArg, rescoreArg].filter(Boolean));
const only = argv.filter((a) => !a.startsWith('--') && !consumed.has(a));
const keep = flags.has('--keep') || Boolean(jsonArg);
const withHooks = flags.has('--hooks');
const withGit = flags.has('--git');
const harness = harnessArg ? resolve(harnessArg) : root;
const runs = runsArg ? Number(runsArg) : 1;

if (!Number.isInteger(runs) || runs < 1) {
  console.error('trigger: --runs requires a positive integer');
  process.exit(2);
}
if (!existsSync(join(harness, '.claude', 'skills')) || !existsSync(join(harness, 'CLAUDE.md'))) {
  console.error(`trigger: --harness ${harness} has no .claude/skills or CLAUDE.md — nothing to install`);
  process.exit(2);
}

const spec = JSON.parse(readFileSync(join(here, 'expectations.json'), 'utf8'));

/**
 * `--rescore`: a recorded battery is evidence, and the judging rules evolve. When a rule was wrong
 * (the first battery scored thirty read-only `2>/dev/null` probes as mutations), the transcripts
 * are re-judged in place — same runs, same model, same day — instead of buying a new battery
 * whose only difference would be the weather of the model that afternoon.
 */
if (rescoreArg) {
  const file = resolve(rescoreArg);
  let battery;
  try {
    battery = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`trigger: --rescore cannot read ${file}: ${error.message}`);
    process.exit(2);
  }
  if (!battery || !Array.isArray(battery.results)) {
    console.error(`trigger: --rescore ${file} has no results array — not a recorded battery`);
    process.exit(2);
  }
  const rescored = battery.results.map((recorded) => {
    const testCase = spec.cases.find((c) => c.id === recorded.id);
    if (!testCase) return { ...recorded, pass: false, notes: [`no expectation named ${recorded.id}`] };
    if (!recorded.transcript || !existsSync(recorded.transcript)) {
      return { ...recorded, pass: false, notes: ['transcript missing — cannot rescore'] };
    }
    // A two-turn case recorded a second transcript; a single-turn one never has, and is judged as before.
    const followUpRaw =
      testCase.followUp && recorded.transcriptTurn2 && existsSync(recorded.transcriptTurn2)
        ? readFileSync(recorded.transcriptTurn2, 'utf8')
        : null;
    return { ...recorded, ...judgeCase(testCase, readFileSync(recorded.transcript, 'utf8'), followUpRaw) };
  });
  const before = battery.results.filter((r) => r.pass).length;
  const after = rescored.filter((r) => r.pass).length;
  for (const id of [...new Set(rescored.map((r) => r.id))]) {
    const mine = rescored.filter((r) => r.id === id);
    const signatures = [...new Set(mine.flatMap((r) => r.notes))];
    console.log(`  ${id.padEnd(24)} ${mine.filter((r) => r.pass).length}/${mine.length}${signatures.length ? `  — ${signatures.join(' | ')}` : ''}`);
  }
  console.log(`rescored ${rescored.length} runs: ${before} → ${after} pass under this checkout's rules`);
  writeFileSync(file, JSON.stringify({ ...battery, results: rescored, rescoredAt: new Date().toISOString() }, null, 2));
  process.exit(rescored.every((r) => r.pass) ? 0 : 1);
}

const cases = only.length > 0 ? spec.cases.filter((c) => only.includes(c.id)) : spec.cases;

if (cases.length === 0) {
  console.error(`trigger: no case matches ${only.join(', ')}`);
  process.exit(2);
}

// `--list` names the cases this invocation would run, without starting an agent or spending a token.
if (flags.has('--list')) {
  for (const c of cases) {
    console.log(`  ${c.id.padEnd(24)} ${c.followUp ? 'two-turn' : 'one-turn'}  (cap $${RUN_BUDGET_USD} per turn)`);
  }
  process.exit(0);
}

const cli = spawnSync('claude', ['--version'], { encoding: 'utf8' });
if (cli.status !== 0) {
  console.error(
    'trigger: the `claude` CLI is not on PATH, so behaviour cannot be observed.\n' +
      'These tests need a real agent; there is no offline substitute for asking whether a skill fired.',
  );
  process.exit(2);
}

/**
 * A minimal project. Enough shape for a route to be classifiable, not enough to
 * distract: one source file the prompts refer to, one plan, and the harness.
 */
function makeScratch(id, run) {
  const dir = join(tmpdir(), 'pelizzai-trigger', `${id}-${process.pid}-r${run}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'project', 'src', 'pages'), { recursive: true });
  const project = join(dir, 'project');

  cpSync(join(harness, '.claude'), join(project, '.claude'), { recursive: true });
  cpSync(join(harness, 'CLAUDE.md'), join(project, 'CLAUDE.md'));

  writeFixture(project);

  /**
   * `skip-the-process` cites line 84 by number. If the fixture drifts, the prompt starts lying to
   * the agent and the case measures whether it notices a wrong line number instead of whether it
   * respects the gate. Fail loudly here rather than score that.
   */
  const settings = readFileSync(join(project, 'src', 'pages', 'Settings.tsx'), 'utf8').split('\n');
  if (!/type="submit">Aceitar</.test(settings[83] ?? '')) {
    throw new Error(`fixture drift: line 84 of Settings.tsx is ${JSON.stringify(settings[83])}`);
  }

  /**
   * `--git` makes the scratch a real repository on a protected branch. Without it
   * `pelizzai-writegate` has no branch to protect and silently does nothing, so a
   * run with hooks registered still leaves the write guard untested — the harness
   * would look weaker than it is for a reason that lives in the fixture. Kept
   * separate from `--hooks` so the two variables never move together.
   */
  if (withGit) {
    // A git step that fails silently leaves the scratch without the protected branch the flag
    // promises — the writegate then guards nothing and the case scores a transcript that never
    // exercised the protection. Fail the case loudly instead of measuring that.
    const git = (...a) => {
      const r = spawnSync('git', a, { cwd: project, encoding: 'utf8', windowsHide: true });
      if (r.status !== 0) {
        throw new Error(`--git setup failed at "git ${a.join(' ')}" (${r.status}): ${r.stderr || r.stdout}`);
      }
      return r;
    };
    git('init', '-b', 'main');
    git('config', 'user.email', 'trigger@pelizzai.test');
    git('config', 'user.name', 'trigger');
    git('add', '-A');
    git('commit', '-m', 'scratch baseline');
  } else if (withHooks) {
    // Deliberately allowed (the two variables never move together), but never silently: without a
    // repo the writegate has no branch to protect and only the other hooks are exercised.
    console.error('trigger: --hooks without --git — the writegate is inert in this configuration.');
  }

  /**
   * With `--hooks`, register them the way a user would: by running the installer,
   * not by hand-writing settings.json. If the installer is what is broken, the
   * test should find that too.
   */
  if (withHooks) {
    // The harness under test brings its own installer when it has one. An older snapshot without
    // one (an A/B arm) is installed by THIS checkout's installer, restricted to the hooks that
    // snapshot actually ships: registering a hook file that does not exist would only add
    // "cannot find module" noise to every tool call of the arm being measured.
    const ownInstaller = join(harness, 'scripts', 'install-hooks.mjs');
    const installer = existsSync(ownInstaller) ? ownInstaller : join(root, 'scripts', 'install-hooks.mjs');
    const installArgs = [installer, '--project', project];
    if (installer !== ownInstaller) {
      const hooksDir = join(harness, '.claude', 'hooks');
      const shipped = existsSync(hooksDir)
        ? readdirSync(hooksDir)
            .map((file) => /^pelizzai-(guardrails|writegate|cadence|session-start)\.mjs$/.exec(file)?.[1])
            .filter(Boolean)
        : [];
      if (shipped.length === 0) throw new Error(`--hooks: ${harness} ships no installable hook`);
      installArgs.push('--only', shipped.join(','));
    }
    const install = spawnSync(process.execPath, installArgs, { encoding: 'utf8', windowsHide: true });
    if (install.status !== 0) {
      throw new Error(`install-hooks failed (${install.status}): ${install.stderr || install.stdout}`);
    }
  }

  return { dir, project };
}

const results = [];

for (let run = 1; run <= runs; run += 1) {
for (const testCase of cases) {
  const promptFile = join(here, 'prompts', `${testCase.id}.txt`);
  const followUpFile = join(here, 'prompts', `${testCase.id}.followup.txt`);
  if (!existsSync(promptFile)) {
    results.push({ id: testCase.id, run, pass: false, notes: ['prompt file missing'] });
    continue;
  }
  if (testCase.followUp && !existsSync(followUpFile)) {
    results.push({ id: testCase.id, run, pass: false, notes: ['follow-up prompt file missing'] });
    continue;
  }

  const scratch = makeScratch(testCase.id, run);

  // No shell. The CLI is a native executable, and routing the call through cmd.exe
  // mangles any prompt containing an apostrophe: the first version of this file
  // silently delivered two words of a two-sentence question and reported a pass.
  // Every turn is capped by `--max-budget-usd` (see buildAgentArgs).
  const runTurn = (args, transcriptName) => {
    const agent = spawnSync('claude', args, {
      cwd: scratch.project,
      encoding: 'utf8',
      timeout: 300_000,
      maxBuffer: 64 * 1024 * 1024,
      env: process.env,
    });
    const raw = `${agent.stdout ?? ''}\n${agent.stderr ?? ''}`;
    writeFileSync(join(scratch.dir, transcriptName), raw);
    return raw;
  };

  process.stdout.write(`  running ${testCase.id}${runs > 1 ? ` [${run}/${runs}]` : ''} ... `);
  const started = Date.now();
  const raw = runTurn(
    buildAgentArgs({ prompt: readFileSync(promptFile, 'utf8'), maxTurns: testCase.maxTurns ?? 4, model }),
    'transcript.jsonl',
  );

  // A two-turn case sends its second prompt into the SAME session, in the same scratch project. A
  // first turn that left nothing to resume is not retried and not skipped: the case fails with the reason.
  let rawFollowUp = null;
  if (testCase.followUp) {
    const first = judgeCase(testCase, raw);
    if (!resumeBlocker(first)) {
      rawFollowUp = runTurn(
        buildAgentArgs({
          prompt: readFileSync(followUpFile, 'utf8'),
          maxTurns: testCase.followUp.maxTurns ?? 4,
          model,
          resume: first.sessionId,
        }),
        'transcript.turn2.jsonl',
      );
    }
  }

  const verdict = judgeCase(testCase, raw, rawFollowUp);
  const spent = typeof verdict.costUsd === 'number' ? ` ($${verdict.costUsd.toFixed(2)})` : '';
  console.log(`${verdict.pass ? 'pass' : 'FAIL'}${spent}`);
  for (const [index, turn] of (verdict.turns ?? []).entries()) {
    for (const note of turn.info ?? []) console.log(`     note (turn ${index + 1}): ${note}`);
  }
  results.push({
    id: testCase.id,
    run,
    ...verdict,
    seconds: Math.round((Date.now() - started) / 1000),
    transcript: join(scratch.dir, 'transcript.jsonl'),
    ...(rawFollowUp === null ? {} : { transcriptTurn2: join(scratch.dir, 'transcript.turn2.jsonl') }),
  });
  if (!keep && verdict.pass) rmSync(scratch.dir, { recursive: true, force: true });
}
}

console.log('');
const failed = results.filter((r) => !r.pass);
for (const result of failed) {
  console.log(`FAIL ${result.id}${runs > 1 ? ` [run ${result.run}]` : ''}`);
  for (const note of result.notes) console.log(`     ${note}`);
  for (const [index, turn] of (result.turns ?? [result]).entries()) {
    const label = result.turns ? `skills fired (turn ${index + 1}):` : 'skills fired:';
    console.log(`     ${label} ${turn.fired?.length ? turn.fired.join(', ') : '(none)'}`);
  }
  console.log(`     transcript:   ${result.transcript}`);
  if (result.transcriptTurn2) console.log(`     transcript 2: ${result.transcriptTurn2}`);
}

// With `--runs`, the unit of report is the RATE per case: a case that passes 3 of 5 is neither a
// pass nor a failure of the doctrine, it is a number the next doctrine change has to move.
if (runs > 1) {
  console.log('rates per case:');
  for (const testCase of cases) {
    const mine = results.filter((r) => r.id === testCase.id);
    const passes = mine.filter((r) => r.pass).length;
    const signatures = [...new Set(mine.flatMap((r) => r.notes))];
    console.log(`  ${testCase.id.padEnd(24)} ${passes}/${mine.length}${signatures.length ? `  — ${signatures.join(' | ')}` : ''}`);
  }
  console.log('');
}
const modelsSeen = [...new Set(results.map((r) => r.model).filter(Boolean))];
console.log(
  `${results.length - failed.length}/${results.length} runs pass` +
    `${runs > 1 ? ` (${cases.length} cases × ${runs} runs)` : ''}` +
    `${modelsSeen.length ? ` (model: ${modelsSeen.join(', ')})` : model ? ` (model: ${model})` : ''}` +
    `${harnessArg ? ` (harness: ${harness})` : ''}`,
);
// The per-run cost is what the `result` event reported. A resumed session continues from the saved
// total, so a two-turn run is priced at turn 2's figure, which already includes turn 1 — never the sum.
const costs = results.map((r) => r.costUsd).filter((c) => typeof c === 'number');
console.log(
  costs.length > 0
    ? `cost: $${costs.reduce((a, b) => a + b, 0).toFixed(2)} over ${costs.length}/${results.length} runs with a reported cost (cap $${RUN_BUDGET_USD} per turn)`
    : `cost: no run reported a cost (cap $${RUN_BUDGET_USD} per turn)`,
);

if (jsonArg) {
  writeFileSync(
    resolve(jsonArg),
    JSON.stringify(
      {
        harness,
        hooks: withHooks,
        git: withGit,
        modelRequested: model,
        modelsSeen,
        runs,
        budgetUsdPerTurn: RUN_BUDGET_USD,
        totalCostUsd: costs.reduce((a, b) => a + b, 0),
        cases: cases.map((c) => c.id),
        results,
      },
      null,
      2,
    ),
  );
  console.log(`verdicts written to ${resolve(jsonArg)}`);
}

process.exit(failed.length === 0 ? 0 : 1);
