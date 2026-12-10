// `pelizzai task`: the local record of a task. One JSON file per task under
// `<git common dir>/pelizzai/tasks/<slug>.json`: inside `.git`, shared by every worktree of the
// repository, never part of the working tree, so it never shows in `git status`, never reaches a
// commit and is not lost when a branch is switched or a worktree is removed.
//
// The record holds what the harness must be able to ask later without trusting memory: the risk
// level (and the justification when it was lowered), the approvals (what, hash, source), the review
// rounds per task, and the seal. This command only stores and reads them; it decides nothing.
//
// Exit codes: 0 done; 1 a problem was found (a task that `show` cannot find, a record that is
// malformed); 2 wrong usage or an unusable environment (not a Git repository, a refused input).
// A write is atomic (a temporary file in the same folder, then a rename): a reader sees the old
// record or the new one, never half of one. `writeSync` may report a short write, so the temporary
// file is not published until every byte has been written. Two commands changing the same record
// at the same moment are not serialized: the last one wins, and the file is still whole.
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, renameSync, rmSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { capture, gitCommonDir, printJson, readText } from './lib.mjs';

export const SCHEMA = 1;
export const LEVELS = Object.freeze(['N0', 'N1', 'N2']);
const RANK = Object.freeze({ N0: 0, N1: 1, N2: 2 });

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const SLUG_MAX = 100;
// A Windows device name is a device whatever the extension: `con.json` would not be a file.
const RESERVED_SLUG = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const RECORD_FILE = /^([a-z0-9][a-z0-9-]*)\.json$/;
const SIGNAL_ID = /^[a-z][a-z0-9-]*$/;
const APPROVAL_KIND = /^[a-z][a-z0-9-]*$/;
const ROUND_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ROUND_ID_MAX = 64;
const SHA256 = /^[0-9a-f]{64}$/;
const GIT_OBJECT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
// A one-line value: no control character, and none of the three Unicode line breaks (NEL, LS, PS).
const CONTROL = /[\u0000-\u001f\u007f\u0085\u2028\u2029]/;

// The options each subcommand takes (the keys of args); anything else is refused, so that
// `task init --level N1` is an error rather than a level that was silently not recorded.
const SUBCOMMANDS = {
  init: { allowed: ['slug', 'branch'], required: ['slug'], summary: 'create the record of a task' },
  show: { allowed: ['slug'], required: [], summary: 'print a record (default: the task of the current branch)' },
  list: { allowed: [], required: [], summary: 'list the records of this repository' },
  'set-level': { allowed: ['slug', 'level', 'signals', 'downgradeFrom', 'justification'], required: ['level'], summary: 'record the risk level' },
  'add-approval': { allowed: ['slug', 'what', 'hash', 'source'], required: ['what', 'hash', 'source'], summary: 'record an approval' },
  'bump-round': { allowed: ['slug', 'task'], required: ['task'], summary: 'count one more review round of a task' },
  'set-seal': { allowed: ['slug', 'head', 'tree'], required: ['head', 'tree'], summary: 'record the seal' },
};
export const SUBCOMMAND_NAMES = Object.freeze(Object.keys(SUBCOMMANDS));

// An input that was refused: exit 2. A record that cannot be trusted: exit 1.
export class TaskUsageError extends Error {}
export class TaskProblemError extends Error {}
class MissingTaskError extends Error {}

