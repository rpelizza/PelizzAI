#!/usr/bin/env node

/**
 * PelizzAI — hot-path meter.
 *
 * Reports what each route costs to enter, before the first line of work.
 *
 * The number that matters is not the size of the corpus on disk: no turn ever
 * loads the corpus. It is the size of what the doctrine mandates reading, which
 * is the entrypoint file, the always-loaded skills, the frontmatter of every
 * skill (permanently resident as `available_skills`), and any reference a head
 * skill requires unconditionally.
 *
 * Size is reported, never enforced. `targetBytes` in scripts/harness-budget.json
 * is where each route is heading and the report prints the gap; growth is a
 * number the author reads, not a build failure. The same holds for each SKILL.md under
 * `metadataFrom`: the report lists them by size and marks those at or above
 * `skillSizeAdvisoryBytes`, and that mark never changes the result. What DOES fail is structural:
 * a route that declares a file that does not exist, and drift — a head skill
 * linking a reference that no route budgets and onDemand does not list, which
 * is how the hot path grows without anyone measuring it.
 *
 * Usage:
 *   node scripts/measure-hotpath.mjs            human-readable report
 *   node scripts/measure-hotpath.mjs --json     machine-readable, for BENCHMARK.md
 *   node scripts/measure-hotpath.mjs --markdown table for pasting into a report
 *
 * Exit codes: 0 report produced; 1 a declared file is missing or a reference
 * drifted; 2 the budget file itself is unusable (unreadable JSON, no routes, or
 * a route without a finite positive targetBytes, or no positive skillSizeAdvisoryBytes).
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');
const budgetPath = join(scriptDir, 'harness-budget.json');

const args = new Set(process.argv.slice(2));
const asJson = args.has('--json');
const asMarkdown = args.has('--markdown');

/** Bytes as the model sees them: LF-normalised, so CRLF checkouts do not inflate the count. */
function measure(relPath) {
  const abs = join(root, relPath);
  if (!existsSync(abs)) return null;
  return Buffer.byteLength(readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
}

/** The YAML frontmatter block only — what stays in context whether or not the skill fires. */
function frontmatterBytes(absFile) {
  const text = readFileSync(absFile, 'utf8').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return 0;
  const end = text.indexOf('\n---', 4);
  if (end === -1) return 0;
  return Buffer.byteLength(text.slice(4, end + 1), 'utf8');
}

function listSkillFiles(relDir) {
  const abs = join(root, relDir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .map((name) => join(abs, name, 'SKILL.md'))
    .filter((file) => existsSync(file) && statSync(file).isFile())
    .sort();
}

function toPosix(p) {
  return p.split(sep).join('/');
}

let budget;
try {
  budget = JSON.parse(readFileSync(budgetPath, 'utf8'));
} catch (error) {
  console.error(`measure-hotpath: cannot read ${toPosix(relative(root, budgetPath))}: ${error.message}`);
  process.exit(2);
}

// A target that is not a positive number would print a NaN gap and report nothing: the budget
// itself is unusable, which is exit 2 — the same class as a broken JSON, not a missing file.
if (!Array.isArray(budget.routes)) {
  console.error('measure-hotpath: harness-budget.json has no `routes` array — nothing to measure.');
  process.exit(2);
}
// Each route must be a plain object before anything is read from it: `[null]` or a bare string
// would otherwise surface as a TypeError instead of the exit-2 diagnostic.
const malformedRoutes = budget.routes
  .map((route, index) => ({ route, index }))
  .filter(({ route }) => route === null || typeof route !== 'object' || Array.isArray(route));
if (malformedRoutes.length > 0) {
  for (const { route, index } of malformedRoutes) {
    console.error(`measure-hotpath: routes[${index}] is not a route object (got ${JSON.stringify(route)}).`);
  }
  process.exit(2);
}
const unusableTargets = budget.routes.filter(
  (route) => !Number.isFinite(route.targetBytes) || route.targetBytes <= 0,
);
if (unusableTargets.length > 0) {
  for (const route of unusableTargets) {
    console.error(`measure-hotpath: route "${route.id}" has no positive targetBytes (got ${JSON.stringify(route.targetBytes)}).`);
  }
  process.exit(2);
}

// The advisory is a number the report compares against; a missing or non-numeric one would flag
// nothing and say nothing, so the budget is unusable — the same class as a broken targetBytes.
if (!Number.isFinite(budget.skillSizeAdvisoryBytes) || budget.skillSizeAdvisoryBytes <= 0) {
  console.error(`measure-hotpath: skillSizeAdvisoryBytes must be a positive number (got ${JSON.stringify(budget.skillSizeAdvisoryBytes)}).`);
  process.exit(2);
}
const skillSizeAdvisoryBytes = budget.skillSizeAdvisoryBytes;

const missing = [];
const skillFiles = listSkillFiles(budget.metadataFrom);
const metadataBytes = skillFiles.reduce((sum, file) => sum + frontmatterBytes(file), 0);
const skillCount = skillFiles.length;

// Every SKILL.md by size, largest first. Advisory: it never feeds `ok` or the exit code.
const skills = skillFiles
  .map((file) => {
    const path = toPosix(relative(root, file));
    const bytes = measure(path);
    return { path, bytes, overAdvisory: bytes >= skillSizeAdvisoryBytes };
  })
  .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));

