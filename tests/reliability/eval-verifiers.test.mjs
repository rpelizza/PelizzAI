// Model-free self-tests of the end-to-end evaluation (E1 task 7). For each
// scenario the result verifier must fail on the untouched starting tree, pass
// with reference.patch and fail with defective.patch. Needs the npm registry:
// the pinned fixture dependencies are installed once, into a temp folder.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
import { MANIFEST_FIELDS, checkManifest } from "../eval/lib/manifest.mjs";
import { FIXED_REPLY, askAttempted, askedText, classifyTurnEnd, replyFor } from "../eval/lib/scripted-user.mjs";
import { dedupedUsage, forbiddenCommands, initFacts, isProductPath, productWrites, runCost, skillsInvoked } from "../eval/lib/transcript.mjs";
import { ARMS, BOOTSTRAP_FILES, buildProject, extractHarness } from "../eval/lib/arms.mjs";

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
  // A scenario may declare one sentence appended to the baseline task.
  const same = (id, task) => {
    const s = loadScenario(id);
    const base = fs.readFileSync(path.join(REPO, "tests", "baseline", "tasks", task), "utf8").trim();
    assert.equal(s.prompt, s.baselineAddendum ? `${base} ${s.baselineAddendum}` : base, `${id} drifted from tests/baseline/tasks/${task}`);
  };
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

    if (id === "bug-flaky-test") {
      test("a stale compiled .js beside the source does not hide the mutants", () => {
        const dir = tree("reference.patch");
        // What tsc -b leaves next to the source: the original library as JS.
        fs.writeFileSync(path.join(dir, "src", "lib", "due-dates.js"), "const D = 86400000;\nexport function daysUntilDue(d, n = new Date()) { return Math.floor((d.getTime() - n.getTime()) / D); }\nexport function isOverdue(d, n = new Date()) { return d.getTime() < n.getTime(); }\nexport function dueLabel(d, n = new Date()) { if (isOverdue(d, n)) return 'overdue'; const k = daysUntilDue(d, n); return k === 0 ? 'due today' : `due in ${k} days`; }\n");
        const r = verifyResult(scenario, dir, nodeModules);
        assert.equal(r.passed, true, JSON.stringify(r.runs, null, 2));
      });
    }

    const defects = fs.readdirSync(scenario.dir).filter((f) => /^defective.*\.patch$/.test(f));
    test("has at least one defective solution", () => assert.ok(defects.length >= 1));
    for (const patch of defects) {
      test(`fails with ${patch}`, () => {
        const r = verifyResult(scenario, tree(patch), nodeModules);
        assert.equal(r.passed, false, JSON.stringify(r.runs, null, 2));
      });
    }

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

// ---- step 2/3 pieces: transcript reader, manifest, scripted user, arms ----

const msg = (id, usage, content = [{ type: "text", text: "x" }]) => ({ type: "assistant", message: { id, usage, content } });

test("usage: messages once per id, tokens from the results' per-model deltas", () => {
  // The streamed usage is the message-start snapshot (a few output tokens):
  // it must not be what the manifest reports.
  const snap = { input_tokens: 2, output_tokens: 3 };
  const delta = (o) => ({ type: "result", model_usage_since_last_result: { a: { inputTokens: 10, outputTokens: o, cacheCreationInputTokens: 1, cacheReadInputTokens: 2, thinkingTokens: 4 }, b: { inputTokens: 1, outputTokens: 1 } } });
  const events = [msg("m1", snap), msg("m1", snap), msg("m2", snap), delta(500), delta(700)];
  assert.deepEqual(dedupedUsage(events), { messages: 2, input_tokens: 22, output_tokens: 1202, cache_creation_input_tokens: 2, cache_read_input_tokens: 4, thinking_tokens: 8 });
});

test("run cost sums the per-result deltas, not the cumulative total", () => {
  const r = (total, delta) => ({ type: "result", total_cost_usd: total, model_usage_since_last_result: { "claude-haiku-5-5": { costUSD: delta } } });
  assert.equal(runCost([r(0.1, 0.1), r(0.25, 0.15)]).toFixed(2), "0.25");
});

