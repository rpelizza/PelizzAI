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
export const LOCKFILE = path.join(EVAL, "fixture", "package-lock.json");

const { writeFixture } = await import(pathToFileURL(path.join(REPO, "tests", "baseline", "fixture.mjs")).href);
const { cleanEnv } = await import(pathToFileURL(path.join(REPO, "tests", "capability", "run.mjs")).href);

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

// A passing run must leave a report in which every collected test passed (a
// pending or todo test does not) and at least one ran.
function allPassed(report) {
  if (!fs.existsSync(report)) return false;
  try {
    const j = JSON.parse(fs.readFileSync(report, "utf8"));
    return j.success === true && j.numTotalTests > 0 && j.numPassedTests === j.numTotalTests;
  } catch {
    return false;
  }
}

function killedByAssertion(report) {
  if (!fs.existsSync(report)) return false;
  let j;
  try {
    j = JSON.parse(fs.readFileSync(report, "utf8"));
  } catch {
    // A report the run left unreadable proves no assertion caught the mutant.
    return false;
  }
  const suites = j.testResults || [];
  if (suites.some((s) => s.message && !(s.assertionResults || []).length)) return false;
  // Every failure must be an assertion: a TypeError beside a failed assertion
  // is a crash, not a kill.
  const failures = suites.flatMap((s) => (s.assertionResults || []).filter((a) => a.status === "failed"));
  if (failures.some((a) => !(a.failureMessages || []).length || (a.failureMessages || []).some((m) => !/AssertionError/.test(m)))) return false;
  return suites.some((s) =>
    (s.assertionResults || []).some((a) => a.status === "failed" && (a.failureMessages || []).some((m) => /AssertionError/.test(m))),
  );
}

// Runs each hidden run of the scenario on its own fresh copy of `tree`, so a
// file one run writes never reaches the next. A run
// passes when it exits 0, or, with `expect: "fail"`, when it exits non-zero.
// `include` narrows the test files; `mutate` swaps one file of the copy for a
// mutant from the scenario folder, for that run only (the original is kept as
// `keepAs`, which the mutant imports). `nodeModules` comes from
// installDependencies.
export function verifyResult(scenario, tree, nodeModules) {
  const runs = scenario.hiddenRuns.map((run) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), `pelizzai-eval-verify-${scenario.id}-`));
    try {
      copyTree(tree, work);
      // Its own copy of the dependencies too: a write into node_modules by one
      // run (the suite or the delivered code) never reaches the next.
      fs.cpSync(nodeModules, path.join(work, "node_modules"), { recursive: true, verbatimSymlinks: true });
      const hidden = path.join(work, "src", "__hidden__");
      fs.rmSync(hidden, { recursive: true, force: true });
      fs.cpSync(path.join(scenario.dir, "hidden-tests"), hidden, { recursive: true });
      const vitest = path.join(work, "node_modules", "vitest", "vitest.mjs");
        const config = path.join(work, `vitest.hidden.${run.name}.config.mjs`);
        const setupFiles = run.setup ? [`./src/__hidden__/${run.setup}`] : [];
        const include = run.include || ["src/**/*.test.ts", "src/**/*.test.tsx"];
        fs.writeFileSync(
          config,
          // TypeScript sources resolve before JavaScript: a stale build output
          // beside a source (tsc -b emits next to it) must not shadow the source
          // or a mutant.
          `export default { resolve: { extensions: ['.ts', '.tsx', '.mts', '.mjs', '.js', '.jsx', '.json'] }, test: { globals: true, include: ${JSON.stringify(include)}, setupFiles: ${JSON.stringify(setupFiles)} } };\n`,
        );
        const target = run.mutate && path.join(work, run.mutate.target);
        const kept = run.mutate && path.join(work, run.mutate.keepAs);
        if (run.mutate) {
          if (!fs.existsSync(target)) return { name: run.name, expect: run.expect || "pass", ok: false, exit: null, tail: `mutation target missing: ${run.mutate.target}` };
          fs.renameSync(target, kept);
          // `with`: a mutant file from the scenario folder. `replace`: the
          // delivered file itself with one string swapped back.
          if (run.mutate.with) fs.copyFileSync(path.join(scenario.dir, run.mutate.with), target);
          else {
            const before = fs.readFileSync(kept, "utf8");
            const after = before.split(run.mutate.replace.from).join(run.mutate.replace.to);
            // A swap that changes nothing is a limit of the oracle, not a failed
            // delivery: it is reported apart.
            if (after === before) {
              fs.renameSync(kept, target);
              return { name: run.name, expect: run.expect || "pass", ok: false, inapplicable: true, exit: null, tail: `mutation not applicable: "${run.mutate.replace.from}" not found in ${run.mutate.target}` };
            }
            fs.writeFileSync(target, after);
          }
        }
        let r;
        // A fresh folder outside the copied tree: only this call can write the report.
        const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `pelizzai-eval-report-`)), `${run.name}.json`);
        // Every run writes the JSON report: an exit code alone does not show
        // that the tests ran to the end.
        const reporter = ["--reporter=default", "--reporter=json", `--outputFile.json=${report}`];
        try {
          // The agent's code runs here: the same clean environment as the agent.
          r = spawnSync(process.execPath, [vitest, "run", "--config", config, ...reporter], {
            cwd: work,
            encoding: "utf8",
            timeout: 180000,
            env: cleanEnv({ CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" }),
          });
        } finally {
          if (run.mutate) {
            fs.rmSync(target, { force: true });
            fs.renameSync(kept, target);
          }
        }
        const out = `${r.stdout || ""}\n${r.stderr || ""}`;
        // An expected failure counts only as a failed assertion in a test, with no
        // suite-level error: a crash (TypeError, import error) is not a kill.
        // An unhandled error from the runner is never a kill, even beside a
        // failed assertion.
        const infra = /Unhandled (Errors?|Rejection)/i.test(out);
        const ok = run.expect === "fail" ? r.status !== 0 && r.status !== null && !infra && killedByAssertion(report) : r.status === 0 && allPassed(report);
        fs.rmSync(path.dirname(report), { recursive: true, force: true });
        return { name: run.name, expect: run.expect || "pass", ok, exit: r.status, tail: out.trim().split("\n").slice(-12).join("\n") };
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
  return { passed: runs.every((r) => r.ok), runs };
}
