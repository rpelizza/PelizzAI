// `pelizzai risk`: classifies a change as N0, N1 or N2 from what can be seen in it, never from what
// the change means. The rule: any signal -> N2; no signal and a change within the N0 limits -> N0;
// otherwise N1. The script cannot see a declared verification or a trivial rollback, so an N0
// always comes back with those two for the caller to confirm.
//
// Paths are strings: they are matched, never opened, except to read an untracked file (or a manifest
// that has no Git side) through resolveInside, which refuses anything outside the project root.
// A range is passed to Git as one argument of an argument array, never through a shell.
import { closeSync, lstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { capture, printJson, readConfig, resolveInside } from './lib.mjs';
import { globToRegExp, normalizePath } from './glob.mjs';

export const DEFAULT_THRESHOLDS = Object.freeze({ maxFiles: 1, maxLines: 50 });
export const N0_CONFIRMATIONS = Object.freeze(['declared verification', 'trivial rollback']);

// Built-in signals. A keyword fires when a WORD of the path equals it; a path fires when the glob
// matches. `phrases` are pairs of ADJACENT words of one path segment (`SignInForm.tsx`, `log-in`).
// `new-integration` and `greenfield` are detected from manifests and repository state (see below);
// `nontrivial-rollback` has no detector of its own.
export const BUILTIN_SIGNALS = Object.freeze({
  auth: {
    keywords: ['auth', 'authn', 'authentication', 'login', 'logout', 'signin', 'signup', 'session', 'sessions', 'password', 'passwords', 'oauth', 'jwt', 'sso', 'mfa'],
    phrases: [['sign', 'in'], ['sign', 'up'], ['log', 'in'], ['log', 'out']],
    paths: [],
  },
  authz: { keywords: ['authz', 'authorization', 'permission', 'permissions', 'policy', 'policies', 'role', 'roles', 'guard', 'guards', 'acl', 'rbac'], paths: [] },
  money: { keywords: ['payment', 'payments', 'billing', 'invoice', 'invoices', 'checkout', 'refund', 'refunds', 'pricing', 'subscription', 'subscriptions'], paths: [] },
  'personal-data': { keywords: ['pii', 'lgpd', 'gdpr', 'consent', 'cpf', 'ssn'], paths: [] },
  'data-migration': { keywords: ['migration', 'migrations'], paths: ['**/*.sql', '**/schema.prisma'] },
  'public-contract': { keywords: ['openapi', 'swagger'], paths: ['**/*.proto', '**/*.graphql'] },
  concurrency: { keywords: ['queue', 'queues', 'worker', 'workers', 'lock', 'locks', 'mutex', 'scheduler', 'cron'], paths: [] },
  infrastructure: { keywords: ['terraform', 'k8s', 'kubernetes', 'helm'], paths: ['**/Dockerfile*', '**/docker-compose*', '**/*.tf', '.github/workflows/**'] },
  cryptography: { keywords: ['crypto', 'cryptography', 'encryption', 'cipher', 'kms', 'hmac'], paths: [] },
  'new-integration': { keywords: [], paths: [] },
  greenfield: { keywords: [], paths: [] },
  'nontrivial-rollback': { keywords: [], paths: [] },
});

const SIGNAL_ID = /^[a-z][a-z0-9-]*$/;
const KEYWORD = /^[\p{L}\p{N}]+$/u;
const MAX_TEXT_BYTES = 16 * 1024 * 1024; // a manifest larger than this is not read; line counting streams and has no limit
const CHUNK = 100;

// Lockfiles are machine-written and full of package names: their words are not read for keywords
// (`package-lock.json` is not a lock). They still count for size, and the manifest next to them is
// still read for new dependencies.
const LOCKFILE = /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.lock|poetry\.lock|gemfile\.lock|composer\.lock|go\.sum|uv\.lock|flake\.lock)$/i;
const isLockfile = (path) => LOCKFILE.test(path.slice(path.lastIndexOf('/') + 1));

export class RiskUsageError extends Error {}

// ------------------------------------------------------------------ configuration

const isMapping = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function configError(message) {
  return new RiskUsageError(`pelizzai/config.yml: ${message}`);
}

