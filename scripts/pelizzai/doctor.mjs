// `pelizzai doctor`: reports whether this checkout's harness files and hook registration are sound.
// Read-only. It reads the hook files and the installation receipt itself, because the installer's
// `--check` looks only at the settings: it never sees a hook file that is missing or altered.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileHash, printJson, readConfig, resolveInside, runNode } from './lib.mjs';

export const HOOK_IDS = ['guardrails', 'writegate', 'cadence', 'session-start'];
const SENTINEL = 'scripts/pelizzai-source-repo.txt';
const RECEIPT = 'scripts/pelizzai-installation.json';
const scriptsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function hookPath(id, extension) {
  return `.claude/hooks/pelizzai-${id}.${extension}`;
}

// The receipt: who wrote the hashes the files are compared with. In a consumer it sits next to
// the files; in the source repo the only receipt is the one the sync writes into dist/.
function loadReceipt(root, mode) {
  const relativePath = mode === 'source' ? `dist/${RECEIPT}` : RECEIPT;
  const path = resolveInside(root, relativePath);
  if (path === null) return { relativePath, state: 'outside' };
  if (!existsSync(path)) return { relativePath, state: 'missing' };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    if (parsed?.schema !== 1 || !parsed.files || typeof parsed.files !== 'object') return { relativePath, state: 'invalid' };
    return { relativePath, state: 'ok', files: parsed.files };
  } catch {
    return { relativePath, state: 'invalid' };
  }
}

// Which hooks `.claude/settings.json` registers, and through which file (.mjs is what the
// installer writes; a hand-written .ps1 registration is recognized too). Read here, rather than
// scraped from the installer's message, with the installer's rule: the hook's file name.
// A settings path that leaves the project root through a link is never read.
function registeredHooks(root) {
  const found = new Map();
  const path = resolveInside(root, '.claude', 'settings.json');
  if (path === null) return { outside: true, found };
  if (!existsSync(path)) return { outside: false, found };
  let settings;
  try {
    settings = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { outside: false, found };
  }
  for (const groups of Object.values(settings?.hooks ?? {})) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const handler of Array.isArray(group?.hooks) ? group.hooks : []) {
        if (handler?.type !== 'command') continue;
        const match = /pelizzai-(guardrails|writegate|cadence|session-start)\.(mjs|ps1)/.exec(String(handler.command ?? ''));
        if (match) found.set(match[1], new Set([...(found.get(match[1]) ?? []), match[2]]));
      }
    }
  }
  return { outside: false, found };
}

function inspectFile(root, receipt, relativePath) {
  const path = resolveInside(root, relativePath);
  if (path === null) return { present: true, match: false, outside: true };
  if (!existsSync(path)) return { present: false, match: null };
  if (receipt.state !== 'ok') return { present: true, match: null };
  const expected = receipt.files[relativePath];
  try {
    return { present: true, match: typeof expected === 'string' && fileHash(path) === expected, listed: expected !== undefined };
  } catch {
    return { present: true, match: false, unreadable: true }; // a directory, or a file nobody may read
  }
}

