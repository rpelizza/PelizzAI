import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'scripts/pelizzai.mjs');
const fixtures = fileURLToPath(new URL('./fixtures/usage/', import.meta.url));
const project = join(fixtures, 'project');
const SENTINEL = 'SENTINEL_DO_NOT_LEAK';

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: root, windowsHide: true });
}

function usage(transcripts, extra = []) {
  const result = run(['usage', '--json', '--project', project, '--transcripts', join(fixtures, transcripts), ...extra]);
  assert.equal(result.stdout.includes(SENTINEL), false, result.stdout);
  assert.equal(result.stderr.includes(SENTINEL), false, result.stderr);
  return result;
}

function report(transcripts, extra = []) {
  const result = usage(transcripts, extra);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const body = JSON.parse(result.stdout);
  assert.deepEqual(body.problems, []);
  assert.equal(JSON.stringify(body).includes('src/'), false, result.stdout);
  return body;
}

const GROUP = ['--group', 'ui=src/**'];

test('usage without --transcripts exits 2 and does not scan for transcripts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pelizzai-usage-project-'));
  try {
    const result = run(['usage', '--json', '--project', dir]);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.match(result.stderr, /--transcripts/);
    assert.equal(result.stdout, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('help lists usage and --transcripts', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\busage\b/);
  assert.match(result.stdout, /--transcripts/);
});

test('a missing transcripts path, a bad date and a bad group are wrong usage', () => {
  const missing = run(['usage', '--project', project, '--transcripts', join(project, 'no-such-dir')]);
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stderr, /--transcripts/);
  const badDay = usage('duplicate', ['--since', '2026-02-31']);
  assert.equal(badDay.status, 2, badDay.stderr);
  assert.match(badDay.stderr, /--since/);
  const order = usage('duplicate', ['--since', '2026-12-05', '--until', '2026-12-01']);
  assert.equal(order.status, 2, order.stderr);
  assert.match(order.stderr, /--since is after --until/);
  const group = usage('duplicate', ['--group', 'src/**']);
  assert.equal(group.status, 2, group.stderr);
  assert.match(group.stderr, /--group/);
});