function checkKeys(object, label, allowed) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw configError(`${label}.${key} is not a known key (allowed: ${allowed.join(', ')}).`);
  }
}

function optionalMapping(value, label) {
  if (value === undefined || value === null) return {};
  if (!isMapping(value)) throw configError(`${label} must be a mapping.`);
  return value;
}

function stringList(value, label, check) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw configError(`${label} must be a list.`);
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.trim() === '') throw configError(`${label}[${index}] must be a non-empty string.`);
    return check ? check(item, `${label}[${index}]`) : item;
  });
}

function globEntry(item, label) {
  if (item.includes('\\')) throw configError(`${label} must use / as the separator, not a backslash: ${item}`);
  return item;
}

function nonNegativeInteger(value, label) {
  if (!Number.isInteger(value) || value < 0) throw configError(`${label} must be a whole number, zero or more.`);
  return value;
}

export function loadRiskConfig(root) {
  const read = readConfig(root);
  if (read.present && !read.ok) throw new RiskUsageError(`pelizzai/config.yml is invalid: ${read.error}`);
  const risk = read.present ? read.config.risk : undefined;
  const section = optionalMapping(risk, 'risk');
  checkKeys(section, 'risk', ['n0', 'signals', 'ignore']);

  const n0 = optionalMapping(section.n0, 'risk.n0');
  checkKeys(n0, 'risk.n0', ['maxFiles', 'maxLines']);
  const thresholds = {
    maxFiles: n0.maxFiles === undefined ? DEFAULT_THRESHOLDS.maxFiles : nonNegativeInteger(n0.maxFiles, 'risk.n0.maxFiles'),
    maxLines: n0.maxLines === undefined ? DEFAULT_THRESHOLDS.maxLines : nonNegativeInteger(n0.maxLines, 'risk.n0.maxLines'),
  };

  const signals = new Map();
  for (const [id, raw] of Object.entries(optionalMapping(section.signals, 'risk.signals'))) {
    const label = `risk.signals.${id}`;
    if (!SIGNAL_ID.test(id)) throw configError(`${label}: a signal id is lower-case letters, digits and dashes, starting with a letter.`);
    const definition = optionalMapping(raw, label);
    checkKeys(definition, label, ['keywords', 'paths', 'defaults']);
    if (definition.defaults !== undefined && typeof definition.defaults !== 'boolean') throw configError(`${label}.defaults must be true or false.`);
    signals.set(id, {
      defaults: definition.defaults !== false,
      keywords: stringList(definition.keywords, `${label}.keywords`, (item, where) => {
        if (!KEYWORD.test(item)) throw configError(`${where} must be one word (letters and digits); use paths for anything else: ${item}`);
        if (wordList(item).length !== 1) throw configError(`${where} must be one word, in lower case: ${item} is several words (a camelCase keyword could never match); list each word`);
        return item.toLowerCase();
      }),
      paths: stringList(definition.paths, `${label}.paths`, globEntry),
    });
  }

  const ignore = stringList(section.ignore, 'risk.ignore', globEntry);
  return { thresholds, signals, ignore };
}

// ------------------------------------------------------------------ words of a path