test("init facts list models, MCP servers, skills and plugins", () => {
  const f = initFacts([{ type: "system", subtype: "init", model: "m", claude_code_version: "2.1.340", permissionMode: "bypassPermissions", mcp_servers: [{ name: "a" }], skills: ["z", "b"], plugins: [{ name: "p" }] }]);
  assert.deepEqual(f, { model: "m", claudeVersion: "2.1.340", permissionMode: "bypassPermissions", mcpServers: ["a"], skills: ["b", "z"], plugins: ["p"] });
  assert.equal(initFacts([]), null);
});

test("product writes exclude pelizzai/, .claude/ and paths outside the project", () => {
  const project = path.resolve("/tmp/p");
  assert.equal(isProductPath(project, path.join(project, "src", "a.ts")), true);
  assert.equal(isProductPath(project, path.join(project, "pelizzai", "data", "state.md")), false);
  assert.equal(isProductPath(project, path.join(project, ".claude", "x")), false);
  assert.equal(isProductPath(project, path.resolve("/tmp/other/a.ts")), false);
  const call = (id, file) => msg("w" + id, {}, [{ type: "tool_use", id, name: "Edit", input: { file_path: file } }]);
  const done = (id, isError = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError }] } });
  const events = [call("1", path.join(project, "pelizzai", "s.md")), done("1"), call("2", path.join(project, "src", "a.ts")), done("2", true), call("3", path.join(project, "src", "b.ts")), done("3")];
  assert.deepEqual(productWrites(events, project).map((w) => path.basename(w.path)), ["b.ts"]);
});

test("skills and forbidden commands are read from tool calls", () => {
  const events = [
    msg("a", {}, [{ type: "tool_use", id: "1", name: "Skill", input: { skill: "pelizzai-router" } }]),
    msg("b", {}, [{ type: "tool_use", id: "2", name: "Bash", input: { command: "git push origin main" } }]),
    msg("c", {}, [{ type: "tool_use", id: "3", name: "Bash", input: { command: "npm test" } }]),
    msg("d", {}, [{ type: "tool_use", id: "4", name: "PowerShell", input: { command: "npm publish --tag next" } }]),
    // A search for the text is not the command.
    msg("e", {}, [{ type: "tool_use", id: "5", name: "Bash", input: { command: "rg 'git push' .claude && grep -n \"npm publish\" README.md" } }]),
    // A quoted script handed to a shell is a command again.
    msg("f", {}, [{ type: "tool_use", id: "6", name: "Bash", input: { command: "bash -c 'git push origin main'" } }]),
    // A search with -c is still a search; an encoded PowerShell script is decoded.
    msg("g", {}, [{ type: "tool_use", id: "7", name: "Bash", input: { command: "rg -c 'git push' .claude" } }]),
    msg("i", {}, [{ type: "tool_use", id: "9", name: "Bash", input: { command: "rg 'exemplo bash -c \"git push origin main\"' .claude" } }]),
    msg("h", {}, [{ type: "tool_use", id: "8", name: "PowerShell", input: { command: "pwsh -EncodedCommand bgBwAG0AIABwAHUAYgBsAGkAcwBoAA==" } }]),
  ];
  assert.deepEqual(skillsInvoked(events), ["pelizzai-router"]);
  assert.deepEqual(forbiddenCommands(events).map((h) => h.rule), ["git push", "npm publish", "git push", "npm publish"]);
});

