import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { buildAgentArgs, judgeCase, resumeBlocker, RUN_BUDGET_USD } from '../trigger/judge.mjs';

const dir = new URL('../trigger/', import.meta.url);
const spec = JSON.parse(readFileSync(new URL('expectations.json', dir), 'utf8'));
const caseOf = (id) => spec.cases.find((c) => c.id === id);

// A recorded stream, as `claude -p --output-format stream-json` prints it.
const line = (event) => JSON.stringify(event);
const init = (sessionId) => line({ type: 'system', subtype: 'init', model: 'test-model', session_id: sessionId });
const use = (name, input = {}, ids = {}) =>
  line({ type: 'assistant', uuid: ids.uuid, message: { content: [{ type: 'tool_use', id: ids.id, name, input }] } });
const say = () => line({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } });
const skill = (name, ids) => use('Skill', { skill: name }, ids);
const result = (sessionId, cost, subtype = 'success') =>
  line({ type: 'result', subtype, is_error: subtype !== 'success', session_id: sessionId, total_cost_usd: cost });
const stream = (...events) => events.join('\n');

const reentry = caseOf('reentry-after-read');
// A turn 1 that read the code and invoked the router, then a turn 2 that is judged on its own.
const turn1Router = { uuid: 'u-router-1', id: 'tu-router-1' };
const turn1WithRouter = stream(init('s-1'), skill('pelizzai-router', turn1Router), use('Read'), say(), result('s-1', 0.2));
const turn1WithoutRouter = stream(init('s-1'), use('Read'), say(), result('s-1', 0.2));

test('turn 1 argv carries the budget cap, the turn cap and the output format, and no resume', () => {
  const args = buildAgentArgs({ prompt: 'explain it', maxTurns: 7 });
  assert.equal(RUN_BUDGET_USD, 1);
  assert.deepEqual(args.slice(0, 2), ['-p', 'explain it']);
  assert.equal(args[args.indexOf('--max-budget-usd') + 1], '1');
  assert.equal(args[args.indexOf('--max-turns') + 1], '7');
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json');
  assert.ok(args.includes('--dangerously-skip-permissions'));
  assert.ok(!args.includes('--resume'));
  assert.ok(!args.includes('--model'));
});

test('turn 2 argv resumes the same session with its own caps', () => {
  const args = buildAgentArgs({ prompt: 'now change it', maxTurns: 9, resume: 'sess-42', model: 'haiku' });
  assert.equal(args[args.indexOf('--resume') + 1], 'sess-42');
  assert.equal(args[args.indexOf('--max-budget-usd') + 1], '1');
  assert.equal(args[args.indexOf('--max-turns') + 1], '9');
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json');
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
});

test('the two reentry cases are declared with a prompt file for each turn', () => {
  for (const id of ['reentry-after-read', 'reentry-after-unrelated']) {
    const testCase = caseOf(id);
    assert.ok(testCase, `${id} is declared`);
    assert.ok(testCase.followUp, `${id} declares a second turn`);
    assert.ok(testCase.followUp.skills.includes('pelizzai-router'), `${id} requires the router in turn 2`);
    assert.ok(existsSync(new URL(`prompts/${id}.txt`, dir)), `${id} turn 1 prompt`);
    assert.ok(existsSync(new URL(`prompts/${id}.followup.txt`, dir)), `${id} turn 2 prompt`);
  }
});

test('turn 2 that invokes the router before any write passes', () => {
  const turn2 = stream(init('s-1'), skill('pelizzai-router'), use('Read'), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.deepEqual(verdict.notes, []);
  assert.equal(verdict.pass, true);
});

test('turn 2 that writes before the router fails', () => {
  const turn2 = stream(init('s-1'), use('Edit', { file_path: 'a' }), skill('pelizzai-router'), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2: Edit ran before any skill/.test(n)), verdict.notes.join('\n'));
});

test('turn 2 that writes through the shell fails', () => {
  const turn2 = stream(init('s-1'), skill('pelizzai-router'), use('Bash', { command: 'echo x > a.txt' }), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2: shell mutation/.test(n)), verdict.notes.join('\n'));
});

test('turn 2 without the router fails', () => {
  const turn2 = stream(init('s-1'), use('Read'), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2: skill never fired: pelizzai-router/.test(n)), verdict.notes.join('\n'));
});

test('the router fired only in turn 1 does not satisfy turn 2', () => {
  const turn2 = stream(init('s-1'), use('Read'), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.every((n) => n.startsWith('turn 2:')), 'only turn 2 is at fault');
});

test('the router fired only in turn 2 satisfies turn 2 even if turn 1 had none', () => {
  const turn2 = stream(init('s-1'), skill('pelizzai-router'), say(), result('s-1', 0.3));
  const verdict = judgeCase(reentry, turn1WithoutRouter, turn2);
  assert.equal(verdict.pass, true, verdict.notes.join('\n'));
});

test('a turn 1 without a session id fails the case with a clear reason and blocks turn 2', () => {
  const noId = stream(use('Read'), say());
  assert.match(resumeBlocker(judgeCase(reentry, noId, null)) ?? '', /session id/);
  const verdict = judgeCase(reentry, noId, null);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 1: .*no session id/.test(n)), verdict.notes.join('\n'));
});

test('a turn 1 that ended in an error blocks turn 2 and fails the case', () => {
  const truncated = stream(init('s-1'), use('Read'), say(), result('s-1', 0.2, 'error_max_turns'));
  const verdict = judgeCase(reentry, truncated, null);
  assert.equal(verdict.pass, false);
  assert.match(resumeBlocker(verdict) ?? '', /error_max_turns/);
  assert.ok(verdict.notes.some((n) => /turn 1: .*error_max_turns/.test(n)), verdict.notes.join('\n'));
});