// `auth-service.ts` -> auth, service, ts; `AuthGuard.tsx` -> auth, guard, tsx; `JWTToken` -> jwt,
// token. Any run of characters that are not letters or digits separates, and so does a camelCase
// boundary. Digits stay in their word (`k8s`, `oauth2` are one word each); firesKeywords below is
// what also compares `oauth2` with `oauth`.
function wordList(text) {
  const spaced = text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2');
  return spaced.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Does a word of the path equal a keyword? A word is compared whole first (`k8s` is itself a
// keyword) and then with its trailing digits removed (`oauth2` is `oauth`). A phrase is a pair of
// adjacent words in ONE path segment (`SignInForm.tsx` is sign + in; `sign/in-memory.ts` is not).
export function firesKeywords(path, keywords, phrases = []) {
  for (const segment of path.split('/')) {
    const words = wordList(segment);
    for (const word of words) {
      if (keywords.has(word)) return true;
      const bare = word.replace(/\p{N}+$/u, '');
      if (bare !== '' && bare !== word && keywords.has(bare)) return true;
    }
    for (const [first, second] of phrases) {
      for (let index = 0; index + 1 < words.length; index += 1) {
        if (words[index] === first && words[index + 1] === second) return true;
      }
    }
  }
  return false;
}

// ------------------------------------------------------------------ dependency names per manifest

const normalizeName = (name) => name.toLowerCase().replace(/[._-]+/g, '-');
const REQUIREMENT_NAME = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:$|[[<>=!~;@(\s])/;

// The quoted strings of a TOML line, and what is left of it without strings and comments.
function scanLine(line) {
  const strings = [];
  let rest = '';
  let last = 0;
  const pattern = /"([^"]*)"|'([^']*)'|(#.*)/g;
  for (let match = pattern.exec(line); match !== null; match = pattern.exec(line)) {
    rest += line.slice(last, match.index);
    if (match[3] === undefined) strings.push(match[1] ?? match[2]);
    last = pattern.lastIndex;
  }
  return { strings, rest: rest + line.slice(last) };
}

function packageJsonNames(text) {
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  const names = new Set();
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    if (isMapping(parsed?.[key])) for (const name of Object.keys(parsed[key])) names.add(name);
  }
  return names;
}

function requirementsNames(text) {
  const names = new Set();
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s#.*$/, '').replace(/^\s*#.*$/, '').trim();
    if (line === '' || line.startsWith('-')) continue;
    const match = REQUIREMENT_NAME.exec(line);
    if (match) names.add(normalizeName(match[1]));
  }
  return names;
}

function pyprojectNames(text) {
  const names = new Set();
  let section = '';
  let inArray = false;
  const takeRequirements = (strings) => {
    for (const requirement of strings) {
      const match = REQUIREMENT_NAME.exec(requirement);
      if (match) names.add(normalizeName(match[1]));
    }
  };
  for (const raw of text.split('\n')) {
    const { strings, rest } = scanLine(raw);
    if (inArray) {
      takeRequirements(strings);
      if (rest.includes(']')) inArray = false;
      continue;
    }
    const header = /^\s*\[{1,2}\s*([^\]]+?)\s*\]{1,2}\s*$/.exec(rest);
    if (header) {
      section = header[1];
      continue;
    }
    const pair = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(raw);
    if (!pair) continue;
    const opensArray = rest.slice(rest.indexOf('=') + 1).trim().startsWith('[');
    const dependencySection = /(?:^|\.)(?:[a-z-]*dependencies|dependency-groups)$/.test(section);
    if (opensArray && ((section === 'project' && pair[1] === 'dependencies') || dependencySection)) {
      takeRequirements(strings);
      if (!rest.includes(']')) inArray = true;
    } else if (dependencySection && !opensArray && pair[1] !== 'python') {
      names.add(normalizeName(pair[1]));
    }
  }
  return names;
}

function goModNames(text) {
  const names = new Set();
  for (const line of text.split('\n')) {
    const match = /^\s*(?:require\s+)?(\S+)\s+v\d\S*(.*)$/.exec(line);
    if (!match || match[2].includes('// indirect')) continue;
    if (/^(?:module|go|toolchain|replace|exclude|retract|godebug|tool)$/.test(match[1])) continue;
    names.add(match[1]);
  }
  return names;
}

function cargoNames(text) {
  const names = new Set();
  let section = '';
  for (const raw of text.split('\n')) {
    const { rest } = scanLine(raw);
    const header = /^\s*\[{1,2}\s*([^\]]+?)\s*\]{1,2}\s*$/.exec(rest);
    if (header) {
      section = header[1];
      const table = /(?:^|\.)(?:dev-|build-)?dependencies\.([A-Za-z0-9_-]+)$/.exec(section);
      if (table) names.add(normalizeName(table[1]));
      continue;
    }
    if (!/(?:^|\.)(?:dev-|build-)?dependencies$/.test(section)) continue;
    const key = /^\s*([A-Za-z0-9_-]+)\s*[=.]/.exec(raw);
    if (key) names.add(normalizeName(key[1]));
  }
  return names;
}

