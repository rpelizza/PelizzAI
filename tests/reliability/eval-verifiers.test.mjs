// Model-free self-tests of the end-to-end evaluation (E1 task 7). For each
// scenario the result verifier must fail on the untouched starting tree, pass
// with reference.patch and fail with defective.patch. Needs the npm registry:
// the pinned fixture dependencies are installed once, into a temp folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import {
  REPO,
  applyPatch,
  installDependencies,
  loadScenario,
  scenarioIds,
  verifyResult,
  writeStartingTree,
} from "../eval/lib/verify.mjs";

let deps;
let nodeModules;
const temps = [];
const tempDir = (tag) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `pelizzai-eval-${tag}-`));
  temps.push(d);
  return d;
};

before(() => {
  deps = tempDir("deps");
  nodeModules = installDependencies(deps);
});
after(() => {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
});

test("the three planned scenarios exist", () => {
  assert.deepEqual(scenarioIds(), ["bug-flaky-test", "feature-amount-validation", "tweak-error-text"]);
});

test("reused requests stay word for word the baseline tasks", () => {
  const same = (id, task) =>
    assert.equal(
      loadScenario(id).prompt,
      fs.readFileSync(path.join(REPO, "tests", "baseline", "tasks", task), "utf8").trim(),
      `${id} drifted from tests/baseline/tasks/${task}`,
    );
  same("bug-flaky-test", "find-the-flake.txt");
  same("feature-amount-validation", "add-validation.txt");
});

for (const id of ["bug-flaky-test", "feature-amount-validation", "tweak-error-text"]) {
  describe(`result verifier: ${id}`, { timeout: 600000 }, () => {
    const scenario = loadScenario(id);
    const tree = (patch) => {
      const dir = tempDir(id);
      writeStartingTree(scenario, dir);
      if (patch) applyPatch(dir, path.join(scenario.dir, patch));
      return dir;
    };

    test("fails on the untouched starting tree", () => {
      const r = verifyResult(scenario, tree(null), nodeModules);
      assert.equal(r.passed, false, JSON.stringify(r.runs, null, 2));
    });

    test("passes with the reference solution", () => {
      const r = verifyResult(scenario, tree("reference.patch"), nodeModules);
      assert.equal(r.passed, true, JSON.stringify(r.runs, null, 2));
    });

    test("fails with the defective solution", () => {
      const r = verifyResult(scenario, tree("defective.patch"), nodeModules);
      assert.equal(r.passed, false, JSON.stringify(r.runs, null, 2));
    });

    test("hidden tests never ship inside the starting tree", () => {
      const dir = tree(null);
      assert.equal(fs.existsSync(path.join(dir, "src", "__hidden__")), false);
      for (const name of fs.readdirSync(path.join(scenario.dir, "hidden-tests"))) {
        const found = fs.readdirSync(dir, { recursive: true }).some((f) => path.basename(String(f)) === name);
        assert.equal(found, false, `${name} reached the agent's tree`);
      }
    });
  });
}

test("the shared node_modules survives a verification", () => {
  assert.equal(fs.existsSync(path.join(nodeModules, "vitest", "vitest.mjs")), true);
});