export function diagnose({ root, versions }) {
  const base = resolve(root);
  const mode = existsSync(join(base, SENTINEL)) ? 'source' : 'consumer';
  const problems = [];
  const receipt = loadReceipt(base, mode);
  const settings = registeredHooks(base);
  const registered = settings.found;

  if (receipt.state !== 'ok') {
    const code = receipt.state === 'missing' ? 'receipt-missing' : 'receipt-invalid';
    const what = receipt.state === 'missing' ? 'is missing' : receipt.state === 'outside' ? 'resolves outside the project root' : 'is not a valid receipt';
    problems.push({
      code,
      message: `The installation receipt ${receipt.relativePath} ${what}, so the hook files cannot be verified.`,
      fix: mode === 'source'
        ? 'Rebuild it with: node scripts/sync-harness.mjs'
        : 'Reinstall from the PelizzAI source repo: node scripts/sync-harness.mjs --export-consumer <this project>',
    });
  }

  const hooks = HOOK_IDS.map((id) => {
    const files = {};
    for (const extension of ['mjs', 'ps1']) {
      const relativePath = hookPath(id, extension);
      const state = inspectFile(base, receipt, relativePath);
      files[extension] = { present: state.present, match: state.match };
      if (state.unreadable) {
        problems.push({
          code: 'hook-unreadable',
          message: `Hook ${id}: ${relativePath} could not be read (a directory, or no permission); it was not verified.`,
          fix: `Replace it with the real file: git checkout -- ${relativePath}`,
        });
      } else if (state.outside) {
        problems.push({
          code: 'hook-path-outside-root',
          message: `Hook ${id}: ${relativePath} leaves the project root through a link; it was not read.`,
          fix: `Replace the link with the real file: git checkout -- ${relativePath}`,
        });
      } else if (state.present && state.match === false) {
        problems.push(mode === 'source'
          ? {
            code: 'hook-modified',
            message: `Hook ${id}: ${relativePath} differs from the receipt in dist/ — dist/ is stale.`,
            fix: 'Rebuild dist/ with: node scripts/sync-harness.mjs',
          }
          : {
            code: 'hook-modified',
            message: `Hook ${id}: ${relativePath} ${state.listed ? 'differs from the installation receipt' : 'is not in the installation receipt'}.`,
            fix: `Restore it with git checkout -- ${relativePath}, or reconcile the local change and export again: node scripts/sync-harness.mjs --export-consumer <this project>`,
          });
      }
    }
    for (const extension of registered.get(id) ?? []) {
      if (files[extension].present) continue;
      const relativePath = hookPath(id, extension);
      const reexport = mode === 'source' ? '' : ', or export again from the PelizzAI source repo (node scripts/sync-harness.mjs --export-consumer <this project>)';
      problems.push({
        code: 'hook-file-missing',
        message: `Hook ${id} is registered, but ${relativePath} is missing.`,
        fix: `Restore it with git checkout -- ${relativePath}${reexport}; or unregister it: node scripts/install-hooks.mjs --remove --only ${id}`,
      });
    }
    return { id, files, registered: registered.has(id) };
  });

  // The installer is the authority on whether the registration itself is well formed. It reads the
  // settings file itself, so it is not run when that file is not ours to read.
  let registration;
  if (settings.outside) {
    registration = { ok: false, detail: '.claude/settings.json resolves outside the project root; it was not read and the installer check was not run.' };
    problems.push({
      code: 'settings-outside-root',
      message: 'The hook settings .claude/settings.json leave the project root through a link; they were not read.',
      fix: 'Replace the link with a real .claude/settings.json inside the project, then run: node scripts/install-hooks.mjs --check',
    });
  } else {
    const check = runNode(join(scriptsDir, 'install-hooks.mjs'), ['--check', '--project', base]);
    const detail = (check.stdout.trim() || check.stderr.trim() || (check.error ? String(check.error.message) : '')).replace(/\s+/g, ' ');
    registration = { ok: check.status === 0 && !check.error, detail };
    if (!registration.ok) {
      problems.push({
        code: 'registration-check-failed',
        message: `The installer check failed: ${detail || 'no output'}`,
        fix: `Run node scripts/install-hooks.mjs --check --project "${base}" and follow what it reports.`,
      });
    }
  }

  const config = readConfig(base);
  if (config.present && !config.ok) {
    problems.push({
      code: 'config-invalid',
      message: `pelizzai/config.yml is invalid: ${config.error}`,
      fix: 'Correct pelizzai/config.yml (a YAML mapping, no duplicate keys) or remove it.',
    });
  }

  return {
    ok: problems.length === 0,
    mode,
    root: base,
    versions,
    hooks,
    registration,
    problems,
  };
}

export function formatText(report) {
  const lines = [`PelizzAI doctor: ${report.ok ? 'OK' : 'PROBLEMS FOUND'} (${report.mode}) ${report.root}`];
  lines.push(`versions: node ${report.versions.node}, git ${report.versions.git}, claude ${report.versions.claude ?? 'not on the PATH (optional)'}`);
  lines.push('hooks:');
  for (const hook of report.hooks) {
    const state = (file) => (!file.present ? 'absent' : file.match === true ? 'ok' : file.match === false ? 'DIFFERS' : 'unverified');
    const registration = hook.registered ? 'registered' : 'not registered (optional)';
    lines.push(`  ${hook.id}: ${registration}; mjs ${state(hook.files.mjs)}, ps1 ${state(hook.files.ps1)}`);
  }
  lines.push(`registration: ${report.registration.ok ? 'OK' : 'FAILED'}${report.registration.detail ? ` - ${report.registration.detail}` : ''}`);
  if (report.problems.length) {
    lines.push('problems:');
    for (const problem of report.problems) lines.push(`  - [${problem.code}] ${problem.message}`, `    fix: ${problem.fix}`);
  }
  return `${lines.join('\n')}\n`;
}

// Returns the exit code: 0 no problem, 1 problem found.
export function run({ root, json, versions }) {
  const report = diagnose({ root, versions });
  if (json) printJson(report);
  else process.stdout.write(formatText(report));
  return report.ok ? 0 : 1;
}
