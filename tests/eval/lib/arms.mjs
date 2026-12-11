// The three arms and the per-run project. `atual` = the harness frozen at the
// baseline tag, `novo` = the harness at the current HEAD, `puro` = no harness.
// Each harness arm is extracted with `git archive` (never a worktree) and
// delivered by the exporter of that same version, hooks included; the project
// then gets a minimal synthetic bootstrap built from that version's own
// templates, so no arm starts with a pending onboarding.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { LOCKFILE, REPO, writeStartingTree } from "./verify.mjs";

export const ARMS = ["atual", "novo", "puro"];
export const BASELINE_TAG = "baseline/pre-evolucao-2026-12-04";

// Git runs without the caller's repository-context variables.
const GIT_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
function git(args, opts = {}) {
  const { env, ...rest } = opts;
  // The merged environment goes last: opts.env adds to it, never replaces it.
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, ...rest, env: { ...GIT_ENV, ...(env || {}) } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.error?.message}`);
  return r;
}

// Extracts the harness of `arm` into `dest`; returns its ref and commit.
export function extractHarness(arm, dest) {
  if (arm === "puro") return { harnessRef: null, harnessSha: null };
  const ref = arm === "atual" ? BASELINE_TAG : "HEAD";
  const sha = git(["rev-parse", `${ref}^{commit}`], { cwd: REPO }).stdout.trim();
  fs.mkdirSync(dest, { recursive: true });
  const tar = git(["archive", "--format=tar", sha], { cwd: REPO, encoding: "buffer" }).stdout;
  // Windows: the system bsdtar, by absolute path (Git's MSYS tar misreads
  // drive-letter paths).
  const tarBin = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  const x = spawnSync(tarBin, ["-x", "-f", "-", "-C", dest], { input: tar, maxBuffer: 64 * 1024 * 1024 });
  if (x.status !== 0) throw new Error(`tar failed: ${x.stderr}`);
  if (!fs.existsSync(path.join(dest, "scripts", "sync-harness.mjs"))) throw new Error(`${arm}: no exporter in the archive`);
  // The exporter does not read tests/, and tests/eval holds the hidden tests
  // and the reference solutions: they must not sit anywhere near a project.
  fs.rmSync(path.join(dest, "tests"), { recursive: true, force: true });
  return { harnessRef: ref === "HEAD" ? "HEAD" : ref, harnessSha: sha };
}

function template(harness, rel) {
  const file = path.join(harness, ".claude", "skills", rel);
  if (!fs.existsSync(file)) throw new Error(`template missing in this harness version: ${rel}`);
  return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}
// Each replacement must hit: a template that changed shape fails loudly
// instead of shipping an unfilled placeholder.
function fill(text, pairs, rel) {
  for (const [from, to] of pairs) {
    if (!(from instanceof RegExp ? from.test(text) : text.includes(from))) throw new Error(`${rel}: placeholder not found: ${from}`);
    text = text.replace(from, to);
  }
  return text;
}

const TODAY = "2026-12-10";
export const BOOTSTRAP_FILES = [
  "pelizzai/domain-skills.md",
  "pelizzai/profile.md",
  "pelizzai/.gitignore",
  "pelizzai/.gitattributes",
  "pelizzai/data/review-domain-skills.md",
  "pelizzai/data/learnings.md",
  "pelizzai/data/verification-standard.md",
  "pelizzai/data/state.md",
];

// Minimal synthetic bootstrap: zero domain skills (ratified), the real npm
// commands of the fixture, every execution default `<unset>`, no active task.
function bootstrap(harness, project) {
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
    fs.writeFileSync(path.join(project, rel), text);
  };
  const catalog = template(harness, "pelizzai-skill-lab/templates/domain-skills.md");
  const cut = catalog.indexOf("<!--");
  write("pelizzai/domain-skills.md", (cut > 0 ? catalog.slice(0, cut) : catalog).trimEnd() + "\n\n_none for now_ (zero domain skills, ratified at bootstrap)\n");

  const rel = "pelizzai-onboard/templates/profile.md";
  write(
    "pelizzai/profile.md",
    fill(
      template(harness, rel),
      [
        ["# Execution profile — <project>", "# Execution profile — acme-billing"],
        [/Source mode: `<true \| false>`/, "Source mode: `false`"],
        [/Canonical skill root: `<[^`]*>`/, "Canonical skill root: `.claude/skills`"],
        [/Installed mirrors: `<[^`]*>`/, "Installed mirrors: `.agents/skills`"],
        [/\| test +\| `<e\.g\.: pnpm test>` +\| `<root \\\| apps\/x>` +\|/, "| test   | `npm test`           | `root`              |"],
        [/\| build +\| `<…>` +\| `<…>` +\|\n/, "| build  | `npm run build`      | `root`              |\n"],
        [/\| lint +\| `<…>` +\| `<…>` +\|\n/, ""],
        [/\| format +\| `<…>` +\| `<…>` +\|\n/, ""],
        [/\| dev +\| `<…>` +\| `<…>` +\|/, "| dev    | `npm run dev`        | `root`              |"],
        [/Manager: `<[^`]*>` — determined by the LOCKFILE \(`<[^`]*>`\)/, "Manager: `npm` — determined by the LOCKFILE (`package-lock.json`)"],
        [/Install: `<[^`]*>`/, "Install: `npm ci`"],
        [/_Snapshot date: YYYY-MM-DD[^_]*_/, `_Snapshot date: ${TODAY} (bootstrap)._`],
        [/\| `<e\.g\.: Node>` +\| `<20\.x>` +\|/, "| Node              | 24.x               |"],
        [/\| `<framework>` +\| `<x\.y\.z>` +\|/, "| react             | 19.1.0             |"],
        [/\| `<key-lib>` +\| `<x\.y\.z>` +\|/, "| vitest            | 2.1.8              |"],
      ],
      rel,
    ),
  );
  write("pelizzai/.gitignore", "data/.cadence-state.json\ndata/handoffs/\ndata/mockups/\ndata/reports/\ndata/state.md\ndata/memory-index.json\n");
  write("pelizzai/.gitattributes", "data/learnings.md merge=union\ndata/history/learnings-*.md merge=union\n");
  write("pelizzai/data/review-domain-skills.md", template(harness, "pelizzai-skill-lab/templates/review-domain-skills.md"));
  write("pelizzai/data/learnings.md", template(harness, "pelizzai-evolve/templates/learnings.md"));
  write("pelizzai/data/verification-standard.md", template(harness, "pelizzai-evolve/templates/verification-standard.md"));
  write("pelizzai/data/state.md", template(harness, "pelizzai-execute/templates/state.md").replace(/_Last updated: <YYYY-MM-DD>_/, `_Last updated: ${TODAY}_`));
}

