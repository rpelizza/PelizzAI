// Shared helpers of the `pelizzai` command line. Pure and importable: nothing runs on import.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load, CORE_SCHEMA } from '../vendor/js-yaml-4.1.1.mjs';

export const MIN_NODE_MAJOR = 18;
// `git rev-parse --path-format` (the absolute Git directory) arrived in Git 2.31; an older Git echoes
// the option and prints a relative path, which would put a record under the current directory.
export const MIN_GIT = Object.freeze({ major: 2, minor: 31 });

// The two functions below are the ones in sync-harness.mjs (readText, fileHash), byte for byte:
// a receipt written by the sync must verify here, so the algorithm cannot drift.
export function readText(path) {
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

export function fileHash(path) {
  return createHash('sha256').update(readText(path)).digest('hex');
}

export function capture(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 20000, ...options });
  return {
    status: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
    error: result.error ?? null,
  };
}

function gitOutput(cwd, args) {
  const result = capture('git', ['-C', cwd, ...args]);
  const text = result.stdout.replace(/\r?\n$/, '');
  return result.status === 0 && text ? text : null;
}

export function gitRoot(cwd = process.cwd()) {
  const top = gitOutput(cwd, ['rev-parse', '--show-toplevel']);
  return top ? resolve(top) : null;
}

// A path Git printed, believed only when it is exactly one absolute line.
export function absoluteGitPath(output) {
  if (typeof output !== 'string') return null;
  const line = output.replace(/\r?\n$/, '');
  if (line === '' || /[\r\n]/.test(line) || !isAbsolute(line)) return null;
  return resolve(line);
}

// Shared by every worktree of the repository; the per-worktree git dir is not.
export function gitCommonDir(cwd = process.cwd()) {
  const result = capture('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
  return result.status === 0 ? absoluteGitPath(result.stdout) : null;
}

export function toolVersions() {
  const first = (result, pattern) => (result.status === 0 ? pattern.exec(result.stdout)?.[0] ?? null : null);
  return {
    node: process.versions.node,
    git: first(capture('git', ['--version']), /\d+\.\d+(?:\.\d+)?/),
    claude: first(capture('claude', ['--version'], { timeout: 8000 }), /\d+\.\d+\.\d+/),
  };
}

// An unusable environment: each message names what is wrong. Empty list means usable.
export function environmentProblems(versions) {
  const problems = [];
  const major = Number.parseInt(String(versions.node ?? '').split('.')[0], 10);
  if (!(major >= MIN_NODE_MAJOR)) problems.push(`Node ${versions.node || 'unknown'} is below the required ${MIN_NODE_MAJOR}.`);
  if (!versions.git) problems.push('Git is not installed or is not on the PATH.');
  else {
    const [major, minor = 0] = String(versions.git).split('.').map((part) => Number.parseInt(part, 10));
    if (!(major > MIN_GIT.major || (major === MIN_GIT.major && minor >= MIN_GIT.minor))) {
      problems.push(`Git ${versions.git} is below the required ${MIN_GIT.major}.${MIN_GIT.minor}.`);
    }
  }
  return problems;
}

function isInside(base, target) {
  const path = relative(base, target);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

function nearestExisting(path) {
  let current = path;
  for (;;) {
    try {
      lstatSync(current);
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

// Joins `parts` under `root` and returns the path, or null when it would leave the root, either by
// spelling (`..`, an absolute part) or through a link whose target is outside. Nothing outside the
// project root is ever read on the strength of a path that came from the project.
export function resolveInside(root, ...parts) {
  const base = resolve(root);
  const target = resolve(base, ...parts);
  if (!isInside(base, target)) return null;
  try {
    const physicalBase = realpathSync.native(base);
    const anchor = nearestExisting(target);
    if (!isInside(physicalBase, realpathSync.native(anchor))) return null;
  } catch {
    return null; // a dangling or unreadable link is not something to follow
  }
  return target;
}

// js-yaml uses null both for an explicit `null`/`~` and for a document with no value (only
// comments, or a bare `---`). The text is what separates them.
function blankYaml(text) {
  return text
    .replace(/(^|\n)[ \t]*#[^\n]*/g, '$1')
    .replace(/(^|\n)[ \t]*---[ \t]*(?:#[^\n]*)?(?=\n|$)/g, '$1')
    .trim() === '';
}

// `pelizzai/config.yml`: absent, valid ({ok:true, config}) or invalid ({ok:false, error}).
// CORE_SCHEMA only: no implicit dates, binary or merge tags, and duplicate keys are an error.
export function readConfig(root) {
  const path = resolveInside(root, 'pelizzai', 'config.yml');
  if (path === null) return { present: true, ok: false, error: 'pelizzai/config.yml resolves outside the project root.' };
  if (!existsSync(path)) return { present: false };
  try {
    const text = readText(path);
    const parsed = load(text, { schema: CORE_SCHEMA });
    if (parsed === undefined || (parsed === null && blankYaml(text))) return { present: true, ok: true, config: {} };
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('the root must be a mapping');
    return { present: true, ok: true, config: parsed };
  } catch (error) {
    return { present: true, ok: false, error: String(error?.message ?? error).split('\n')[0] };
  }
}

export function printJson(value, stream = process.stdout) {
  stream.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function runNode(script, args, options = {}) {
  return capture(process.execPath, [script, ...args], options);
}