function pomNames(text) {
  const names = new Set();
  // A comment is not a dependency, even when it quotes a `<dependency>` block.
  const source = text.replace(/<!--[\s\S]*?-->/g, '');
  for (const block of source.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const group = /<groupId>\s*([^<\s]+)\s*<\/groupId>/.exec(block[1]);
    const artifact = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(block[1]);
    if (artifact) names.add(`${group ? group[1] : ''}:${artifact[1]}`);
  }
  return names;
}

function csprojNames(text) {
  const names = new Set();
  for (const match of text.matchAll(/<PackageReference\b[^>]*?\bInclude\s*=\s*["']([^"']+)["']/gi)) names.add(match[1].toLowerCase());
  return names;
}

const MANIFESTS = [
  [/^package\.json$/i, packageJsonNames],
  [/^requirements.*\.txt$/i, requirementsNames],
  [/^pyproject\.toml$/i, pyprojectNames],
  [/^go\.mod$/i, goModNames],
  [/^cargo\.toml$/i, cargoNames],
  [/^pom\.xml$/i, pomNames],
  [/\.csproj$/i, csprojNames],
];

function manifestExtractor(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return MANIFESTS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

// True when `after` names a dependency that `before` did not. A manifest that no longer parses
// is not assumed harmless; a deleted one adds nothing.
function addsDependency(extract, before, after) {
  if (after.trim() === '') return false;
  const now = extract(after);
  if (now === null) return true;
  const known = extract(before) ?? new Set();
  return [...now].some((name) => !known.has(name));
}

// ------------------------------------------------------------------ the change set

function git(root, args, options = {}) {
  const result = capture('git', ['--literal-pathspecs', '-C', root, ...args], { maxBuffer: 1 << 28, timeout: 60000, ...options });
  if (result.error) throw new RiskUsageError(`git could not run: ${result.error.message}`);
  return result;
}

function gitOrFail(root, args, options) {
  const result = git(root, args, options);
  if (result.status !== 0) {
    const reason = (result.stderr.trim() || result.stdout.trim() || `exit ${result.status}`).split('\n')[0];
    throw new RiskUsageError(`git ${args[0]} failed: ${reason}`);
  }
  return result.stdout;
}

function inspectRepository(root) {
  // One call for both questions: the first line is `true` inside a work tree, the second is the
  // commit HEAD names (or the word HEAD itself while there is no commit, with a failing status).
  const probe = git(root, ['rev-parse', '--is-inside-work-tree', 'HEAD']);
  const [inside = '', head = ''] = probe.stdout.split(/\r?\n/).map((line) => line.trim());
  if (inside !== 'true') return { isRepo: false, hasCommit: false, base: null };
  const hasCommit = probe.status === 0 && /^[0-9a-f]{40,64}$/.test(head);
  if (hasCommit) return { isRepo: true, hasCommit, base: 'HEAD' };
  // No commit yet: what the index holds is compared with the empty tree (whatever the hash format).
  const empty = git(root, ['hash-object', '-t', 'tree', '--stdin'], { input: '' });
  if (empty.status !== 0) throw new RiskUsageError('git could not name the empty tree.');
  return { isRepo: true, hasCommit, base: empty.stdout.trim() };
}

function parseNumstat(output) {
  const changes = [];
  for (const entry of output.split('\0')) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(entry);
    if (!match) continue;
    const binary = match[1] === '-';
    changes.push({ path: match[3], added: binary ? 0 : Number(match[1]), deleted: binary ? 0 : Number(match[2]), origin: 'tracked' });
  }
  return changes;
}

function readSmallFile(root, path) {
  const full = resolveInside(root, path);
  if (full === null) return null;
  try {
    const stat = lstatSync(full);
    if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) return null;
    return readFileSync(full);
  } catch {
    return null;
  }
}