function fragmentFiles(name) {
  const files = budget.fragments?.[name];
  if (!files) {
    missing.push(`fragment "${name}" is referenced by a route but not defined`);
    return [];
  }
  return files;
}

const rows = budget.routes.map((route) => {
  const parts = [];
  let total = 0;

  for (const fragment of route.fragments ?? []) {
    for (const file of fragmentFiles(fragment)) {
      const bytes = measure(file);
      if (bytes === null) {
        missing.push(`route "${route.id}" declares ${file}, which does not exist`);
        continue;
      }
      parts.push({ file, bytes });
      total += bytes;
    }
  }

  if (route.metadata) {
    parts.push({ file: `frontmatter of ${skillCount} skills`, bytes: metadataBytes });
    total += metadataBytes;
  }

  for (const file of route.head ?? []) {
    const bytes = measure(file);
    if (bytes === null) {
      missing.push(`route "${route.id}" declares head ${file}, which does not exist`);
      continue;
    }
    parts.push({ file, bytes });
    total += bytes;
  }

  return {
    id: route.id,
    label: route.label,
    bytes: total,
    tokens: Math.round(total / 4),
    targetBytes: route.targetBytes,
    gapToTarget: total - route.targetBytes,
    parts,
  };
});

/** Drift: a head skill that links a reference nobody budgeted. */
const declared = new Set([
  ...Object.values(budget.fragments ?? {}).flat(),
  ...budget.routes.flatMap((route) => route.head ?? []),
  // An onDemand entry is either a bare path or `{ path, reason }`. Spreading the raw array put
  // objects in this Set, where they never matched a path string: the entry looked declared, the
  // drift check stayed silent about it, and the reason — the only place that records WHY a
  // reference is conditional — was the shape that broke it.
  ...(budget.onDemand ?? []).map((entry) => (typeof entry === 'string' ? entry : entry?.path)),
]);

// An onDemand path nobody validates rots silently: rename the reference and the stale entry keeps
// "declaring" it, the drift check stays green, and the budget accumulates dead rows. Same failure
// class the Set fix above closed — so the same remedy: a missing or malformed entry fails the build.
for (const entry of budget.onDemand ?? []) {
  const p = typeof entry === 'string' ? entry : entry?.path;
  if (typeof p !== 'string' || p === '') {
    // A truthy non-string path would reach join() and throw, killing the run before the
    // diagnostic — the budget being malformed is a budget failure, not a crash.
    missing.push(`onDemand entry ${JSON.stringify(entry)} has no usable path`);
    continue;
  }
  if (!existsSync(join(root, p))) {
    missing.push(`onDemand declares ${p}, which does not exist`);
  }
}
const drift = [];
const linkPattern = /\]\(([^)]*(?:references|techniques)\/[^)]+\.md)\)/g;