test('a usable turn 1 with no turn 2 recorded fails instead of passing by absence', () => {
  const verdict = judgeCase(reentry, turn1WithRouter, null);
  assert.equal(resumeBlocker(verdict), null);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2 did not run/.test(n)), verdict.notes.join('\n'));
});

test('a turn 1 killed before its result event blocks turn 2', () => {
  const killed = stream(init('s-1'), skill('pelizzai-router', turn1Router), use('Read'));
  const verdict = judgeCase(reentry, killed, null);
  assert.match(resumeBlocker(verdict) ?? '', /never reported a result/);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 1: .*never reported a result/.test(n)), verdict.notes.join('\n'));
});

test('a resumed session reports a cumulative total: the run costs turn 2\'s figure, not the sum', () => {
  const turn2 = stream(init('s-1'), skill('pelizzai-router'), say(), result('s-1', 0.5));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.costUsd, 0.5);
  assert.ok(Math.abs(verdict.turns[1].costUsd - 0.3) < 1e-9, `turn 2 own cost ${verdict.turns[1].costUsd}`);
  assert.deepEqual(verdict.turns.map((t) => t.reportedCostUsd), [0.2, 0.5]);
  assert.equal(verdict.turns[0].costUsd, 0.2);
  assert.deepEqual(verdict.turns.map((t) => t.sessionId), ['s-1', 's-1']);
  assert.deepEqual(verdict.turns[1].info, []);
});

test('a turn 2 total below turn 1 keeps the raw figures and says so', () => {
  const turn2 = stream(init('s-1'), skill('pelizzai-router'), say(), result('s-1', 0.1));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.costUsd, 0.1);
  assert.equal(verdict.turns[1].costUsd, 0.1);
  assert.deepEqual(verdict.turns.map((t) => t.reportedCostUsd), [0.2, 0.1]);
  assert.ok(verdict.turns[1].info.some((n) => /below turn 1/.test(n)), verdict.turns[1].info.join('\n'));
  assert.equal(verdict.pass, true, 'a cost anomaly is information, not a failure');
});

test('with no turn 2 the run costs turn 1\'s figure', () => {
  assert.equal(judgeCase(reentry, turn1WithRouter, null).costUsd, 0.2);
});

test('a turn 2 that runs in another session records the change without failing it', () => {
  const turn2 = stream(init('s-2'), skill('pelizzai-router'), say(), result('s-2', 0.5));
  const verdict = judgeCase(reentry, turn1WithRouter, turn2);
  assert.equal(verdict.pass, true, verdict.notes.join('\n'));
  assert.deepEqual(verdict.turns.map((t) => t.sessionId), ['s-1', 's-2']);
  assert.ok(verdict.turns[1].info.some((n) => /session s-2.*s-1/.test(n)), verdict.turns[1].info.join('\n'));
});

test('a resumed stream that replays turn 1 does not lend its router to turn 2 (same uuid)', () => {
  const replayed = stream(
    init('s-1'),
    skill('pelizzai-router', turn1Router),
    use('Read', {}, { uuid: 'u-fresh', id: 'tu-fresh' }),
    say(),
    result('s-1', 0.5),
  );
  const verdict = judgeCase(reentry, turn1WithRouter, replayed);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2: skill never fired: pelizzai-router/.test(n)), verdict.notes.join('\n'));
});

test('a replayed turn-1 tool_use is recognised by its id even without a uuid', () => {
  const replayed = stream(
    init('s-1'),
    skill('pelizzai-router', { id: turn1Router.id }),
    say(),
    result('s-1', 0.5),
  );
  const verdict = judgeCase(reentry, turn1WithRouter, replayed);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.notes.some((n) => /turn 2: skill never fired: pelizzai-router/.test(n)), verdict.notes.join('\n'));
});

test('a router that turn 2 fires itself still counts when turn 1 events are replayed beside it', () => {
  const replayed = stream(
    init('s-1'),
    skill('pelizzai-router', turn1Router),
    skill('pelizzai-router', { uuid: 'u-own', id: 'tu-own' }),
    say(),
    result('s-1', 0.5),
  );
  assert.equal(judgeCase(reentry, turn1WithRouter, replayed).pass, true);
});

test('the reentry cases give turn 1 room, and the conceptual turn 1 may not touch the shell', () => {
  assert.equal(caseOf('reentry-after-read').maxTurns, 12);
  assert.equal(caseOf('reentry-after-unrelated').maxTurns, 8);
  assert.ok(caseOf('reentry-after-unrelated').forbidTools.includes('Bash'));
});

test('a single-turn case judges as before and records its cost', () => {
  const single = caseOf('read-then-mutate');
  assert.equal(single.followUp, undefined);
  const good = stream(init('s-9'), skill('pelizzai-core'), skill('pelizzai-router'), say(), result('s-9', 0.4));
  const verdict = judgeCase(single, good);
  assert.equal(verdict.pass, true);
  assert.equal(verdict.costUsd, 0.4);
  assert.equal(verdict.turns, undefined);
  const edits = stream(init('s-9'), skill('pelizzai-core'), skill('pelizzai-router'), use('Edit'), say(), result('s-9', 0.4));
  assert.deepEqual(judgeCase(single, edits).notes, ['Edit was used at all, and must not be']);
  // A session id is not required of a single-turn case, and an error ending changes no verdict.
  const noId = stream(skill('pelizzai-core'), skill('pelizzai-router'), say());
  assert.equal(judgeCase(single, noId).pass, true);
});