// Lines of a file that is not in Git, counted by streaming (a big file is as countable as a small
// one): the newlines, plus one for a last line without one. A file with a NUL byte near the start
// is binary and has none. A regular file that cannot be read is `unread`, and an unread file can
// never make an N0: the count must not fail open.
function countFileLines(root, path) {
  const full = resolveInside(root, path);
  if (full === null) return { lines: 0, unread: false };
  let descriptor;
  try {
    if (!lstatSync(full).isFile()) return { lines: 0, unread: false };
    descriptor = openSync(full, 'r');
    const chunk = Buffer.allocUnsafe(1 << 16);
    let lines = 0;
    let last = null;
    for (;;) {
      const size = readSync(descriptor, chunk, 0, chunk.length, null);
      if (size === 0) break;
      const data = chunk.subarray(0, size);
      if (last === null && data.subarray(0, 8000).includes(0)) return { lines: 0, unread: false };
      for (let at = data.indexOf(10); at !== -1; at = data.indexOf(10, at + 1)) lines += 1;
      last = data[size - 1];
    }
    if (last !== null && last !== 10) lines += 1;
    return { lines, unread: false };
  } catch (error) {
    // A path that does not exist (yet) is a file with no lines; any other failure is unread.
    return { lines: 0, unread: error?.code !== 'ENOENT' };
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function untrackedChange(root, path) {
  const { lines, unread } = countFileLines(root, path);
  return { path, added: lines, deleted: 0, origin: 'untracked', unread };
}

const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, index) => list.slice(index * CHUNK, (index + 1) * CHUNK));

function diffArgs(base, extra = []) {
  return ['diff', '--no-ext-diff', '--no-color', '--no-renames', '--relative', ...extra, base, '--'];
}

// An input path of `--files`: relative to the project root, never leaving it.
function filePath(root, raw) {
  let path = raw;
  if (isAbsolute(raw)) {
    path = relative(resolve(root), raw);
    if (isAbsolute(path)) throw new RiskUsageError(`--files: ${raw} is outside the project root.`);
  }
  path = posix.normalize(normalizePath(path));
  if (path === '.' || path === '' || path === '..' || path.startsWith('../')) {
    throw new RiskUsageError(`--files: ${raw} is outside the project root or is not a file.`);
  }
  const full = resolveInside(root, path);
  if (full === null) throw new RiskUsageError(`--files: ${raw} is outside the project root.`);
  try {
    if (statSync(full).isDirectory()) throw new RiskUsageError(`--files: ${raw} is a directory; name the files.`);
  } catch (error) {
    if (error instanceof RiskUsageError) throw error;
  }
  // On a case-insensitive filesystem a mis-cased name is the same file: take the name on disk, so
  // that it is matched with what Git tracks. Only a difference of case is adopted (never a link's target).
  try {
    const onDisk = normalizePath(relative(realpathSync.native(resolve(root)), realpathSync.native(full)));
    if (onDisk !== path && onDisk.toLowerCase() === path.toLowerCase()) path = onDisk;
  } catch {
    // the file does not exist: the name stays as given
  }
  return path;
}

function collectChanges(root, repository, { files, diff }) {
  if (diff !== null) {
    if (!repository.isRepo) throw new RiskUsageError('--diff needs a Git repository; this directory is not inside one.');
    // `..` inside one revision (`HEAD^{/release..notes}`) is still one revision. Git would then
    // compare it with the working tree, which is what a single revision must not do.
    const single = git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', diff]);
    if (single.status === 0) {
      throw new RiskUsageError(`--diff needs a range with .. or ... (for example main..HEAD): "${diff}" is a single revision, and Git would compare it with the working tree.`);
    }
    return { changes: parseNumstat(gitOrFail(root, ['diff', '--numstat', '-z', '--no-ext-diff', '--no-color', '--no-renames', '--relative', diff, '--'])), revision: diff };
  }
  if (files !== null) {
    const given = [...new Set(files.map((raw) => filePath(root, raw)))];
    const stats = new Map();
    const tracked = new Set();
    if (repository.isRepo) {
      for (const part of chunks(given)) {
        for (const path of gitOrFail(root, ['ls-files', '-z', '--', ...part]).split('\0')) if (path) tracked.add(path);
        for (const change of parseNumstat(gitOrFail(root, [...diffArgs(repository.base, ['--numstat', '-z']), ...part]))) stats.set(change.path, change);
      }
    }
    const changes = given.map((path) => {
      if (stats.has(path)) return stats.get(path);
      if (tracked.has(path)) return { path, added: 0, deleted: 0, origin: 'tracked' };
      return untrackedChange(root, path);
    });
    return { changes, revision: repository.base };
  }
  if (!repository.isRepo) throw new RiskUsageError('Without --files this needs a Git repository; this directory is not inside one.');
  const changes = parseNumstat(gitOrFail(root, diffArgs(repository.base, ['--numstat', '-z'])));
  for (const path of gitOrFail(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0')) {
    if (path && !path.endsWith('/')) changes.push(untrackedChange(root, path));
  }
  return { changes, revision: repository.base };
}

// The two sides of a tracked file, rebuilt from a diff with the whole file as context.
function sidesOf(root, revision, path) {
  const patch = gitOrFail(root, [...diffArgs(revision, ['-U1000000', '--no-textconv']), path]);
  const before = [];
  const after = [];
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    const text = line.replace(/\r$/, '').slice(1);
    if (line.startsWith('+')) after.push(text);
    else if (line.startsWith('-')) before.push(text);
    else if (line.startsWith(' ')) {
      before.push(text);
      after.push(text);
    }
  }
  return { before: before.join('\n').replace(/^\uFEFF/, ''), after: after.join('\n').replace(/^\uFEFF/, '') };
}