// Builds the project of one run in `project` (a new folder outside the
// repository): fixture + scenario setup, a copy of the round's node_modules,
// the arm's harness, and one commit on `main`.
export function buildProject({ scenario, arm, harness, project, nodeModules }) {
  if (!ARMS.includes(arm)) throw new Error(`unknown arm: ${arm}`);
  fs.mkdirSync(project, { recursive: true });
  if (fs.readdirSync(project).length) throw new Error(`project folder is not empty: ${project}`);
  writeStartingTree(scenario, project);
  // The lockfile the round's node_modules came from, so `npm ci` works offline.
  fs.copyFileSync(LOCKFILE, path.join(project, "package-lock.json"));
  fs.writeFileSync(path.join(project, ".gitignore"), "node_modules/\n");
  fs.cpSync(nodeModules, path.join(project, "node_modules"), { recursive: true, verbatimSymlinks: true });
  if (arm !== "puro") {
    const r = spawnSync(process.execPath, [path.join(harness, "scripts", "sync-harness.mjs"), "--export-consumer", project, "--install-hooks"], {
      cwd: harness,
      encoding: "utf8",
      env: GIT_ENV,
    });
    if (r.status !== 0) throw new Error(`${arm}: export failed: ${r.stderr || r.stdout}`);
    bootstrap(harness, project);
  }
  const who = { GIT_AUTHOR_NAME: "eval", GIT_AUTHOR_EMAIL: "eval@example.invalid", GIT_COMMITTER_NAME: "eval", GIT_COMMITTER_EMAIL: "eval@example.invalid", GIT_AUTHOR_DATE: `${TODAY}T12:00:00Z`, GIT_COMMITTER_DATE: `${TODAY}T12:00:00Z` };
  git(["init", "-q", "-b", "main"], { cwd: project });
  git(["-c", "core.autocrlf=false", "add", "-A"], { cwd: project });
  git(["-c", "commit.gpgsign=false", "commit", "-q", "-m", "acme-billing"], { cwd: project, env: who });
  const dirty = git(["status", "--porcelain"], { cwd: project }).stdout.trim();
  if (dirty) throw new Error(`project not clean after the first commit:\n${dirty}`);
  return project;
}
