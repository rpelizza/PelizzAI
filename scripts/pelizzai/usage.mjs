// `pelizzai usage`: counts over one folder of transcripts. The report is aggregates only.
// Message text, tool output and prompts are reduced to flags while the line is in hand and are
// never copied onto the report, the console or a file.
//
// A product edit is Edit, Write, MultiEdit or NotebookEdit whose path resolves inside the project
// and is not under pelizzai/ or .claude/. A path that resolves outside the project (the OS temp
// directory, the user .claude directory, anywhere else) is not a product edit.
//
// --since and --until keep an event when its timestamp falls on that UTC calendar day, inclusive.
// With either flag set, an event with no usable timestamp is left out. The four group measures
// look at what a subagent received before its first product edit that matches that group's glob.
//
// message.id: one assistant message is stored as several events that share it (one per content
// block), and a replay stores it again. Tool uses of one message are counted once, by tool id.
// uuid: an event whose uuid was already seen in an earlier file is left out of the volume sums
// (edits, delegation calls) and is kept for that file's own before-edit measures.
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { printJson, resolveInside } from './lib.mjs';
import { matchGlob } from './glob.mjs';

export class UsageError extends Error {}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const GROUP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function staysInside(rootReal, target) {
  try {
    const real = realpathSync.native(target);
    const path = relative(rootReal, real);
    return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
  } catch {
    return false;
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDay(value, flag) {
  if (value === undefined) return null;
  const match = DAY.exec(value);
  if (!match) throw new UsageError(`${flag} must be a date YYYY-MM-DD.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new UsageError(`${flag} must be a date YYYY-MM-DD.`);
  }
  return value;
}

function eventDay(timestamp) {
  if (typeof timestamp !== 'string' || timestamp === '') return null;
  const ms = Date.parse(timestamp);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

function inWindow(timestamp, since, until) {
  if (!since && !until) return true;
  const day = eventDay(timestamp);
  if (!day) return false;
  if (since && day < since) return false;
  if (until && day > until) return false;
  return true;
}

function parseGroups(values) {
  const groups = [];
  const seen = new Set();
  for (const value of values ?? []) {
    const eq = value.indexOf('=');
    if (eq <= 0 || eq === value.length - 1) throw new UsageError('--group must be <name>=<glob>.');
    const name = value.slice(0, eq);
    const glob = value.slice(eq + 1);
    if (!GROUP_NAME.test(name)) throw new UsageError(`--group name "${name}" must be letters, digits, "_" or "-".`);
    if (glob.includes('\\')) throw new UsageError('--group globs use forward slashes.');
    if (seen.has(name)) throw new UsageError(`--group ${name} was given twice.`);
    seen.add(name);
    groups.push({ name, glob });
  }
  return groups;
}

function requireTranscripts(value) {
  if (value === undefined) throw new UsageError('--transcripts is required. usage does not scan for transcripts on its own.');
  const dir = resolve(value);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new UsageError(`--transcripts is not a directory: ${dir}`);
  let real;
  try {
    real = realpathSync.native(dir);
  } catch {
    throw new UsageError(`--transcripts is not a directory: ${dir}`);
  }
  return { dir, real };
}

function discoverDomainSkills(project) {
  const dir = resolveInside(project, '.claude', 'skills');
  if (dir === null || !existsSync(dir)) return [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const names = [];
  for (const entry of entries) {
    if (entry.name.startsWith('pelizzai-') || entry.name.startsWith('.')) continue;
    const skillDir = resolveInside(project, '.claude', 'skills', entry.name);
    if (skillDir === null) continue;
    try {
      if (!statSync(skillDir).isDirectory()) continue;
    } catch {
      continue;
    }
    names.push(entry.name);
  }
  names.sort((left, right) => left.localeCompare(right));
  return names;
}

function productRelative(project, raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  const base = resolve(project);
  const rel = relative(base, resolve(base, raw));
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  if (resolveInside(project, rel) === null) return null;
  const norm = rel.replace(/\\/g, '/');
  if (norm === 'pelizzai' || norm.startsWith('pelizzai/')) return null;
  if (norm === '.claude' || norm.startsWith('.claude/')) return null;
  return norm;
}

function editPath(name, input) {
  if (!EDIT_TOOLS.has(name)) return null;
  if (name === 'NotebookEdit') return input.notebook_path ?? input.file_path;
  return input.file_path;
}

function skillToken(raw, skills) {
  if (typeof raw !== 'string' || raw === '') return null;
  const token = raw.split(/[/\\:]/).filter(Boolean).pop();
  return skills.has(token) ? token : null;
}

function cited(prompt, skills) {
  if (typeof prompt !== 'string' || prompt === '') return [];
  const found = [];
  for (const name of skills) {
    const body = escapeRegExp(name);
    if (new RegExp(`(?:^|[^A-Za-z0-9-])${body}(?:$|[^A-Za-z0-9-])`).test(prompt)) found.push(name);
  }
  return found;
}

function skillFileMentioned(text, name) {
  if (typeof text !== 'string' || text === '') return false;
  const norm = text.replace(/\\/g, '/');
  const needle = `.claude/skills/${name}/SKILL.md`;
  let from = 0;
  while (from <= norm.length) {
    const index = norm.indexOf(needle, from);
    if (index === -1) return false;
    const before = index === 0 ? '' : norm[index - 1];
    const after = norm[index + needle.length] ?? '';
    const open = before === '' || before === '/' || before === '"' || before === "'" || before === ' ' || before === '=';
    const close = after === '' || /[\s"'|&;]/.test(after);
    if (open && close) return true;
    from = index + needle.length;
  }
  return false;
}

function readsOf(name, input, skills) {
  const found = [];
  const text = name === 'Read' ? (input.file_path ?? input.path) : (name === 'Bash' ? input.command : '');
  for (const skill of skills) {
    if (skillFileMentioned(text, skill)) found.push(skill);
  }
  return found;
}

// Pull only the flags the report needs. The prompt and the file contents die with this call.
function observe(block, project, skills) {
  const input = block.input && typeof block.input === 'object' ? block.input : {};
  return {
    id: typeof block.id === 'string' ? block.id : '',
    name: block.name,
    skill: block.name === 'Skill' ? skillToken(input.skill, skills) : null,
    reads: readsOf(block.name, input, skills),
    cited: block.name === 'Agent' ? cited(input.prompt, skills) : [],
    edit: productRelative(project, editPath(block.name, input)),
  };
}

function toolKey(observed) {
  if (observed.id !== '') return `id:${observed.id}`;
  return `anon:${observed.name}:${observed.edit ?? ''}`;
}

function emptyGroup() {
  return {
    subagentsWithEdit: 0,
    skillInvokedBefore: 0,
    skillFileReadBefore: 0,
    delegationCitesSkill: 0,
    anyOfThree: 0,
  };
}

async function readEvents(file, onEvent) {
  let invalid = 0;
  let failed = false;
  const stream = createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === '') continue;
      let event;
      try {
        event = JSON.parse(trimmed);
      } catch {
        invalid += 1;
        continue;
      }
      if (!event || typeof event !== 'object' || Array.isArray(event)) {
        invalid += 1;
        continue;
      }
      if (onEvent(event) === false) break;
    }
  } catch {
    failed = true;
  } finally {
    lines.close();
    stream.destroy();
  }
  return { invalid, failed };
}

async function firstEpoch(file) {
  let found = null;
  await readEvents(file, (event) => {
    if (typeof event.timestamp !== 'string') return;
    const ms = Date.parse(event.timestamp);
    if (Number.isNaN(ms)) return;
    found = ms;
    return false;
  });
  return found;
}

function listEntries(dir, problems) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    problems.push({ code: 'unreadable', path: dir });
    return [];
  }
}

function listSessions(dir, realRoot, problems) {
  const sessions = [];
  for (const entry of listEntries(dir, problems)) {
    if (!entry.name.endsWith('.jsonl')) continue;
    const file = join(dir, entry.name);
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (!staysInside(realRoot, file)) {
      problems.push({ code: 'leaves-transcripts', path: file });
      continue;
    }
    sessions.push({ file, id: entry.name.slice(0, -'.jsonl'.length) });
  }
  return sessions;
}

function collectAgentFiles(dir, realRoot, problems, found) {
  for (const entry of listEntries(dir, problems)) {
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink() && !staysInside(realRoot, full)) {
      problems.push({ code: 'leaves-transcripts', path: full });
      continue;
    }
    if (!entry.name.startsWith('agent-') || !entry.name.endsWith('.jsonl')) continue;
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (!staysInside(realRoot, full)) {
      problems.push({ code: 'leaves-transcripts', path: full });
      continue;
    }
    found.push(full);
  }
}

function listSubagents(transcripts, sessionId, realRoot, problems) {
  const base = join(transcripts, sessionId, 'subagents');
  if (!existsSync(base)) return [];
  if (!staysInside(realRoot, base)) {
    problems.push({ code: 'leaves-transcripts', path: base });
    return [];
  }
  const found = [];
  collectAgentFiles(base, realRoot, problems, found);
  const workflows = join(base, 'workflows');
  if (existsSync(workflows) && staysInside(realRoot, workflows)) {
    for (const flow of listEntries(workflows, problems)) {
      const dir = join(workflows, flow.name);
      if (!flow.isDirectory() && !flow.isSymbolicLink()) continue;
      if (!staysInside(realRoot, dir)) {
        problems.push({ code: 'leaves-transcripts', path: dir });
        continue;
      }
      collectAgentFiles(dir, realRoot, problems, found);
    }
  }
  found.sort((left, right) => left.localeCompare(right));
  return found;
}

function linkedToolUseId(jsonlPath, realRoot, problems) {
  const meta = jsonlPath.replace(/\.jsonl$/, '.meta.json');
  if (!existsSync(meta)) return null;
  if (!staysInside(realRoot, meta)) {
    problems.push({ code: 'leaves-transcripts', path: meta });
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(meta, 'utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.toolUseId !== 'string' || parsed.toolUseId === '') return null;
  return parsed.toolUseId;
}

function applyGroups(timeline, toolUseId, groups, delegations, report) {
  const names = toolUseId ? delegations.get(toolUseId) : undefined;
  const delegationCites = Array.isArray(names) && names.length > 0;
  for (const group of groups) {
    const bucket = report.groups[group.name];
    let first = -1;
    for (let index = 0; index < timeline.length; index += 1) {
      if (timeline[index].kind === 'edit' && matchGlob(group.glob, timeline[index].path)) {
        first = index;
        break;
      }
    }
    if (first === -1) continue;
    bucket.subagentsWithEdit += 1;
    let invoked = false;
    let read = false;
    for (let index = 0; index < first; index += 1) {
      if (timeline[index].kind === 'skill') invoked = true;
      if (timeline[index].kind === 'read') read = true;
    }
    if (invoked) bucket.skillInvokedBefore += 1;
    if (read) bucket.skillFileReadBefore += 1;
    if (delegationCites) bucket.delegationCitesSkill += 1;
    if (invoked || read || delegationCites) bucket.anyOfThree += 1;
  }
}

function consume(event, state) {
  if (!inWindow(event.timestamp, state.since, state.until)) return;
  state.saw = true;
  const uuid = typeof event.uuid === 'string' && event.uuid !== '' ? event.uuid : null;
  const replay = uuid !== null && state.seenUuids.has(uuid);
  if (uuid && !replay) state.seenUuids.add(uuid);

  const content = event.message?.content;
  if (!Array.isArray(content)) return;
  const messageId = typeof event.message.id === 'string' && event.message.id !== '' ? event.message.id : null;
  for (const block of content) {
    if (!block || block.type !== 'tool_use' || typeof block.name !== 'string') continue;
    const observed = observe(block, state.project, state.skills);
    if (messageId) {
      let seen = state.seenTools.get(messageId);
      if (!seen) {
        seen = new Set();
        state.seenTools.set(messageId, seen);
      }
      const key = toolKey(observed);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    if (!replay) {
      if (observed.name === 'Agent') {
        state.report.delegationCalls += 1;
        if (observed.id !== '' && !state.delegations.has(observed.id)) state.delegations.set(observed.id, observed.cited);
      }
      if (observed.edit && state.side) state.report.productEdits[state.side] += 1;
    }
    if (!state.timeline) continue;
    if (observed.skill) state.timeline.push({ kind: 'skill' });
    if (observed.reads.length) state.timeline.push({ kind: 'read' });
    if (observed.edit) state.timeline.push({ kind: 'edit', path: observed.edit });
  }
}

async function consumeFile(file, state) {
  state.saw = false;
  state.seenTools = new Map();
  state.timeline = state.behavior ? [] : null;
  const { invalid, failed } = await readEvents(file, (event) => consume(event, state));
  state.report.invalidLines += invalid;
  if (failed) state.report.problems.push({ code: 'unreadable', path: file });
  if (state.saw) {
    if (state.side === 'main') state.report.sessions += 1;
    else state.report.subagents += 1;
  }
  // Group measures wait until every subagent file of the session has been indexed.
  // A child whose name sorts first would otherwise miss the parent's delegation.
  if (state.behavior && !state.deferGroups) {
    applyGroups(state.timeline, state.toolUseId, state.groups, state.delegations, state.report);
  }
}

function printText(report) {
  const lines = [
    `Sessions: ${report.sessions}`,
    `Subagents: ${report.subagents}`,
    `Delegation calls: ${report.delegationCalls}`,
    `Product edits: ${report.productEdits.main} in the main session, ${report.productEdits.subagents} in subagents`,
    `Invalid lines: ${report.invalidLines}`,
  ];
  const names = Object.keys(report.groups);
  if (names.length) {
    lines.push('Groups:');
    for (const name of names) {
      const group = report.groups[name];
      const noun = group.subagentsWithEdit === 1 ? 'subagent' : 'subagents';
      lines.push(`  ${name}: ${group.subagentsWithEdit} ${noun} with an edit; skill invoked before ${group.skillInvokedBefore}; SKILL.md read before ${group.skillFileReadBefore}; delegation cites a skill ${group.delegationCitesSkill}; any of the three ${group.anyOfThree}`);
    }
  }
  if (report.problems.length) {
    lines.push('Problems:');
    for (const problem of report.problems) lines.push(`  ${problem.code} ${problem.path}`);
  }
  console.log(lines.join('\n'));
}

export async function run({ root, json, args }) {
  try {
    const since = parseDay(args.since, '--since');
    const until = parseDay(args.until, '--until');
    if (since && until && since > until) throw new UsageError('--since is after --until.');
    const groups = parseGroups(args.groups);
    const transcripts = requireTranscripts(args.transcripts);
    const skills = new Set(discoverDomainSkills(root));
    const report = {
      sessions: 0,
      subagents: 0,
      delegationCalls: 0,
      invalidLines: 0,
      productEdits: { main: 0, subagents: 0 },
      groups: Object.fromEntries(groups.map((group) => [group.name, emptyGroup()])),
      problems: [],
    };
    const state = {
      project: root,
      since,
      until,
      groups,
      skills,
      seenUuids: new Set(),
      delegations: new Map(),
      report,
    };
    const sessions = listSessions(transcripts.dir, transcripts.real, report.problems);
    const ordered = [];
    for (const session of sessions) ordered.push({ ...session, first: await firstEpoch(session.file) });
    ordered.sort((left, right) => {
      if (left.first === null && right.first === null) return left.file.localeCompare(right.file);
      if (left.first === null) return 1;
      if (right.first === null) return -1;
      if (left.first !== right.first) return left.first - right.first;
      return left.file.localeCompare(right.file);
    });
    for (const session of ordered) {
      await consumeFile(session.file, { ...state, side: 'main', behavior: false, toolUseId: null });
      const pending = [];
      for (const file of listSubagents(transcripts.dir, session.id, transcripts.real, report.problems)) {
        const toolUseId = linkedToolUseId(file, transcripts.real, report.problems);
        const sub = { ...state, side: 'subagents', behavior: true, toolUseId, deferGroups: true };
        await consumeFile(file, sub);
        pending.push({ timeline: sub.timeline, toolUseId });
      }
      for (const item of pending) applyGroups(item.timeline, item.toolUseId, state.groups, state.delegations, state.report);
    }
    if (json) printJson(report);
    else printText(report);
    return report.problems.length ? 1 : 0;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`pelizzai usage: ${error.message}`);
    return 2;
  }
}