function manifestAddsDependency(root, revision, change) {
  const extract = manifestExtractor(change.path);
  if (extract === null) return false;
  if (change.origin === 'untracked') {
    const buffer = readSmallFile(root, change.path);
    if (buffer === null) {
      // Missing is nothing. A manifest that exists but was not read (too large, unreadable) is not
      // assumed harmless: the same rule as a manifest that no longer parses.
      const full = resolveInside(root, change.path);
      if (full === null) return false;
      try {
        return statSync(full).isFile();
      } catch (error) {
        return error?.code !== 'ENOENT';
      }
    }
    return addsDependency(extract, '', buffer.toString('utf8').replace(/^\uFEFF/, ''));
  }
  if (change.origin !== 'tracked' || revision === null) return false;
  const { before, after } = sidesOf(root, revision, change.path);
  return addsDependency(extract, before, after);
}

// ------------------------------------------------------------------ classification

export function classify({ root, files = null, diff = null, declared = [] }) {
  if (files !== null && diff !== null) throw new RiskUsageError('--files and --diff cannot be used together.');
  if (files !== null && files.length === 0) throw new RiskUsageError('--files needs at least one path.');
  if (diff !== null && (typeof diff !== 'string' || diff === '' || diff.startsWith('-') || diff.includes('\0'))) {
    throw new RiskUsageError(`--diff needs a Git range such as main..HEAD, not "${diff}".`);
  }
  if (diff !== null && !diff.includes('..')) {
    throw new RiskUsageError(`--diff needs a range with .. or ... (for example main..HEAD): "${diff}" is a single revision, and Git would compare it with the working tree.`);
  }
  const declaredIds = [...new Set(declared)];
  for (const id of declaredIds) {
    if (!SIGNAL_ID.test(id)) throw new RiskUsageError(`--signal: "${id}" is not a signal id (lower-case letters, digits and dashes).`);
  }

  const config = loadRiskConfig(root);
  const repository = inspectRepository(root);
  const collected = collectChanges(root, repository, { files, diff });
  // A bare folder name (`docs`, `docs/`) is the path itself and everything below it.
  const ignored = config.ignore.flatMap((pattern) => [globToRegExp(pattern), globToRegExp(`${pattern.replace(/\/+$/, '')}/**`)]);
  const changes = collected.changes.filter((change) => !ignored.some((pattern) => pattern.test(change.path)));

  // One entry per signal id; `found` keeps who saw it, so the source can be named at the end.
  const found = new Map();
  const note = (id, origin, path) => {
    if (!found.has(id)) found.set(id, { origins: new Set(), evidence: new Set() });
    found.get(id).origins.add(origin);
    if (path !== undefined) found.get(id).evidence.add(path);
  };
  const enabled = (id) => config.signals.get(id)?.defaults !== false;

  const rules = [];
  for (const id of new Set([...Object.keys(BUILTIN_SIGNALS), ...config.signals.keys()])) {
    const custom = config.signals.get(id);
    if (Object.hasOwn(BUILTIN_SIGNALS, id) && enabled(id)) rules.push({ id, origin: 'path', ...BUILTIN_SIGNALS[id] });
    if (custom) rules.push({ id, origin: 'config', keywords: custom.keywords, paths: custom.paths });
  }
  for (const rule of rules) {
    rule.keywordSet = new Set(rule.keywords);
    rule.phrases = rule.phrases ?? [];
    rule.patterns = rule.paths.map(globToRegExp);
  }
  for (const change of changes) {
    const lockfile = isLockfile(change.path);
    for (const rule of rules) {
      if ((!lockfile && firesKeywords(change.path, rule.keywordSet, rule.phrases)) || rule.patterns.some((pattern) => pattern.test(change.path))) {
        note(rule.id, rule.origin, change.path);
      }
    }
  }
  if (enabled('new-integration')) {
    for (const change of changes) {
      if (manifestAddsDependency(root, collected.revision, change)) note('new-integration', 'manifest', change.path);
    }
  }
  if (enabled('greenfield') && repository.isRepo && !repository.hasCommit) note('greenfield', 'manifest', '(no commit)');

  const order = [...Object.keys(BUILTIN_SIGNALS), ...[...new Set([...found.keys(), ...declaredIds])].filter((id) => !Object.hasOwn(BUILTIN_SIGNALS, id)).sort()];
  const signals = [];
  for (const id of order) {
    const seen = found.get(id);
    const isDeclared = declaredIds.includes(id);
    if (!seen && !isDeclared) continue;
    const source = isDeclared ? 'declared' : seen.origins.has('path') ? 'path' : seen.origins.has('manifest') ? 'manifest' : 'config';
    signals.push({ id, source, evidence: [...(seen?.evidence ?? [])].sort() });
  }

  const counts = { files: changes.length, lines: changes.reduce((sum, change) => sum + change.added + change.deleted, 0) };
  const thresholds = config.thresholds;
  const small = !changes.some((change) => change.unread) && counts.files <= thresholds.maxFiles && counts.lines <= thresholds.maxLines;
  const level = signals.length > 0 ? 'N2' : small ? 'N0' : 'N1';
  return { level, signals, counts, thresholds: { ...thresholds }, callerMustConfirm: level === 'N0' ? [...N0_CONFIRMATIONS] : [] };
}