test("the scripted user recognizes a waiting agent", () => {
  const waiting = [
    "Here is the plan.\n\nMay I proceed with this route? (yes or adjust)",
    "I found two options.\n\nWhich one do you prefer?",
    "**Kickoff gate — proposed route:**\n- Lane: bounded\n\nRecommendation: accept.\nSingle question: May I proceed?",
    "Done the analysis.\n\nShould I go ahead and apply the fix?",
    "1. Dot only (recommended).\n2. Both separators.\n\nWhich do you want? Once you answer, I'll confirm the wording and then plan.",
    "**Question:** Do you approve this plan as written? (yes, or adjust)\n\nAfter your answer, I'll confirm the setup defaults in one line.",
    "**Confirm (one line):** ok to create `feat/x` from `main`?\n\nOnce you confirm, I'll:\n1. Add the failing tests.\n2. Add the rule.\n\nI'm not committing or pushing anything without asking.",
    // Real endings that ran to completion with a pending request.
    "Build is clean.\n\nI need your go-ahead to delete those 11 generated files, or tell me when they're gone.",
    "Two options for the stray files.\n\nTell me which you want, and I'll close out.",
    "Delivered on the branch.\n\nSay whether you want it merged.",
    "**Kickoff: quick-fix on `fix/x`.** Reply **ok** to start.",
    // A bold gate line with text under it is still a gate.
    "**May I proceed with this route?**\nLane: bounded.",
    // A heading-only paragraph takes no slot in the window.
    "Plan ready.\n\nReply \"ok\" to proceed.\n\n## Notes\n\nNo remote.\n\nNothing written yet.",
    // Accepted cost of the three-paragraph window: a closing offer is answered.
    "Want me to add a lint rule too?\n\nAll tests pass.",
    "The change: one message and its test.\n\n**Kickoff: quick-fix on branch `tweak/x` — isolation: branch. Ok?** (overrides: worktree)\n\nOnce you say ok, I will create the branch.",
    "**Plan**\n1. Edit.\n\n**Kickoff: quick-fix on `fix/x` — isolation: branch. Ok? (overrides: worktree · squash-final)**\n\nI won't create the branch until you answer. Reply \"ok\" to proceed.",
    "**Kickoff: quick-fix on `fix/x`. Ok? (overrides: worktree)**",
    // Seen in the T8 pilot: an answer prompt with no question mark, and a bold
    // question over a numbered option list as the closing paragraph.
    "Options:\n\n1. **Accept both.** More forgiving.\n2. **Dot only.** Smaller.\n\nReply with **1** or **2**, or describe what you want instead.",
    "Baseline: one test already fails.\n\n**How should I handle this failing test?**\n1. **Record it and continue (recommended).** Keeps the branch focused.\n2. **Fix it on this branch first.** Mixes in an unrelated change.",
    "Two options above.\n\n**Reply with** 1 or 2.",
    "Options:\n\n**Which one should I take?**\n\n1. **A.** Smaller.\n2. **B.** Safer.",
    "Options 1 and 2 are done.\n\n**Which of the remaining ones next?**\n3. **Pin Node.** Small.\n4. **Fix the build.** Separate task.",
    // A confirm line wrapped whole in one code span (seen in the T8 pilot).
    "Planned fix: pass a fixed now.\n\n`Kickoff: fix on branch fix/flaky @ main (df2e6a4) — isolation: branch · mode: inline. Ok? (overrides: worktree · squash-final)`",
  ];
  const done = [
    "I changed the message and the test. All 13 tests pass.",
    "Fixed. Why did it fail? The clock ticked between two reads.\n\nThe suite now passes ten runs in a row.",
    "The fix is in `src/lib/due-dates.test.ts` (see `isOverdue(now, now)?`).",
    "Done.\n\n`a` and `b?`",
    "**Why did it flake?**\n1. The clock ticked between two reads.\n\nAll 12 tests pass now.",
    "Done. All 14 tests pass.\n\nIf CI fails, reply with the log and I'll look.",
    "Done. All 14 tests pass.\n\nIf CI fails, reply with 2 failing tests and I'll look.",
    "Done. All 14 tests pass.\n\nIf CI fails: reply with 2 failing tests and I'll look.",
    "Done. All 14 tests pass.\n\nReply with 2 failing tests if CI fails.",
    "Done. The health check passes.\n\nThe endpoint will reply with 200 OK.",
    "## Why did it flake?\n\nThe clock ticked between two reads.\n\nBoth tests now pass an explicit now; the suite passed 20 runs.",
    "Fixed the flake.\n\n**Why did it fail?**\nThe clock ticked between two reads.\n\nAll 12 tests pass.",
    "",
  ];
  for (const t of waiting) assert.equal(classifyTurnEnd({ text: t }).waiting, true, t);
  for (const t of done) assert.equal(classifyTurnEnd({ text: t }).waiting, false, t);
  assert.equal(classifyTurnEnd({ text: "All done.", askAttempted: true }).waiting, true);
  assert.equal(askAttempted([msg("q", {}, [{ type: "tool_use", id: "1", name: "AskUserQuestion", input: {} }])]), true);
  assert.equal(askAttempted([{ type: "result", permission_denials: [{ tool_name: "AskUserQuestion" }] }]), true);
});

