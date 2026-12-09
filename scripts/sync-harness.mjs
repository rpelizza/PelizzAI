#!/usr/bin/env node

import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  lstatSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');
const srcSkills = join(root, '.claude', 'skills');
const dstSkills = join(root, '.agents', 'skills');
const claudeMd = join(root, 'CLAUDE.md');
const agentsMd = join(root, 'AGENTS.md');
const geminiMd = join(root, 'GEMINI.md');
const coreManifest = join(root, 'scripts', 'pelizzai-core-skills.txt');
const sourceSentinel = join(root, 'scripts', 'pelizzai-source-repo.txt');
const distDir = join(root, 'dist');
const CONSUMER_SCRIPTS = ['pelizzai-core-skills.txt', 'sync-harness.mjs', 'sync-harness.ps1',
  'sync-harness.sh', 'install-hooks.mjs', 'project-memory.mjs', 'validate-skills.mjs',
  'harness-budget.json', 'vendor/js-yaml-4.1.1.mjs', 'vendor/js-yaml.LICENSE', 'vendor/js-yaml.json',
  'task-brief.ps1', 'task-brief.sh', 'review-package.ps1', 'review-package.sh', 'pelizzai.mjs', 'pelizzai/'];
const RECEIPT = 'scripts/pelizzai-installation.json';
const fileHash = path => createHash('sha256').update(readText(path)).digest('hex');

// A trailing slash names a folder of scripts: it is expanded to its files, in sorted order, so the
// payload and the receipt list file by file and the same sources always produce the same bytes.
function consumerScriptFiles() {
  const names = [];
  for (const entry of CONSUMER_SCRIPTS) {
    if (!entry.endsWith('/')) { names.push(entry); continue; }
    const folder = join(root, 'scripts', entry);
    names.push(...walkFiles(folder).map(file => `${entry}${relative(folder, file).replace(/\\/g, '/')}`).sort());
  }
  return names;
}

function deliveryFiles(core) {
  const files = new Map();
  for (const name of core) for (const source of walkFiles(join(srcSkills, name))) {
    const tail = relative(srcSkills, source).replace(/\\/g, '/');
    files.set(`.claude/skills/${tail}`, source);
    files.set(`.agents/skills/${tail}`, source);
  }
  for (const source of walkFiles(join(root, '.claude/hooks'))) {
    if (basename(source).startsWith('pelizzai-')) files.set(`.claude/hooks/${basename(source)}`, source);
  }
  for (const name of consumerScriptFiles()) files.set(`scripts/${name}`, join(root,'scripts',name));
  files.set('.cursor/rules/pelizzai.mdc',join(root,'.cursor/rules/pelizzai.mdc'));
  return files;
}

function assertOwnedDestination(target, files) {
  if (lstatSync(target).isSymbolicLink()) throw new Error('Export target must not be a link.');
  const receiptPath = join(target, RECEIPT);
  for (const path of [join(target,'scripts'),receiptPath]) {
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('Installation receipt must not cross a link.');
  }
  let previous = null;
  if (existsSync(receiptPath)) {
    try { previous = JSON.parse(readText(receiptPath)); }
    catch { throw new Error(`Invalid installation receipt at ${receiptPath}; reconcile it before exporting.`); }
  }
  if (previous && (previous.schema !== 1 || !previous.files || typeof previous.files !== 'object')) throw new Error('Invalid installation receipt; reconcile it before exporting.');
  const conflicts = [];
  for (const [path, source] of files) {
    const destination = join(target,path);
    for (let current=destination; current!==target && current!==dirname(current); current=dirname(current)) {
      if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error(`Export path crosses a link: ${path}`);
    }
    if (!existsSync(destination)) continue;
    const current = fileHash(destination);
    if (current !== fileHash(source) && previous?.files[path] !== current) conflicts.push(path);
  }
  // copyExact replaces entire owned skill directories, including retired skills. Prove
  // ownership of extra files too, or a user's local reference would disappear in an update.
  for (const skillRoot of [join(target,'.claude/skills'),join(target,'.agents/skills')]) {
    if (!existsSync(skillRoot)) continue;
    for (const name of listSkillNames(skillRoot).filter(name=>name.startsWith('pelizzai-'))) {
      const directory=join(skillRoot,name);
      if (lstatSync(directory).isSymbolicLink()) throw new Error(`Export skill is a link: ${name}`);
      for (const file of walkFiles(directory)) {
        const path=relative(target,file).replace(/\\/g,'/');
        if (!files.has(path) && previous?.files[path] !== fileHash(file)) conflicts.push(path);
      }
    }
  }
  const mirror=join(target,'.agents/skills'), canonical=join(target,'.claude/skills');
  // The generated mirror is replaced as a whole. Include loose files and reject
  // links anywhere in either tree, not just directories with a SKILL.md entry.
  for (const tree of [mirror,canonical]) if (existsSync(tree)) assertNoLinks(tree);
  if (existsSync(mirror)) for (const file of walkFiles(mirror)) {
    const tail=relative(mirror,file);
    const first=tail.split(sep)[0];
    const checkedCoreDirectory=first.startsWith('pelizzai-') && tail.includes(sep) && listSkillNames(mirror).includes(first);
    if (!checkedCoreDirectory) {
      const peer=join(canonical,relative(mirror,file));
      if (!existsSync(peer) || fileHash(peer)!==fileHash(file)) conflicts.push(relative(target,file).replace(/\\/g,'/'));
    }
  }
  if (conflicts.length) throw new Error(`Export refused before writing: locally changed or unowned files:\n${conflicts.join('\n')}\nCompare and reconcile these files first; no force-overwrite is performed.`);
}

