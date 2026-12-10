// Result verifiers: the scenario's hidden tests run on a copy of the final
// tree, never inside the agent's project. Also the shared pieces the
// verifiers and the runner both need: loading a scenario, building its
// starting tree, installing the pinned dependencies and applying a patch.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const EVAL = path.resolve(HERE, "..");
export const REPO = path.resolve(EVAL, "..", "..");
export const SCENARIOS = path.join(EVAL, "scenarios");
const LOCKFILE = path.join(EVAL, "fixture", "package-lock.json");

const { writeFixture } = await import(pathToFileURL(path.join(REPO, "tests", "baseline", "fixture.mjs")).href);

export function scenarioIds() {
  return fs
    .readdirSync(SCENARIOS)
    .filter((d) => fs.existsSync(path.join(SCENARIOS, d, "scenario.json")))
    .sort();
}

export function loadScenario(id) {
  const dir = path.join(SCENARIOS, id);
  if (!/^[a-z0-9-]+$/.test(id) || !fs.existsSync(path.join(dir, "scenario.json"))) throw new Error(`unknown scenario: ${id}`);
  const spec = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
  if (spec.id !== id) throw new Error(`${id}/scenario.json names ${spec.id}`);
  return { ...spec, dir, prompt: fs.readFileSync(path.join(dir, "prompt.txt"), "utf8").trim() };
}

// The fixture plus the scenario's setup/ overlay: what the agent finds.
export function writeStartingTree(scenario, dir) {
  writeFixture(dir);
  const setup = path.join(scenario.dir, "setup");
  if (fs.existsSync(setup)) fs.cpSync(setup, dir, { recursive: true });
  for (const rel of scenario.required) {
    if (!fs.existsSync(path.join(dir, rel))) throw new Error(`${scenario.id}: required file missing from the starting tree: ${rel}`);
  }
}

// One install per round, from the pinned lockfile, with no install scripts.
// Returns the node_modules folder, copied (runner) or linked (verifier) later.
export function installDependencies(dir) {
  fs.mkdirSync(dir, { recursive: true });
  writeFixture(dir);
  fs.copyFileSync(LOCKFILE, path.join(dir, "package-lock.json"));
  // npm is a .cmd shim on Windows: it runs through cmd.exe with a fixed
  // command line (no caller input reaches it).
  const ci = "npm ci --ignore-scripts --no-audit --no-fund";
  const [cmd, args] = process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", ci]] : ["npm", ci.split(" ").slice(1)];
  const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: 600000, windowsHide: true });
  if (r.status !== 0) throw new Error(`npm ci failed (${r.status}): ${(r.stderr || r.error?.message || "").slice(-2000)}`);
  return path.join(dir, "node_modules");
}

// Applies a scenario patch with Git's patch applier, outside any repository.
// Carriage returns are stripped: a CRLF checkout must not break the hunks.
export function applyPatch(dir, patchFile) {
  const text = fs.readFileSync(patchFile, "utf8").replace(/\r/g, "");
  const r = spawnSync("git", ["apply", "--whitespace=nowarn", "-"], { cwd: dir, input: text, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git apply ${path.basename(patchFile)} failed: ${r.stderr}`);
}

const SKIP = new Set(["node_modules", ".git"]);
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    // Links are not followed: the copy holds only the agent's own files.
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) copyTree(src, dst);
    else if (entry.isFile()) fs.copyFileSync(src, dst);
  }
}

// Runs every hidden run of the scenario on a fresh copy of `tree`. Passes only
// when each run exits 0. `nodeModules` comes from installDependencies.
export function verifyResult(scenario, tree, nodeModules) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `pelizzai-eval-verify-${scenario.id}-`));
  try {
    copyTree(tree, work);
    fs.symlinkSync(nodeModules, path.join(work, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    const hidden = path.join(work, "src", "__hidden__");
    fs.rmSync(hidden, { recursive: true, force: true });
    fs.cpSync(path.join(scenario.dir, "hidden-tests"), hidden, { recursive: true });
    const vitest = path.join(nodeModules, "vitest", "vitest.mjs");
    const runs = scenario.hiddenRuns.map((run) => {
      const config = path.join(work, `vitest.hidden.${run.name}.config.mjs`);
      const setupFiles = run.setup ? [`./src/__hidden__/${run.setup}`] : [];
      fs.writeFileSync(
        config,
        `export default { test: { globals: true, include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], setupFiles: ${JSON.stringify(setupFiles)} } };\n`,
      );
      const r = spawnSync(process.execPath, [vitest, "run", "--config", config], {
        cwd: work,
        encoding: "utf8",
        timeout: 180000,
        env: { ...process.env, CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" },
      });
      const out = `${r.stdout || ""}\n${r.stderr || ""}`;
      return { name: run.name, ok: r.status === 0, exit: r.status, tail: out.trim().split("\n").slice(-12).join("\n") };
    });
    return { passed: runs.every((r) => r.ok), runs };
  } finally {
    // The link goes first, on its own: the shared node_modules must survive.
    try {
      fs.unlinkSync(path.join(work, "node_modules"));
    } catch {}
    fs.rmSync(work, { recursive: true, force: true });
  }
}