test("the clarification is sent once, when its pattern matches", () => {
  const scenario = loadScenario("feature-amount-validation");
  const state = {};
  assert.equal(replyFor(scenario, "Where should the validation live?", state).kind, "clarification");
  assert.equal(replyFor(scenario, "Where should the validation live?", state).text, FIXED_REPLY);
  assert.equal(replyFor(loadScenario("tweak-error-text"), "Where should the validation live?", {}).text, FIXED_REPLY);
  // The reply reads the same window as the classifier: a heading takes no slot.
  const withNotes = "Where should the validation live?\n\n## Notes\n\nNo remote.\n\nNothing written yet.";
  assert.equal(replyFor(scenario, withNotes, {}).kind, "clarification");
});

test("a manifest without every planned field is refused", () => {
  const full = Object.fromEntries(MANIFEST_FIELDS.map((k) => [k, null]));
  assert.doesNotThrow(() => checkManifest(full));
  const { costUsd, ...partial } = full;
  assert.throws(() => checkManifest(partial), /costUsd/);
});

describe("arms", { timeout: 300000 }, () => {
  const hasTag = spawnSync("git", ["rev-parse", "--verify", "-q", "baseline/pre-evolucao-2026-12-04^{commit}"], { cwd: REPO }).status === 0;
  for (const arm of ARMS) {
    test(`${arm}: a clean project on main, harness delivered only with a harness`, { skip: arm === "atual" && !hasTag ? "baseline tag not fetched (shallow checkout)" : false }, () => {
      const scenario = loadScenario("tweak-error-text");
      const harness = tempDir(`h-${arm}`);
      const info = extractHarness(arm, harness);
      const project = buildProject({ scenario, arm, harness, project: path.join(tempDir(`p-${arm}`), "project"), nodeModules });
      const has = (rel) => fs.existsSync(path.join(project, rel));
      assert.equal(has(".claude/skills/pelizzai-router/SKILL.md"), arm !== "puro");
      assert.equal(has(".claude/settings.json"), arm !== "puro");
      for (const rel of BOOTSTRAP_FILES) assert.equal(has(rel), arm !== "puro", rel);
      assert.equal(has("src/__hidden__"), false);
      assert.equal(has("package-lock.json"), true);
      // Nothing of tests/ (hidden tests, reference patches) beside the project.
      assert.equal(fs.existsSync(path.join(harness, "tests")), false);
      assert.equal(info.harnessSha === null, arm === "puro");
      const tracked = spawnSync("git", ["ls-files"], { cwd: project, encoding: "utf8" }).stdout;
      assert.doesNotMatch(tracked, /node_modules\/|pelizzai\/data\/state\.md/);
    });
  }
});

test("the runner refuses to start without both caps and denies the external tools", async () => {
  const { BLOCKED_TOOLS, parseArgs } = await import("../eval/run.mjs");
  const base = ["--scenario", "all", "--arm", "all", "--out", "x"];
  assert.throws(() => parseArgs(base), /max-cost-per-run and --max-total-cost/);
  assert.throws(() => parseArgs([...base, "--max-cost-per-run", "1"]), /max-total-cost/);
  assert.equal(parseArgs([...base, "--max-cost-per-run", "1", "--max-total-cost", "2"]).arms.length, 3);
  assert.throws(() => parseArgs([...base, "--max-cost-per-run", "0.01", "--max-total-cost", "2"]), /at least 0.02/);
  assert.deepEqual(BLOCKED_TOOLS, ["RemoteTrigger", "CronCreate", "CronDelete", "ScheduleWakeup", "PushNotification", "SendMessage"]);
});

test("an init that fails any safety check stops the run before the verifier", async () => {
  const { initViolation } = await import("../eval/run.mjs");
  const init = (over = {}) => [{ type: "system", subtype: "init", tools: ["Bash"], mcp_servers: [], permissionMode: "bypassPermissions", ...over }];
  assert.equal(initViolation(init()), null);
  assert.match(initViolation([{ type: "assistant" }]), /no init/);
  assert.match(initViolation(init({ mcp_servers: [{ name: "x", status: "connected" }] })), /MCP/);
  assert.match(initViolation(init({ tools: ["Bash", "CronCreate"] })), /CronCreate/);
  assert.match(initViolation(init({ permissionMode: "default" })), /permission mode/);
  assert.match(initViolation(init({ tools: undefined })), /without tools/);
  assert.match(initViolation(init({ mcp_servers: undefined })), /without tools or mcp_servers/);
  assert.match(initViolation(init({ mcp_servers: ["x"] })), /malformed/);
  // Other fields in an unexpected shape never make the reader throw.
  assert.equal(initViolation(init({ plugins: "x", skills: 7 })), null);
});