function assertNoLinks(path) {
  const info=lstatSync(path);
  if (info.isSymbolicLink()) throw new Error(`Export skill tree crosses a link: ${path}`);
  if (info.isDirectory()) for (const name of readdirSync(path)) assertNoLinks(join(path,name));
}

const REF_IGNORE = new Set([
  'pelizzai-cadence',
  'pelizzai-core-skills',
  'pelizzai-guardrails',
  'pelizzai-session-start',
  'pelizzai-writegate',
  'pelizzai-source-repo',
]);

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
}

function parseArgs(argv) {
  const options = {
    check: false,
    updateManifest: false,
    sourceMode: false,
    exportConsumer: null,
    preflight: false,
    installHooks: false,
    buildDist: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg.toLowerCase()) {
      case '--check':
      case '-check':
        options.check = true;
        break;
      case '--update-manifest':
      case '-updatemanifest':
        options.updateManifest = true;
        break;
      case '--source-mode':
      case '-sourcemode':
        options.sourceMode = true;
        break;
      case '--export-consumer':
      case '-exportconsumer':
        index += 1;
        if (!argv[index]) throw new Error(`${arg} requires a path.`);
        options.exportConsumer = argv[index];
        break;
      case '--install-hooks':
      case '-installhooks':
        options.installHooks = true;
        break;
      case '--preflight':
      case '-preflight':
        options.preflight = true;
        break;
      case '--build-dist':
      case '-builddist':
        options.buildDist = true;
        break;
      case '--help':
      case '-h':
      case '-help':
        console.log(`Usage:
  node scripts/sync-harness.mjs [--check] [--source-mode]
  node scripts/sync-harness.mjs --update-manifest
  node scripts/sync-harness.mjs --export-consumer <target> [--install-hooks]
  node scripts/sync-harness.mjs --export-consumer <target> --preflight
  node scripts/sync-harness.mjs --build-dist

Equivalent wrappers: scripts/sync-harness.ps1 and scripts/sync-harness.sh.`);
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (options.sourceMode && !options.check) {
    throw new Error('--source-mode is only valid with --check.');
  }
  if (options.exportConsumer && (options.check || options.updateManifest || options.sourceMode)) {
    throw new Error('--export-consumer cannot be combined with --check/--update-manifest/--source-mode.');
  }
  if (options.installHooks && !options.exportConsumer) {
    throw new Error('--install-hooks is only valid with --export-consumer.');
  }
  if (options.preflight && (!options.exportConsumer || options.installHooks)) {
    throw new Error('--preflight requires --export-consumer and cannot install hooks. It never writes files.');
  }
  if (
    options.buildDist &&
    (options.check || options.updateManifest || options.sourceMode || options.exportConsumer)
  ) {
    throw new Error('--build-dist cannot be combined with other flags.');
  }
  return options;
}

function readText(path) {
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

function writeTextAtomic(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.pelizzai-tmp-${process.pid}`;
  writeFileSync(temporary, content, 'utf8');
  renameSync(temporary, path);
}

/**
 * The harness owns a BLOCK inside CLAUDE.md/AGENTS.md/GEMINI.md, never the whole file.
 *
 * Before this, the export wrote these files wholesale into the consumer, so a project with its
 * own instructions in any of them lost them on install — silent data loss on the documented
 * install path. The content itself has to stay (Codex and Gemini do not read `.claude/skills`,
 * so these files ARE the doctrine on those platforms); what changes is that it lives between
 * markers and everything outside them survives untouched.
 */
const MANAGED_BEGIN = '<!-- pelizzai:begin — generated by scripts/sync-harness.mjs. Edit CLAUDE.md, not this block. -->';
const MANAGED_END = '<!-- pelizzai:end -->';

/** The managed block's payload, or '' when the file has none. */
function readManaged(path) {
  if (!existsSync(path)) return '';
  const text = readText(path);
  const start = text.indexOf(MANAGED_BEGIN);
  const end = text.indexOf(MANAGED_END);
  if (start < 0 || end < 0 || end < start) return '';
  return text.slice(start + MANAGED_BEGIN.length, end).replace(/^\n+|\n+$/g, '');
}

/**
 * Write `content` into the managed block, preserving whatever the project wrote around it. A file
 * with no block gets one appended rather than replaced — the project's text comes first, because
 * it was there first.
 */
// Legacy signature: a file generated by pre-block versions of this script STARTS with the complete
// two-line generated header. BOTH lines are required verbatim at the very top: authored text that
// merely mentions or partially quotes the header stays authored.
const LEGACY_HEADER =
  /^\s*<!-- GENERATED by scripts\/sync-harness\.mjs from CLAUDE\.md — do NOT edit by hand\. -->\r?\n<!-- To change the guidelines, edit CLAUDE\.md and run your platform's sync-harness\. -->/;

/** The text of a generated file that lives OUTSIDE its managed block — what the project authored. */
function unmanagedText(text) {
  const start = text.indexOf(MANAGED_BEGIN);
  const end = text.indexOf(MANAGED_END);
  if (start < 0 || end < start) return text;
  return `${text.slice(0, start)}\n${text.slice(end + MANAGED_END.length)}`;
}

/**
 * True when the unmanaged part of a generated file still carries a copy of the doctrine: the legacy
 * whole-file output that a later block was written UNDER instead of over (issue #84 — the source
 * repo's AGENTS.md carried the guidelines twice for four days, and `--check` compared only the
 * block). Codex and Gemini load these files whole, so a duplicate doubles the entry cost per turn.
 */
function hasDuplicateDoctrine(text) {
  const outside = unmanagedText(text);
  return LEGACY_HEADER.test(outside.trim()) || outside.includes('## Behavioral guidelines');
}

function writeManaged(path, content) {
  const block = `${MANAGED_BEGIN}\n\n${content.trim()}\n\n${MANAGED_END}\n`;
  if (!existsSync(path)) return writeTextAtomic(path, block);
  const text = readText(path);
  const start = text.indexOf(MANAGED_BEGIN);
  const end = text.indexOf(MANAGED_END);
  if (start >= 0 && end > start) {
    // A legacy whole-file output sitting ABOVE the block is generated text, not the project's: it
    // is the stale copy issue #84 found, and it goes. Genuine authored text above the block stays.
    const head = LEGACY_HEADER.test(text.slice(0, start).trim()) ? '' : text.slice(0, start);
    const tail = text.slice(end + MANAGED_END.length).replace(/^\n/, '');
    return writeTextAtomic(path, `${head}${block}${tail}`);
  }
  const existing = text.trim();
  // Legacy migration: a wholly generated file (no markers, legacy header on top) is replaced.
  // Appending would leave TWO copies of the doctrine — the stale one on top, with a skill list
  // that no longer exists. Only genuine project-authored text earns the append.
  if (LEGACY_HEADER.test(existing)) {
    return writeTextAtomic(path, block);
  }
  return writeTextAtomic(path, existing ? `${existing}\n\n${block}` : block);
}

function listSkillNames(skillsRoot = srcSkills) {
  return readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function buildAgentsMd() {
  const skills = listSkillNames();
  const header = `<!-- GENERATED by scripts/sync-harness.mjs from CLAUDE.md — do NOT edit by hand. -->
<!-- To change the guidelines, edit CLAUDE.md and run your platform's sync-harness. -->

`;
  // In a consumer, CLAUDE.md is the project's own text plus the managed block — and only the
  // block is doctrine. Reading the full file would sweep the project's text into the managed
  // payload of AGENTS.md/GEMINI.md, where the NEXT sync overwrites it. The source repo has no
  // block (its CLAUDE.md is pure doctrine), so the fallback reads the full text there — still
  // filtering marker lines, because copying them into the generated body would nest a block
  // inside a block, which readManaged reads to the FIRST end marker, silently truncating.
  const managedDoctrine = readManaged(claudeMd);
  const body = (
    managedDoctrine ||
    readText(claudeMd)
      .split('\n')
      .filter((line) => !line.includes(MANAGED_BEGIN) && !line.includes(MANAGED_END))
      .join('\n')
  ).trimEnd();
  const harness = `

---

## Skills harness (PelizzAI)

This project uses the **PelizzAI** skills harness. Skills live in \`.agents/skills/<name>/SKILL.md\`, a mirror of \`.claude/skills/\`. Read and follow the relevant skill before acting.

**Entry:** start with \`pelizzai-core\` and \`pelizzai-router\`. The router classifies effect, risk, uncertainty, and surfaces; it picks a head skill and overlays. Read-only operations initialize no state. Before the first write, confirm isolation and branch. In the source repo, use the native plan/execution record; in a consumer, state/specs/plans follow the lifecycle.

**Branch protection:** never commit to \`main\`/\`master\`/\`develop\`/\`dev\` or on a detached HEAD. Isolate via \`pelizzai-isolate\`.

**User authority:** the harness classifies, reasons, researches with Context7/official documentation, and recommends; the user decides requirements, scope, UX, architecture, data, accepted risk, and acceptance criteria. Ask one question at a time, with the best option recommended. Greenfield goes through discovery, spec, and plan — stress-tested and ratified.

**Context7:** treat it as the preferred technical source whenever libraries, frameworks, APIs, versions, or external capabilities influence the task. Inspect manifests/lockfiles first, consult the documentation for the relevant version, and use the evidence to improve questions and recommendations; never turn it into the user's vote.

**Ratification gate:** isolation, execution mode (filtered by demonstrated capabilities), and commit strategy are recommendations ratified before being applied; \`squash-final\` only on explicit request. Push/PR/publication are confirmed per task.

Available skills (${skills.length}): ${skills.join(', ')}.
`;
  return `${header}${body}${harness.trimEnd()}\n`;
}

function walkFiles(base) {
  if (!existsSync(base)) return [];
  const files = [];
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const full = join(base, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function hashFile(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function treeDiffCount(left, right) {
  const leftFiles = new Map(walkFiles(left).map((path) => [relative(left, path), hashFile(path)]));
  const rightFiles = new Map(walkFiles(right).map((path) => [relative(right, path), hashFile(path)]));
  const keys = new Set([...leftFiles.keys(), ...rightFiles.keys()]);
  let differences = 0;
  for (const key of keys) {
    if (leftFiles.get(key) !== rightFiles.get(key)) differences += 1;
  }
  return differences;
}

function buildCoreManifest() {
  return `# PelizzAI core skills — GENERATED by scripts/sync-harness.mjs --update-manifest.
# Regenerate only in the source repo. Consumers use this manifest to separate core from domain.
${listSkillNames().join('\n')}\n`;
}

function readCoreManifest(path = coreManifest) {
  if (!existsSync(path)) return null;
  return readText(path)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function testRefs() {
  const skillNames = new Set(listSkillNames());
  const markdown = walkFiles(srcSkills).filter((path) => path.endsWith('.md'));
  markdown.push(claudeMd);
  const refs = new Set();
  for (const path of markdown) {
    for (const match of readText(path).matchAll(/pelizzai-[a-z][a-z0-9-]*/g)) refs.add(match[0]);
  }
  return [...refs].filter((ref) => !skillNames.has(ref) && !REF_IGNORE.has(ref)).sort();
}

function copyExact(source, destination) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
}

function runNode(script, args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} failed with exit ${result.status}.`);
}

function copyConsumerPayload(target) {
  const resolved = resolve(target);
  if (resolved === root) {
    throw new Error('The target cannot be the source repo itself.');
  }
  if (resolved !== distDir && `${resolved}${sep}`.startsWith(`${root}${sep}`)) {
    throw new Error('The target cannot live inside the source repo (except dist/).');
  }
  const core = readCoreManifest();
  if (!core?.length) throw new Error('Core manifest missing; run --update-manifest.');
  const delivered = deliveryFiles(core);
  if (resolved !== distDir) assertOwnedDestination(resolved, delivered);

  const targetSkills = join(target, '.claude', 'skills');
  mkdirSync(targetSkills, { recursive: true });
  for (const name of core) {
    const source = join(srcSkills, name);
    if (!existsSync(source)) throw new Error(`Core skill missing from the source: ${name}`);
    copyExact(source, join(targetSkills, name));
  }

  // A skill renamed or retired upstream must not survive in the consumer: the platform keeps
  // loading the stale copy next to the new one (the 44-skill consumer of 23/08 was exactly this).
  // Only pelizzai-* names outside the manifest are touched — domain skills are never candidates,
  // BY CONTRACT: pelizzai-skill-lab reserves the `pelizzai-` prefix for harness skills ("NEVER
  // use the pelizzai- prefix") and flags any domain skill carrying it as a red flag. A local
  // directory with this prefix is therefore either a retired core skill or a contract violation;
  // each removal is named on stdout so nothing disappears silently.
  for (const skillsRoot of [targetSkills, join(target, '.agents', 'skills')]) {
    if (!existsSync(skillsRoot)) continue;
    const orphans = listSkillNames(skillsRoot).filter(
      (name) => name.startsWith('pelizzai-') && !core.includes(name),
    );
    for (const name of orphans) {
      rmSync(join(skillsRoot, name), { recursive: true, force: true });
      console.log(`removed orphan harness skill: ${join(skillsRoot, name)}`);
    }
  }

  const targetHooks = join(target, '.claude', 'hooks');
  mkdirSync(targetHooks, { recursive: true });
  for (const path of walkFiles(join(root, '.claude', 'hooks'))) {
    if (path.split(/[\\/]/).pop().startsWith('pelizzai-')) {
      cpSync(path, join(targetHooks, path.split(/[\\/]/).pop()));
    }
  }

  const targetScripts = join(target, 'scripts');
  mkdirSync(targetScripts, { recursive: true });
  const scripts = consumerScriptFiles();
  for (const name of scripts) {
    const source = join(root, 'scripts', name);
    if (existsSync(source)) {
      mkdirSync(dirname(join(targetScripts, name)), { recursive: true });
      cpSync(source, join(targetScripts, name));
    }
  }
  rmSync(join(targetScripts, 'pelizzai-source-repo.txt'), { force: true });
  // Development tests are not distributed. An existing consumer file with this name may
  // be locally authored; absence from our payload is not ownership or permission to delete.

  const cursorAdapter = join(root, '.cursor', 'rules', 'pelizzai.mdc');
  if (!existsSync(cursorAdapter)) {
    throw new Error('Cursor adapter missing from the source: .cursor/rules/pelizzai.mdc');
  }
  const targetCursorRules = join(target, '.cursor', 'rules');
  mkdirSync(targetCursorRules, { recursive: true });
  cpSync(cursorAdapter, join(targetCursorRules, 'pelizzai.mdc'));

  const marker = '## Behavioral guidelines';
  const sourceClaude = readText(claudeMd);
  const markerIndex = sourceClaude.indexOf(marker);
  if (markerIndex < 0) throw new Error(`CLAUDE.md is missing the '${marker}' section.`);
  const bridge = `# CLAUDE.md

## PelizzAI harness (mandatory entry point)

This repository consumes PelizzAI. For project requests, enter through \`pelizzai-core\` → \`pelizzai-router\`. The router picks a head skill, reasoning techniques, and overlays; Context7/official documentation grounds the technical reading; every material decision goes back to the user.

This is a consumer: there is no \`scripts/pelizzai-source-repo.txt\`. The manifest separates core from domain skills; harness updates never overwrite the project's own skills.

`;
  writeManaged(join(target, 'CLAUDE.md'), `${bridge}${sourceClaude.slice(markerIndex)}`);

  const targetSync = join(targetScripts, 'sync-harness.mjs');
  runNode(targetSync, [], target);
  runNode(targetSync, ['--check'], target);
  // No timestamp: rebuilding identical sources produces identical distribution bytes.
  const receipt = {schema:1, files:Object.fromEntries([...delivered.keys()].sort().map(path=>[path,fileHash(join(target,path))]))};
  writeTextAtomic(join(target,RECEIPT),JSON.stringify(receipt,null,2)+'\n');
  return core;
}

function consumerIntegration(target, files) {
  const tooling = [...files].filter(([path]) => path.startsWith('scripts/')).map(([path, source]) => {
    const destination = join(target, path);
    return {path, change: !existsSync(destination) ? 'new' : fileHash(destination) === fileHash(source) ? 'unchanged' : 'update'};
  });
  // Inventory only: never execute a consumer config or guess its lint/format command.
  const configs = readdirSync(target, {withFileTypes:true})
    .filter(entry => entry.isFile() && /^(?:eslint\.config\.|\.eslintrc(?:\.|$)|\.eslintignore$|prettier\.config\.|\.prettierrc(?:\.|$)|\.prettierignore$|biome\.jsonc?$|package\.json$|pyproject\.toml$|\.pre-commit-config\.yaml$)/.test(entry.name))
    .map(entry => entry.name).sort();
  return {target, integration:'not-verified', tooling, configs,
    next:'Review exact tooling paths in consumer lint/format configuration, then run its real lint/format checks without auto-fix before committing. Harness parity does not prove consumer integration.'};
}

function exportConsumer(destination, installHooks, preflight) {
  if (!existsSync(sourceSentinel)) {
    throw new Error('--export-consumer only runs in the source repo (sentinel missing).');
  }
  if (!existsSync(destination) || !statSync(destination).isDirectory()) {
    throw new Error(`Target does not exist or is not a directory: ${destination}`);
  }
  const target = resolve(destination);
  if (target === root) throw new Error('Target cannot be the source repo itself.');
  if (`${target}${sep}`.startsWith(`${root}${sep}`)) throw new Error('Consumer export target must be outside the source repo.');

  const manifest = readCoreManifest();
  if (!manifest?.length) throw new Error('Core manifest missing; run --update-manifest.');
  const files = deliveryFiles(manifest);
  assertOwnedDestination(target, files);
  const integration = consumerIntegration(target, files);
  if (preflight) {
    console.log(JSON.stringify(integration, null, 2));
    return;
  }
  console.log('Consumer tooling preflight (lint/format scope):');
  for (const item of integration.tooling) console.log(`  ${item.change}: ${item.path}`);
  console.log(`Consumer configs found (root inventory): ${integration.configs.join(', ') || 'none; inspect project CI/profile'}`);

  const core = copyConsumerPayload(target);

  if (installHooks) {
    runNode(join(target, 'scripts', 'install-hooks.mjs'), ['--project', target], target);
  }

  console.log(
    `Consumer export complete: ${target} (${core.length} core skills; Cursor adapter; domain and ` +
      `pelizzai/ preserved; hooks ${installHooks ? 'registered' : 'copied, registration pending user decision'}).`,
  );
  console.log(`Consumer integration: NOT VERIFIED. ${integration.next}`);
}

function buildDist({ quiet = false } = {}) {
  if (!existsSync(sourceSentinel)) {
    throw new Error('--build-dist only runs in the source repo (sentinel missing).');
  }
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });
  const core = copyConsumerPayload(distDir);
  if (!quiet) {
    console.log(
      `dist/ regenerated (${core.length} core skills; no sentinel): copy its contents to your project root.`,
    );
  }
}

function check(sourceMode) {
  let problems = 0;
  const difference = treeDiffCount(srcSkills, dstSkills);
  if (difference) {
    console.error(`FAIL: .agents/skills out of sync (${difference} file(s)).`);
    problems += 1;
  }
  const expected = buildAgentsMd().trim();
  if (!existsSync(agentsMd) || readManaged(agentsMd) !== expected) {
    console.error('FAIL: AGENTS.md out of sync with CLAUDE.md.');
    problems += 1;
  }
  if (!existsSync(geminiMd) || readManaged(geminiMd) !== expected) {
    console.error('FAIL: GEMINI.md out of sync with CLAUDE.md.');
    problems += 1;
  }
  for (const generated of [agentsMd, geminiMd]) {
    if (existsSync(generated) && hasDuplicateDoctrine(readText(generated))) {
      console.error(
        `FAIL: ${basename(generated)} carries the doctrine outside its managed block (a stale legacy copy). Run the sync to rewrite it.`,
      );
      problems += 1;
    }
  }
  const broken = testRefs();
  if (broken.length) {
    console.error(`FAIL: broken pelizzai-* references: ${broken.join(', ')}`);
    problems += 1;
  }

  const core = readCoreManifest();
  if (!core) {
    console.error('FAIL: manifest missing. Run --update-manifest in the source repo.');
    problems += 1;
  } else {
    const directories = listSkillNames();
    const dangling = core.filter((name) => !directories.includes(name));
    const domain = directories.filter((name) => !core.includes(name));
    const duplicates = core.filter((name, index) => core.indexOf(name) !== index);
    if (dangling.length) {
      console.error(`FAIL: manifest lists nonexistent skills: ${dangling.join(', ')}`);
      problems += 1;
    }
    if (duplicates.length) {
      console.error(`FAIL: manifest contains duplicates: ${[...new Set(duplicates)].join(', ')}`);
      problems += 1;
    }
    if (sourceMode && domain.length) {
      console.error(`FAIL: source repo has skills outside the manifest: ${domain.join(', ')}`);
      problems += 1;
    } else if (domain.length) {
      console.log(`INFO: ${domain.length} domain skill(s): ${domain.join(', ')}`);
    }
  }

  if (sourceMode) {
    const distProblems = [];
    if (!existsSync(join(distDir, '.cursor', 'rules', 'pelizzai.mdc'))) {
      distProblems.push('Cursor adapter missing');
    }
    if (existsSync(join(distDir, 'scripts', 'pelizzai-source-repo.txt'))) {
      distProblems.push('source mode sentinel present');
    }
    if (existsSync(join(distDir, 'scripts', 'test-harness-contracts.ps1'))) {
      distProblems.push('contract suite present');
    }
    const distSkillsDiff = treeDiffCount(srcSkills, join(distDir, '.claude', 'skills'));
    if (distSkillsDiff) distProblems.push(`skills out of sync (${distSkillsDiff} file(s))`);
    if (distProblems.length) {
      console.error(`FAIL: dist/ invalid: ${distProblems.join('; ')}. Run the sync (or --build-dist).`);
      problems += 1;
    }
  }

  if (problems) return 1;
  console.log(
    `OK: harness in sync (.agents, AGENTS.md, GEMINI.md, refs, manifest; ${sourceMode ? 'source repo' : 'consumer'} mode).`,
  );
  return 0;
}

function generate(updateManifest) {
  copyExact(srcSkills, dstSkills);
  const agents = buildAgentsMd();
  writeManaged(agentsMd, agents);
  writeManaged(geminiMd, agents);
  if (updateManifest) {
    if (!existsSync(sourceSentinel)) throw new Error('--update-manifest only runs in the source repo.');
    writeTextAtomic(coreManifest, buildCoreManifest());
    console.log(`Manifest updated (${readCoreManifest().length} core skills).`);
  } else if (!existsSync(coreManifest)) {
    console.warn('NOTE: manifest missing; run --update-manifest in the source repo.');
  }
  if (existsSync(sourceSentinel)) {
    console.log('Regenerating dist/ (install-by-copy)…');
    buildDist({ quiet: true });
  }
  const difference = treeDiffCount(srcSkills, dstSkills);
  const broken = testRefs();
  console.log(`.agents/skills mirrored (divergences: ${difference}).`);
  console.log(`AGENTS.md and GEMINI.md generated (${listSkillNames().length} skills).`);
  console.log(`broken pelizzai-* references: ${broken.length}`);
  if (difference || broken.length) return 1;
  console.log('Sync completed successfully.');
  return 0;
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.exportConsumer) {
    exportConsumer(options.exportConsumer, options.installHooks, options.preflight);
  } else if (options.buildDist) {
    buildDist();
  } else if (options.check) {
    process.exitCode = check(options.sourceMode);
  } else {
    process.exitCode = generate(options.updateManifest);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