const flagOf = (key) => `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
const isMapping = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// ------------------------------------------------------------------ inputs

function checkSlug(slug) {
  if (!SLUG.test(slug) || slug.length > SLUG_MAX) {
    throw new TaskUsageError(`--slug "${slug}" is not a slug: lower-case letters, digits and dashes, starting with a letter or a digit, at most ${SLUG_MAX} characters.`);
  }
  if (RESERVED_SLUG.test(slug)) throw new TaskUsageError(`--slug "${slug}" is a reserved device name on Windows; pick another.`);
  return slug;
}

function checkLevel(value, flag) {
  if (!LEVELS.includes(value)) throw new TaskUsageError(`${flag} must be one of ${LEVELS.join(', ')}, not "${value}".`);
  return value;
}

function checkLine(value, flag) {
  if (value.trim() === '') throw new TaskUsageError(`${flag} must not be empty.`);
  if (CONTROL.test(value)) throw new TaskUsageError(`${flag} must be one line, with no control characters.`);
  return value.trim();
}

// `none` alone clears the list; it is not a signal id on its own or inside a list.
function checkSignals(value) {
  if (value === 'none') return [];
  const ids = value.split(',');
  for (const id of ids) {
    if (id === 'none') throw new TaskUsageError('--signals: "none" clears the list and must be the only value.');
    if (!SIGNAL_ID.test(id)) throw new TaskUsageError(`--signals: "${id}" is not a signal id (lower-case letters, digits and dashes, starting with a letter); separate them with commas, or give "none" to clear the list.`);
  }
  return [...new Set(ids)];
}

function checkHash(value, pattern, flag, shape) {
  const lower = value.toLowerCase();
  if (!pattern.test(lower)) throw new TaskUsageError(`${flag} must be ${shape}.`);
  return lower;
}

function checkBranch(root, name) {
  const result = capture('git', ['-C', root, 'check-ref-format', '--branch', name]);
  if (result.status !== 0 || result.stdout.trim() !== name) throw new TaskUsageError(`--branch "${name}" is not a branch name.`);
  return name;
}

function checkOptions(subcommand, args) {
  const spec = SUBCOMMANDS[subcommand];
  for (const key of Object.keys(args)) {
    if (key !== 'subcommand' && !spec.allowed.includes(key)) throw new TaskUsageError(`${flagOf(key)} is not an option of "task ${subcommand}".`);
  }
  for (const key of spec.required) {
    if (args[key] === undefined) throw new TaskUsageError(`"task ${subcommand}" needs ${flagOf(key)}.`);
  }
}

// ------------------------------------------------------------------ the record

function newRecord(slug, branch, now) {
  return {
    schema: SCHEMA,
    slug,
    branch,
    createdAt: now,
    updatedAt: now,
    level: { value: null, signals: [], downgrade: null },
    approvals: [],
    reviewRounds: {},
    seal: null,
  };
}

// Throws a TaskProblemError naming the file when the content is not a record this version wrote.
function checkRecord(record, slug, file) {
  const fail = (why) => { throw new TaskProblemError(`${file}: ${why}`); };
  if (!isMapping(record)) fail('the record is not a JSON object.');
  if (record.schema !== SCHEMA) fail(`the schema is ${JSON.stringify(record.schema)}; this version reads ${SCHEMA}.`);
  if (record.slug !== slug) fail(`the slug inside is ${JSON.stringify(record.slug)}, not "${slug}".`);
  if (typeof record.branch !== 'string' || record.branch === '') fail('branch must be a non-empty string.');
  for (const key of ['createdAt', 'updatedAt']) {
    if (typeof record[key] !== 'string' || !ISO.test(record[key])) fail(`${key} must be an ISO 8601 UTC date.`);
  }
  const level = record.level;
  if (!isMapping(level)) fail('level must be an object.');
  if (level.value !== null && !LEVELS.includes(level.value)) fail(`level.value must be null or one of ${LEVELS.join(', ')}.`);
  if (!Array.isArray(level.signals) || level.signals.some((id) => typeof id !== 'string')) fail('level.signals must be a list of strings.');
  if (level.downgrade !== null) {
    const down = level.downgrade;
    if (!isMapping(down) || !LEVELS.includes(down.from) || typeof down.justification !== 'string' || typeof down.at !== 'string' || !ISO.test(down.at)) {
      fail('level.downgrade must be null or { from, justification, at }.');
    }
  }
  if (!Array.isArray(record.approvals)) fail('approvals must be a list.');
  for (const approval of record.approvals) {
    if (!isMapping(approval) || typeof approval.what !== 'string' || typeof approval.hash !== 'string' || !SHA256.test(approval.hash)
      || typeof approval.at !== 'string' || !ISO.test(approval.at) || typeof approval.source !== 'string') {
      fail('every approval must be { what, hash, at, source }, the hash being 64 hex characters.');
    }
  }
  if (!isMapping(record.reviewRounds) || Object.values(record.reviewRounds).some((count) => !Number.isInteger(count) || count < 0)) {
    fail('reviewRounds must map each id to a whole number, zero or more.');
  }
  if (record.seal !== null) {
    const seal = record.seal;
    if (!isMapping(seal) || typeof seal.head !== 'string' || !GIT_OBJECT.test(seal.head) || typeof seal.tree !== 'string' || !GIT_OBJECT.test(seal.tree)
      || typeof seal.at !== 'string' || !ISO.test(seal.at)) {
      fail('seal must be null or { head, tree, at }.');
    }
  }
  return record;
}

function readRecord(file, slug) {
  const firstLine = (error) => String(error?.message ?? error).split('\n')[0];
  // `readFileSync` follows a link, and a JSON error quotes a piece of the target. Look at the
  // directory entry itself: a link or a special file is refused before any byte is read.
  let info;
  try {
    info = lstatSync(file);
  } catch (error) {
    throw new TaskProblemError(`${file}: could not be read (${firstLine(error)}).`);
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new TaskProblemError(`the task record ${file} is a link or not a regular file; it was not read.`);
  }
  let text;
  try {
    text = readText(file);
  } catch (error) {
    throw new TaskProblemError(`${file}: could not be read (${firstLine(error)}).`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new TaskProblemError(`${file}: not valid JSON (${firstLine(error)}).`);
  }
  return checkRecord(parsed, slug, file);
}

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

// On Windows a rename onto a file that is open for a moment (a reader, an indexer, an antivirus
// scan) fails with EPERM, EACCES or EBUSY: a short retry, then the error as it is.
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (attempt >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error;
      sleep(25 * (attempt + 1));
    }
  }
}

export class FileExistsError extends Error {}

// `writeSync` returns how many bytes the operating system accepted, which can be fewer than asked.
// Node's own writeFileSync loops for that reason. A short count must not be published.
export function writeAll(write, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = write(buffer, offset, buffer.length - offset);
    if (!Number.isInteger(written) || written <= 0 || written > buffer.length - offset) {
      const error = new Error('the temporary file was not written completely');
      error.code = 'EIO';
      throw error;
    }
    offset += written;
  }
}

function writeTemp(file, text) {
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  let descriptor;
  try {
    descriptor = openSync(temp, 'wx');
    writeAll((buffer, offset, length) => writeSync(descriptor, buffer, offset, length), Buffer.from(text));
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    return temp;
  } catch (error) {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(temp, { force: true });
    throw error;
  }
}

// Gives the temporary file its final name only if nothing has that name: a hard link either
// creates the name or fails with EEXIST, so two creators at once cannot both win. A file system
// with no hard links falls back to a check and a rename, which a very close race can defeat.
function linkExclusive(temp, file) {
  try {
    linkSync(temp, file);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new FileExistsError(file);
    if (!['EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(error?.code)) throw error;
    if (existsSync(file)) throw new FileExistsError(file);
    renameWithRetry(temp, file);
  }
}

// `exclusive`: the file must not exist yet (a FileExistsError otherwise). Either way the content
// appears whole under its name, or not at all, and no temporary file is left.
export function writeAtomic(file, text, { exclusive = false } = {}) {
  const temp = writeTemp(file, text);
  try {
    if (exclusive) linkExclusive(temp, file);
    else renameWithRetry(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

const serialize = (record) => `${JSON.stringify(record, null, 2)}\n`;

// ------------------------------------------------------------------ where the records are

function tasksDirectory(root) {
  const common = gitCommonDir(root);
  if (common === null) throw new TaskUsageError('this directory is not inside a Git repository: the task record lives in its Git directory.');
  return { common, directory: join(common, 'pelizzai', 'tasks') };
}

function nearestExisting(path) {
  let current = path;
  for (;;) {
    if (existsSync(current)) return current;
    const parent = dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

function outsideCommon(common, target) {
  const from = relative(realpathSync.native(common), realpathSync.native(target));
  return from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from);
}

// The logical path is under the Git common dir. A link planted there would write the record into
// the working tree (it would show in `git status`) or outside the repository. Refuse before use.
function guardTasksDirectory(common, directory, { create }) {
  const problem = `the task directory ${directory} leaves the Git directory through a link; it was not used.`;
  const check = (target) => {
    try {
      if (outsideCommon(common, target)) throw new TaskProblemError(problem);
    } catch (error) {
      if (error instanceof TaskProblemError) throw error;
      throw new TaskProblemError(`the task directory could not be resolved (${directory}): ${String(error?.message ?? error).split('\n')[0]}`);
    }
  };
  // `existsSync` follows a link and reports a dangling one as absent, so the walk would
  // approve the parent and `list` would show nothing. A link is checked itself.
  let current = directory;
  for (;;) {
    let info;
    try {
      info = lstatSync(current);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new TaskProblemError(`the task directory could not be resolved (${directory}): ${String(error?.message ?? error).split('\n')[0]}`);
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
      continue;
    }
    if (info.isSymbolicLink()) check(current);
    break;
  }
  check(nearestExisting(directory));
  if (create) mkdirSync(directory, { recursive: true });
  if (existsSync(directory)) check(directory);
}

function nameExists(file) {
  try {
    lstatSync(file);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw new TaskProblemError(`${file}: could not be read (${String(error?.message ?? error).split('\n')[0]}).`);
  }
}

const recordFile = (directory, slug) => join(directory, `${slug}.json`);

function currentBranch(root) {
  // `--short` is ambiguous: when a tag has the same name, Git 2.56 prints `heads/<name>`.
  const result = capture('git', ['-C', root, 'symbolic-ref', '-q', 'HEAD']);
  const name = result.status === 0 ? result.stdout.trim() : '';
  const prefix = 'refs/heads/';
  return name.startsWith(prefix) ? name.slice(prefix.length) : null;
}

// Every record: { slug, file, record } or { slug, file, problem } for one that cannot be read.
function loadAll(directory) {
  if (!existsSync(directory)) return [];
  const entries = [];
  for (const name of readdirSync(directory).sort()) {
    const match = RECORD_FILE.exec(name);
    if (!match) continue;
    const file = join(directory, name);
    try {
      entries.push({ slug: match[1], file, record: readRecord(file, match[1]) });
    } catch (error) {
      if (!(error instanceof TaskProblemError)) throw error;
      entries.push({ slug: match[1], file, problem: error.message });
    }
  }
  return entries;
}

// The task a command acts on: the slug given, or the one whose branch is the current branch.
function locate(root, directory, slug) {
  if (slug !== undefined) {
    const file = recordFile(directory, slug);
    if (!nameExists(file)) throw new MissingTaskError(`no task record for "${slug}" (looked in ${directory}).`);
    return { slug, file, record: readRecord(file, slug) };
  }
  const branch = currentBranch(root);
  if (branch === null) throw new TaskUsageError('HEAD is detached, so there is no current branch: name the task with --slug.');
  const entries = loadAll(directory);
  const broken = entries.find((entry) => entry.problem);
  if (broken) throw new TaskProblemError(broken.problem);
  const matches = entries.filter((entry) => entry.record.branch === branch);
  if (matches.length === 0) throw new MissingTaskError(`no task record for the branch "${branch}" (name one with --slug; "task list" shows them).`);
  if (matches.length > 1) {
    throw new TaskUsageError(`the branch "${branch}" has more than one task (${matches.map((entry) => entry.slug).join(', ')}): name one with --slug.`);
  }
  return matches[0];
}

// ------------------------------------------------------------------ the subcommands

function applyLevel(record, { level, downgradeFrom: from, justification, signals }, now) {
  const current = record.level.value;
  const lowering = current !== null && RANK[level] < RANK[current];
  if (lowering) {
    if (from !== current) throw new TaskUsageError(`lowering the level from ${current} to ${level} needs --downgrade-from ${current}${from === undefined ? '' : ` (it was given as ${from})`}.`);
    if (justification === undefined) throw new TaskUsageError(`lowering the level from ${current} to ${level} needs --justification "<one line>": the reason, and who decided it.`);
    // from stays the highest level the task was lowered from; the reason and the date are this lowering's
    const highest = record.level.downgrade && RANK[record.level.downgrade.from] > RANK[current] ? record.level.downgrade.from : current;
    record.level.downgrade = { from: highest, justification, at: now };
  } else {
    if (from !== undefined || justification !== undefined) {
      throw new TaskUsageError(`--downgrade-from and --justification are only for lowering the level (it is ${current ?? 'not set'}; ${level} is not lower).`);
    }
    // the trail stays until the level is back to where it was lowered from, or higher
    if (record.level.downgrade && RANK[level] >= RANK[record.level.downgrade.from]) record.level.downgrade = null;
  }
  record.level.value = level;
  if (signals !== undefined) record.level.signals = signals;
}

const SUBCOMMAND_RUNNERS = {
  'set-level': applyLevel,
  'add-approval': (record, args, now) => {
    record.approvals.push({ what: args.what, hash: args.hash, at: now, source: args.source });
  },
  'bump-round': (record, args) => {
    const rounds = record.reviewRounds;
    rounds[args.task] = (Object.hasOwn(rounds, args.task) ? rounds[args.task] : 0) + 1;
  },
  'set-seal': (record, args, now) => {
    record.seal = { head: args.head, tree: args.tree, at: now };
  },
};

// Every input is checked before the first read, so a refusal never depends on what is stored.
function validated(root, raw) {
  const args = { ...raw };
  if (args.slug !== undefined) args.slug = checkSlug(args.slug);
  if (args.branch !== undefined) args.branch = checkBranch(root, args.branch);
  if (args.what !== undefined) {
    if (!APPROVAL_KIND.test(args.what)) throw new TaskUsageError(`--what "${args.what}" is not a name: lower-case letters, digits and dashes (spec, plan, ...).`);
  }
  if (args.hash !== undefined) args.hash = checkHash(args.hash, SHA256, '--hash', 'a sha256: 64 hexadecimal characters');
  if (args.source !== undefined) args.source = checkLine(args.source, '--source');
  if (args.task !== undefined && (!ROUND_ID.test(args.task) || args.task.length > ROUND_ID_MAX)) {
    throw new TaskUsageError(`--task "${args.task}" is not an id: letters, digits, dots, dashes and underscores, starting with a letter or a digit, at most ${ROUND_ID_MAX} characters.`);
  }
  if (args.head !== undefined) args.head = checkHash(args.head, GIT_OBJECT, '--head', 'a full commit SHA: 40 or 64 hexadecimal characters');
  if (args.tree !== undefined) args.tree = checkHash(args.tree, GIT_OBJECT, '--tree', 'a full hash: 40 or 64 hexadecimal characters');
  if (args.level !== undefined) args.level = checkLevel(args.level, '--level');
  if (args.downgradeFrom !== undefined) args.downgradeFrom = checkLevel(args.downgradeFrom, '--downgrade-from');
  if (args.justification !== undefined) args.justification = checkLine(args.justification, '--justification');
  if (args.signals !== undefined) args.signals = checkSignals(args.signals);
  return args;
}

function init(root, directory, args, now) {
  const branch = args.branch ?? currentBranch(root);
  if (branch === null) throw new TaskUsageError('HEAD is detached, so there is no current branch to record: pass --branch.');
  const file = recordFile(directory, args.slug);
  if (nameExists(file)) throw new TaskUsageError(`a task record for "${args.slug}" already exists (${file}); it is never overwritten.`);
  mkdirSync(directory, { recursive: true });
  const record = newRecord(args.slug, branch, now);
  try {
    writeAtomic(file, serialize(record), { exclusive: true });
  } catch (error) {
    if (error instanceof FileExistsError) throw new TaskUsageError(`a task record for "${args.slug}" already exists (${file}); it is never overwritten.`);
    throw error;
  }
  return { slug: args.slug, file, record };
}

function change(root, directory, subcommand, args, now) {
  const found = locate(root, directory, args.slug);
  SUBCOMMAND_RUNNERS[subcommand](found.record, args, now);
  found.record.updatedAt = now;
  writeAtomic(found.file, serialize(found.record));
  return found;
}

// ------------------------------------------------------------------ output

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function formatRecord(record, file, headline) {
  const { level, approvals, reviewRounds, seal } = record;
  const lines = [headline ?? `PelizzAI task: ${record.slug}`, `branch: ${record.branch}`];
  lines.push(`level: ${level.value ?? 'not set'}${level.signals.length ? ` (signals: ${level.signals.join(', ')})` : ''}`);
  if (level.downgrade) lines.push(`lowered from ${level.downgrade.from} on ${level.downgrade.at}: ${level.downgrade.justification}`);
  lines.push(approvals.length ? `approvals: ${approvals.map((approval) => `${approval.what} ${approval.hash.slice(0, 12)}`).join(', ')}` : 'approvals: none');
  const rounds = Object.entries(reviewRounds);
  lines.push(rounds.length ? `review rounds: ${rounds.map(([id, count]) => `${id}=${count}`).join(', ')}` : 'review rounds: none');
  lines.push(seal ? `seal: head ${seal.head.slice(0, 12)}, tree ${seal.tree.slice(0, 12)}, at ${seal.at}` : 'seal: none');
  lines.push(`created: ${record.createdAt}`, `updated: ${record.updatedAt}`, `record: ${file}`);
  return `${lines.join('\n')}\n`;
}

function formatList(entries) {
  const records = entries.filter((entry) => entry.record);
  if (records.length === 0) return 'PelizzAI tasks: no task records\n';
  const lines = [`PelizzAI tasks: ${plural(records.length, 'record')}`];
  for (const { record } of records) lines.push(`  ${record.slug}  ${record.branch}  ${record.level.value ?? '-'}  ${record.updatedAt}`);
  return `${lines.join('\n')}\n`;
}

// ------------------------------------------------------------------ entry

const VERBS = { init: 'created', 'set-level': 'level recorded', 'add-approval': 'approval recorded', 'bump-round': 'review round counted', 'set-seal': 'seal recorded' };

// Returns the exit code.
export function run({ root, json, args = {} }) {
  const subcommand = args.subcommand;
  try {
    if (subcommand === undefined) throw new TaskUsageError(`a subcommand is required (${SUBCOMMAND_NAMES.join(', ')}).`);
    if (!Object.hasOwn(SUBCOMMANDS, subcommand)) throw new TaskUsageError(`unknown subcommand "${subcommand}" (${SUBCOMMAND_NAMES.join(', ')}).`);
    checkOptions(subcommand, args);
    const options = validated(root, args);
    const { common, directory } = tasksDirectory(root);
    guardTasksDirectory(common, directory, { create: subcommand !== 'list' && subcommand !== 'show' });
    const now = new Date().toISOString();

    if (subcommand === 'list') {
      const entries = loadAll(directory);
      const problems = entries.filter((entry) => entry.problem);
      const tasks = entries.filter((entry) => entry.record).map(({ record }) => ({ slug: record.slug, branch: record.branch, level: record.level.value, updatedAt: record.updatedAt }));
      if (json) printJson(problems.length ? { tasks, problems: problems.map((entry) => ({ file: entry.file, error: entry.problem })) } : { tasks });
      else process.stdout.write(formatList(entries));
      for (const entry of problems) console.error(`pelizzai task: ${entry.problem}`);
      return problems.length ? 1 : 0;
    }

    if (subcommand === 'show') {
      let found;
      try {
        found = locate(root, directory, options.slug);
      } catch (error) {
        if (!(error instanceof MissingTaskError)) throw error;
        console.error(`pelizzai task: ${error.message}`);
        return 1;
      }
      if (json) printJson(found.record);
      else process.stdout.write(formatRecord(found.record, found.file));
      return 0;
    }

    let found;
    try {
      found = subcommand === 'init' ? init(root, directory, options, now) : change(root, directory, subcommand, options, now);
    } catch (error) {
      if (error instanceof MissingTaskError) throw new TaskUsageError(error.message);
      throw error;
    }
    if (json) printJson(found.record);
    else process.stdout.write(formatRecord(found.record, found.file, `PelizzAI task: ${found.record.slug} ${VERBS[subcommand]}`));
    return 0;
  } catch (error) {
    if (error instanceof TaskUsageError) {
      console.error(`pelizzai task: ${error.message}`);
      return 2;
    }
    if (error instanceof TaskProblemError) {
      console.error(`pelizzai task: ${error.message}`);
      return 1;
    }
    throw error;
  }
}