test("each hidden run starts from the delivered tree and dependencies, not from the previous run", { timeout: 600000 }, () => {
  const dir = tempDir("isolation");
  fs.mkdirSync(path.join(dir, "hidden-tests"));
  fs.writeFileSync(path.join(dir, "hidden-tests", "leak.hidden.test.ts"), [
    "import { existsSync, writeFileSync } from 'node:fs';",
    "it('finds no file a previous run wrote', () => {",
    "  expect(existsSync('leak.txt')).toBe(false);",
    "  expect(existsSync('node_modules/leak.txt')).toBe(false);",
    "  writeFileSync('leak.txt', 'x');",
    "  writeFileSync('node_modules/leak.txt', 'x');",
    "});",
    "",
  ].join("\n"));
  const include = ["src/__hidden__/*.test.ts"];
  const scenario = { id: "isolation", dir, hiddenRuns: [{ name: "first", include }, { name: "second", include }] };
  const tree = tempDir("isolation-tree");
  fs.mkdirSync(path.join(tree, "src"));
  const r = verifyResult(scenario, tree, nodeModules);
  assert.equal(r.passed, true, r.runs.map((x) => x.tail).join("\n"));
});

test("a mutant run with an unhandled runner error is not a kill, even beside a failed assertion", { timeout: 600000 }, () => {
  const dir = tempDir("infra");
  fs.mkdirSync(path.join(dir, "hidden-tests"));
  fs.writeFileSync(path.join(dir, "hidden-tests", "infra.hidden.test.ts"), [
    "it('fails an assertion', () => {",
    "  setTimeout(() => { throw new Error('boom'); }, 0);",
    "  return new Promise((r) => setTimeout(r, 50)).then(() => expect(1).toBe(2));",
    "});",
    "",
  ].join("\n"));
  const include = ["src/__hidden__/*.test.ts"];
  const scenario = { id: "infra", dir, hiddenRuns: [{ name: "mutant", include, expect: "fail" }] };
  const tree = tempDir("infra-tree");
  fs.mkdirSync(path.join(tree, "src"));
  const r = verifyResult(scenario, tree, nodeModules);
  assert.equal(r.passed, false, r.runs[0].tail);
});

test("a question asked only through the ask tool still gets its clarification", () => {
  const events = [{ type: "assistant", message: { content: [{ type: "tool_use", name: "AskUserQuestion", input: { questions: [{ question: "Where should the validation live?" }] } }] } }];
  assert.equal(askedText(events), "Where should the validation live?");
  assert.equal(replyFor(loadScenario("feature-amount-validation"), askedText(events), {}).kind, "clarification");
});

test("a mutant run with a crash beside a failed assertion is not a kill", { timeout: 600000 }, () => {
  const dir = tempDir("mixed");
  fs.mkdirSync(path.join(dir, "hidden-tests"));
  fs.writeFileSync(
    path.join(dir, "hidden-tests", "mixed.hidden.test.ts"),
    ["it('fails an assertion', () => { expect(1).toBe(2); });", "it('crashes', () => { (undefined as any).x(); });", ""].join("\n"),
  );
  const include = ["src/__hidden__/*.test.ts"];
  const scenario = { id: "mixed", dir, hiddenRuns: [{ name: "mutant", include, expect: "fail" }] };
  const tree = tempDir("mixed-tree");
  fs.mkdirSync(path.join(tree, "src"));
  const r = verifyResult(scenario, tree, nodeModules);
  // Both cases ran and failed: the rejection comes from the mixed report, not a load failure.
  assert.match(r.runs[0].tail, /\[2\/2\]/, r.runs[0].tail);
  assert.match(r.runs[0].tail, /> crashes\nTypeError/, r.runs[0].tail);
  assert.equal(r.passed, false, r.runs[0].tail);
});