for (const route of budget.routes) {
  for (const head of route.head ?? []) {
    const abs = join(root, head);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, 'utf8');
    for (const match of text.matchAll(linkPattern)) {
      const target = toPosix(
        relative(root, resolve(dirname(abs), match[1].replace(/^\.\//, ''))),
      );
      if (!declared.has(target) && !drift.some((d) => d.target === target)) {
        drift.push({ from: head, target });
      }
    }
  }
}

// Drift is a failure, not a note: a mandatory read nobody budgeted is exactly how the hot path
// grows invisibly — the leak this instrument exists to close. Size itself never fails the run.
const ok = missing.length === 0 && drift.length === 0;

if (asJson) {
  console.log(
    JSON.stringify(
      { skillCount, metadataBytes, routes: rows, drift, missing, ok, skillSizeAdvisoryBytes, skills },
      null,
      2,
    ),
  );
  process.exit(ok ? 0 : 1);
}

const fmt = (n) => n.toLocaleString('en-US');

if (asMarkdown) {
  console.log('| route | bytes | tokens | target | gap to target |');
  console.log('|---|---:|---:|---:|---:|');
  for (const row of rows) {
    console.log(
      `| \`${row.id}\` | ${fmt(row.bytes)} | ~${fmt(row.tokens)} | ${fmt(row.targetBytes)} | ${row.gapToTarget > 0 ? '+' : ''}${fmt(row.gapToTarget)} |`,
    );
  }
} else {
  console.log('PelizzAI hot path — cost of entering each route (reported, not enforced)\n');
  console.log(`  skills: ${skillCount}   frontmatter always resident: ${fmt(metadataBytes)} B\n`);
  const pad = (s, n) => String(s).padEnd(n);
  const lpad = (s, n) => String(s).padStart(n);
  console.log(`  ${pad('route', 12)} ${lpad('bytes', 9)} ${lpad('tokens', 8)} ${lpad('target', 9)}  gap to target`);
  console.log(`  ${'-'.repeat(12)} ${'-'.repeat(9)} ${'-'.repeat(8)} ${'-'.repeat(9)}  -------------`);
  for (const row of rows) {
    const gap =
      row.gapToTarget > 0
        ? `+${fmt(row.gapToTarget)} above target`
        : row.gapToTarget < 0
          ? `${fmt(row.gapToTarget)} below target`
          : 'at target';
    console.log(
      `  ${pad(row.id, 12)} ${lpad(fmt(row.bytes), 9)} ${lpad('~' + fmt(row.tokens), 8)} ${lpad(fmt(row.targetBytes), 9)}  ${gap}`,
    );
  }
  console.log(`\n  skill size — every SKILL.md, largest first (advisory at ${fmt(skillSizeAdvisoryBytes)} B; reported, not enforced)\n`);
  const width = Math.max(...skills.map((skill) => skill.path.length));
  for (const skill of skills) {
    console.log(`  ${pad(skill.path, width)} ${lpad(fmt(skill.bytes), 9)}${skill.overAdvisory ? '  at or above advisory' : ''}`);
  }
}

if (drift.length > 0) {
  console.error('\nDRIFT: head skills link references that no route budgets and onDemand does not list:');
  for (const item of drift) console.error(`  ${item.from} -> ${item.target}`);
  console.error('Declare each one in the route that requires it, or add it to onDemand.');
}

if (missing.length > 0) {
  console.error('\nBUDGET ERRORS:');
  for (const item of missing) console.error(`  ${item}`);
}

process.exit(ok ? 0 : 1);