test('an empty transcripts directory reports zeros', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pelizzai-usage-empty-'));
  try {
    const result = run(['usage', '--json', '--project', project, '--transcripts', dir, '--group', 'ui=src/**']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      sessions: 0,
      subagents: 0,
      delegationCalls: 0,
      invalidLines: 0,
      productEdits: { main: 0, subagents: 0 },
      groups: { ui: { subagentsWithEdit: 0, skillInvokedBefore: 0, skillFileReadBefore: 0, delegationCitesSkill: 0, anyOfThree: 0 } },
      problems: [],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a duplicated message.id is one product edit', () => {
  // kills: a count that does not dedupe by message.id
  const body = report('duplicate');
  assert.equal(body.sessions, 1);
  assert.equal(body.productEdits.main, 1);
  assert.equal(body.productEdits.subagents, 0);
  assert.equal(body.invalidLines, 0);
  const grouped = report('duplicate', ['--group', 'ui=src/**', '--group', 'quiet=docs/**']);
  assert.equal(grouped.groups.ui.subagentsWithEdit, 0);
  assert.equal(grouped.groups.quiet.subagentsWithEdit, 0);
  const text = run(['usage', '--project', project, '--transcripts', join(fixtures, 'duplicate')]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Product edits: 1 in the main session, 0 in subagents/);
  assert.equal(text.stdout.includes(SENTINEL), false);
  assert.equal(text.stderr, '');
});

test('the edit in a later block of the same message is kept', () => {
  const body = report('split');
  assert.equal(body.productEdits.main, 1);
  assert.equal(body.sessions, 1);
});

test('an invalid JSON line is counted and its text is not printed', () => {
  const body = report('invalid');
  assert.equal(body.invalidLines, 1);
  assert.equal(body.productEdits.main, 2);
});

test('edits under pelizzai/ or .claude/, or outside the project, are not product edits', () => {
  const body = report('scope');
  assert.equal(body.productEdits.main, 3);
});

test('a duplicated delegation call is counted once', () => {
  const body = report('delegation');
  assert.equal(body.delegationCalls, 1);
  assert.equal(body.sessions, 1);
});

test('a domain skill invoked inside the subagent before its first matching edit counts, and a pelizzai- skill does not', () => {
  const body = report('skill-before', GROUP);
  assert.equal(body.subagents, 1);
  assert.equal(body.delegationCalls, 1);
  assert.equal(body.productEdits.subagents, 1);
  assert.equal(body.productEdits.main, 0);
  assert.deepEqual(body.groups.ui, {
    subagentsWithEdit: 1,
    skillInvokedBefore: 1,
    skillFileReadBefore: 0,
    delegationCitesSkill: 0,
    anyOfThree: 1,
  });
});

test('a domain skill is the folder on disk, not a fixed list of names', () => {
  // kills: a fixed list of skill names
  const dir = mkdtempSync(join(tmpdir(), 'pelizzai-usage-orchard-'));
  const skill = join(dir, '.claude', 'skills', 'orchard-rules');
  const transcripts = join(dir, 'transcripts');
  const sub = join(transcripts, 'sess', 'subagents');
  try {
    mkdirSync(skill, { recursive: true });
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), 'Synthetic domain skill.\n');
    writeFileSync(join(transcripts, 'sess.jsonl'), `${JSON.stringify({ type: 'user', uuid: 'orchard-user', timestamp: '2026-12-06T00:00:00.000Z', message: { role: 'user', content: SENTINEL } })}\n`);
    const lines = [
      { type: 'assistant', uuid: 'orchard-1', timestamp: '2026-12-06T00:01:00.000Z', message: { id: 'orchard-skill', content: [{ type: 'tool_use', id: 'orchard-skill-tool', name: 'Skill', input: { skill: 'orchard-rules' } }] } },
      { type: 'assistant', uuid: 'orchard-2', timestamp: '2026-12-06T00:02:00.000Z', message: { id: 'orchard-edit', content: [{ type: 'tool_use', id: 'orchard-edit-tool', name: 'Edit', input: { file_path: 'src/app.ts', old_string: SENTINEL, new_string: 'a' } }] } },
    ];
    writeFileSync(join(sub, 'agent-a.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    const result = run(['usage', '--json', '--project', dir, '--transcripts', transcripts, ...GROUP]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(result.stdout.includes(SENTINEL), false);
    assert.equal(JSON.parse(result.stdout).groups.ui.skillInvokedBefore, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a Read of a domain SKILL.md before the edit is measure (b) on its own', () => {
  const body = report('read-before', GROUP);
  assert.deepEqual(body.groups.ui, {
    subagentsWithEdit: 1,
    skillInvokedBefore: 0,
    skillFileReadBefore: 1,
    delegationCitesSkill: 0,
    anyOfThree: 1,
  });
});

test('a shell read of a domain SKILL.md before the edit is measure (b)', () => {
  const body = report('bash-read', GROUP);
  assert.equal(body.groups.ui.skillFileReadBefore, 1);
  assert.equal(body.groups.ui.skillInvokedBefore, 0);
  assert.equal(body.groups.ui.delegationCitesSkill, 0);
  assert.equal(body.groups.ui.anyOfThree, 1);
});

test('a delegation prompt that names a domain skill is measure (c), and the prompt is not printed', () => {
  const body = report('cite', GROUP);
  assert.equal(body.delegationCalls, 1);
  assert.deepEqual(body.groups.ui, {
    subagentsWithEdit: 1,
    skillInvokedBefore: 0,
    skillFileReadBefore: 0,
    delegationCitesSkill: 1,
    anyOfThree: 1,
  });
  const windowed = report('cite', [...GROUP, '--since', '2026-12-04', '--until', '2026-12-04']);
  assert.equal(windowed.delegationCalls, 0);
  assert.equal(windowed.productEdits.subagents, 1);
  assert.equal(windowed.groups.ui.delegationCitesSkill, 0);
  assert.equal(windowed.groups.ui.subagentsWithEdit, 1);
  assert.equal(windowed.groups.ui.anyOfThree, 0);
});

test('a citation has to be the whole skill name', () => {
  const body = report('cite-boundary', GROUP);
  assert.equal(body.groups.ui.subagentsWithEdit, 1);
  assert.equal(body.groups.ui.delegationCitesSkill, 0);
  assert.equal(body.groups.ui.anyOfThree, 0);
});

test('a subagent with no linked delegation call does not inherit another call', () => {
  const body = report('unlinked', GROUP);
  assert.equal(body.delegationCalls, 1);
  assert.equal(body.groups.ui.skillInvokedBefore, 1);
  assert.equal(body.groups.ui.delegationCitesSkill, 0);
  assert.equal(body.groups.ui.anyOfThree, 1);
});

test('each group uses the first product edit that matches its own glob', () => {
  const body = report('groups', ['--group', 'ui=src/**', '--group', 'api=server/**']);
  assert.equal(body.productEdits.subagents, 2);
  assert.equal(body.groups.ui.subagentsWithEdit, 1);
  assert.equal(body.groups.ui.skillInvokedBefore, 0);
  assert.equal(body.groups.ui.anyOfThree, 0);
  assert.equal(body.groups.api.subagentsWithEdit, 1);
  assert.equal(body.groups.api.skillInvokedBefore, 1);
  assert.equal(body.groups.api.anyOfThree, 1);
});

test('an event uuid already seen in an earlier file is not counted twice', () => {
  const body = report('uuid-replay');
  assert.equal(body.sessions, 2);
  assert.equal(body.productEdits.main, 1);
});

test('a replayed uuid still counts for the subagent before-edit measure', () => {
  const body = report('replay-behavior', GROUP);
  assert.equal(body.productEdits.subagents, 0);
  assert.equal(body.groups.ui.subagentsWithEdit, 1);
});

test('a workflow subagent file counts as a subagent', () => {
  const body = report('workflow');
  assert.equal(body.sessions, 1);
  assert.equal(body.subagents, 1);
  assert.equal(body.productEdits.subagents, 1);
  assert.equal(body.productEdits.main, 0);
});

test('--since and --until keep events by the UTC date of timestamp, inclusive', () => {
  const all = report('dates');
  assert.equal(all.productEdits.main, 5);
  assert.equal(all.sessions, 1);
  const day = report('dates', ['--since', '2026-12-04', '--until', '2026-12-04']);
  assert.equal(day.productEdits.main, 1);
  assert.equal(day.sessions, 1);
});

test('an edit whose absolute path resolves outside the project is ignored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pelizzai-usage-outside-'));
  const outside = join(tmpdir(), 'pelizzai-usage-not-a-product.ts');
  try {
    const lines = [
      { type: 'assistant', uuid: 'out-1', timestamp: '2026-12-06T00:00:00.000Z', message: { id: 'out-1', content: [{ type: 'tool_use', id: 'out-tool', name: 'Write', input: { file_path: outside, content: SENTINEL } }] } },
      { type: 'assistant', uuid: 'out-2', timestamp: '2026-12-06T00:00:01.000Z', message: { id: 'out-2', content: [{ type: 'tool_use', id: 'in-tool', name: 'Edit', input: { file_path: 'src/app.ts', old_string: SENTINEL, new_string: 'a' } }] } },
    ];
    writeFileSync(join(dir, 'sess.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    const result = run(['usage', '--json', '--project', project, '--transcripts', dir]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes(SENTINEL), false);
    assert.equal(result.stdout.includes(outside), false);
    assert.equal(JSON.parse(result.stdout).productEdits.main, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a child subagent file that sorts before its parent still counts the delegation citation', () => {
  const transcripts = mkdtempSync(join(tmpdir(), 'pelizzai-usage-nested-'));
  const sub = join(transcripts, 'sess', 'subagents');
  try {
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(transcripts, 'sess.jsonl'), `${JSON.stringify({ type: 'user', uuid: 'nested-user', timestamp: '2026-12-06T00:00:00.000Z', message: { role: 'user', content: SENTINEL } })}\n`);
    const parent = { type: 'assistant', uuid: 'nested-parent', timestamp: '2026-12-06T00:01:00.000Z', message: { id: 'nested-call', content: [{ type: 'tool_use', id: 'agent-child', name: 'Agent', input: { prompt: 'Use widget-kit before editing. SENTINEL_DO_NOT_LEAK' } }] } };
    const child = { type: 'assistant', uuid: 'nested-child', timestamp: '2026-12-06T00:02:00.000Z', message: { id: 'nested-edit', content: [{ type: 'tool_use', id: 'nested-edit-tool', name: 'Edit', input: { file_path: 'src/app.ts', old_string: SENTINEL, new_string: 'a' } }] } };
    writeFileSync(join(sub, 'agent-a.jsonl'), `${JSON.stringify(child)}\n`);
    writeFileSync(join(sub, 'agent-a.meta.json'), `${JSON.stringify({ toolUseId: 'agent-child' })}\n`);
    writeFileSync(join(sub, 'agent-z.jsonl'), `${JSON.stringify(parent)}\n`);
    const result = run(['usage', '--json', '--project', project, '--transcripts', transcripts, ...GROUP]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(result.stdout.includes(SENTINEL), false);
    const body = JSON.parse(result.stdout);
    assert.equal(body.delegationCalls, 1);
    assert.equal(body.groups.ui.delegationCitesSkill, 1);
    assert.equal(body.groups.ui.anyOfThree, 1);
  } finally {
    rmSync(transcripts, { recursive: true, force: true });
  }
});

test('a transcript symlink that leaves the folder is not read', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pelizzai-usage-link-'));
  const outside = join(tmpdir(), 'pelizzai-usage-linked.jsonl');
  try {
    writeFileSync(outside, `${JSON.stringify({ type: 'user', uuid: 'linked', timestamp: '2026-12-06T00:00:00.000Z', message: { role: 'user', content: SENTINEL } })}\n`);
    try {
      symlinkSync(outside, join(dir, 'sneak.jsonl'));
    } catch (error) {
      if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
        t.skip(`links unavailable here: ${error.code}`);
        return;
      }
      throw error;
    }
    const before = readdirSync(dir);
    const result = run(['usage', '--json', '--project', project, '--transcripts', dir]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stdout.includes(SENTINEL), false);
    assert.equal(result.stderr.includes(SENTINEL), false);
    const body = JSON.parse(result.stdout);
    assert.equal(body.sessions, 0);
    assert.equal(body.problems.length, 1);
    assert.equal(body.problems[0].code, 'leaves-transcripts');
    assert.deepEqual(readdirSync(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { force: true });
  }
});

test('usage writes nothing next to the transcripts it reads', () => {
  const dir = join(fixtures, 'duplicate');
  const before = readdirSync(dir);
  const result = usage('duplicate');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(dir), before);
  assert.equal(readFileSync(join(dir, 'sess.jsonl'), 'utf8').includes(SENTINEL), true);
});