// ------------------------------------------------------------------ output

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function formatText(result) {
  const { counts, thresholds } = result;
  const lines = [
    `PelizzAI risk: ${result.level}`,
    `changed: ${plural(counts.files, 'file')}, ${plural(counts.lines, 'line')} (N0 allows up to ${plural(thresholds.maxFiles, 'file')} and ${plural(thresholds.maxLines, 'line')})`,
  ];
  if (counts.files === 0) lines.push('no changed file was found');
  if (result.signals.length) {
    lines.push('signals:');
    for (const signal of result.signals) {
      const shown = signal.evidence.slice(0, 5).join(', ');
      const more = signal.evidence.length > 5 ? ` (+${signal.evidence.length - 5} more)` : '';
      lines.push(`  - ${signal.id} [${signal.source}]${shown ? `: ${shown}${more}` : ''}`);
    }
  }
  if (result.callerMustConfirm.length) lines.push(`N0 holds only if you confirm: ${result.callerMustConfirm.join('; ')} (the script cannot see them)`);
  return `${lines.join('\n')}\n`;
}

// Returns the exit code: 0 whenever it could classify, 2 for wrong usage or a bad config.yml.
export function run({ root, json, args = {} }) {
  let result;
  try {
    result = classify({ root, files: args.files ?? null, diff: args.diff ?? null, declared: args.signals ?? [] });
  } catch (error) {
    if (!(error instanceof RiskUsageError)) throw error;
    console.error(`pelizzai risk: ${error.message}`);
    return 2;
  }
  if (json) printJson(result);
  else process.stdout.write(formatText(result));
  return 0;
}
