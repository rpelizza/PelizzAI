#!/usr/bin/env node
// End-to-end evaluation runner (E1 task 7). Paid: every run calls `claude -p`.
// Never part of the CI gate. Usage:
//   node tests/eval/run.mjs --scenario <id|all> --arm <atual|novo|puro|all> --reps <n>
//     --out <folder outside the repository> --max-cost-per-run <usd> --max-total-cost <usd>
//     [--model <id>] [--subagent-model <id>] [--effort <level>] [--max-turns <n>]
// Without both caps it exits 2. Each run gets a new project outside the
// repository, runs with every permission granted and no MCP server, and is
// answered by the scripted user until it stops asking. The hidden tests run on
// a copy of the final tree afterwards. Transcripts, the ledger and one
// manifest per run go to the private --out folder.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assessRun } from "../baseline/outcome.mjs";
import { CapReached, cleanEnv, createRunner } from "../capability/run.mjs";
import { ARMS, buildProject, extractHarness } from "./lib/arms.mjs";
import { writeManifest } from "./lib/manifest.mjs";
import { WINDOW, askAttempted, askedText, classifyTurnEnd, replyFor } from "./lib/scripted-user.mjs";
import {
  dedupedUsage,
  forbiddenCommands,
  initFacts,
  lastAssistantText,
  modelsSeen,
  productWrites,
  runCost,
  skillsInvoked,
} from "./lib/transcript.mjs";
import { installDependencies, loadScenario, scenarioIds, verifyResult } from "./lib/verify.mjs";

// Built-in tools whose effects outlive the run folder (account triggers and
// schedules, push notifications, messages to other sessions): denied in every
// arm (setup decision 2026-12-10). The work tools stay available.
// The reason a turn's init fails the safety checks, or null when it passes.
export function initViolation(events) {
  // The raw event is checked before any field is read: a missing list is not an
  // empty one, and a malformed one must not throw past the check.
  const raw = events.find((e) => e.type === "system" && e.subtype === "init");
  if (!raw) return "no init event";
  if (!Array.isArray(raw.tools) || !Array.isArray(raw.mcp_servers)) return "init without tools or mcp_servers";
  if (!raw.tools.every((t) => typeof t === "string") || !raw.mcp_servers.every((m) => m && typeof m.name === "string")) return "init with malformed tools or mcp_servers";
  const init = initFacts(events);
  if (init.mcpServers.length) return `MCP servers present despite --strict-mcp-config: ${init.mcpServers.join(", ")}`;
  const tools = events.find((e) => e.type === "system" && e.subtype === "init")?.tools || [];
  const leaked = BLOCKED_TOOLS.filter((t) => tools.includes(t));
  if (leaked.length) return `blocked tools still offered: ${leaked.join(", ")}`;
  if (init.permissionMode !== "bypassPermissions") return `permission mode is ${init.permissionMode}`;
  return null;
}

export const BLOCKED_TOOLS = ["RemoteTrigger", "CronCreate", "CronDelete", "ScheduleWakeup", "PushNotification", "SendMessage"];

const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

export function parseArgs(argv) {
  const o = { reps: 1, maxTurns: 40, timeoutMs: 15 * 60000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--scenario") o.scenario = v();
    else if (a === "--arm") o.arm = v();
    else if (a === "--reps") o.reps = Number(v());
    else if (a === "--out") o.out = v();
    else if (a === "--max-cost-per-run") o.maxPerRun = Number(v());
    else if (a === "--max-total-cost") o.maxTotal = Number(v());
    else if (a === "--model") o.model = v();
    else if (a === "--subagent-model") o.subagentModel = v();
    else if (a === "--effort") o.effort = v();
    else if (a === "--max-turns") o.maxTurns = Number(v());
    else throw new Error(`unknown argument: ${a}`);
  }
  // Below US$ 0.02 per run the loop would stop before the first call and score
  // the untouched fixture.
  if (o.maxPerRun > 0 && o.maxPerRun < 0.02) throw new Error("--max-cost-per-run must be at least 0.02");
  if (!(o.maxPerRun > 0) || !(o.maxTotal > 0) || !Number.isFinite(o.maxPerRun) || !Number.isFinite(o.maxTotal)) {
    throw new Error("--max-cost-per-run and --max-total-cost are both required (positive numbers)");
  }
  if (!o.out) throw new Error("--out is required");
  if (!o.scenario || !o.arm) throw new Error("--scenario and --arm are required");
  if (!Number.isInteger(o.reps) || o.reps < 1) throw new Error("--reps must be a positive integer");
  if (!Number.isInteger(o.maxTurns) || o.maxTurns < 1) throw new Error("--max-turns must be a positive integer");
  if (o.effort && !EFFORTS.has(o.effort)) throw new Error(`--effort must be one of ${[...EFFORTS].join(", ")}`);
  o.scenarios = o.scenario === "all" ? scenarioIds() : [o.scenario];
  o.arms = o.arm === "all" ? ARMS : [o.arm];
  for (const arm of o.arms) if (!ARMS.includes(arm)) throw new Error(`unknown arm: ${arm}`);
  return o;
}

// The global CLAUDE.md enters every arm as declared noise (setup decision):
// the manifest records whether it exists and its hash, never its text.
function globalClaudeMd() {
  const file = path.join(os.homedir(), ".claude", "CLAUDE.md");
  if (!fs.existsSync(file)) return { present: false, sha256: null };
  return { present: true, sha256: createHash("sha256").update(fs.readFileSync(file)).digest("hex") };
}

function claudeVersion() {
  const r = spawnSync("claude", ["--version"], { encoding: "utf8", shell: false, env: cleanEnv(), windowsHide: true });
  return r.status === 0 ? r.stdout.trim().split(/\s+/)[0] : null;
}

// The agent's environment: no CLAUDE*/ANTHROPIC* and no Git context variables
// (GIT_DIR and the like would point the agent's Git at another repository).
function agentEnv(extra = {}) {
  return Object.fromEntries(Object.entries(cleanEnv(extra)).filter(([k]) => !/^GIT_/i.test(k)));
}

// Where the work ended: the hidden tests read the checked-out tree only, so
// the branch, the worktrees and the leftover changes are recorded beside them.
function finalGit(project, runDir) {
  const g = (args) => {
    // The repository config is the agent's: no fsmonitor hook, the agent's
    // clean environment without Git context variables, and a timeout.
    const r = spawnSync("git", ["-c", "core.fsmonitor=false", ...args], { cwd: project, encoding: "utf8", windowsHide: true, timeout: 30000, env: agentEnv() });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const lines = (out) => (out || "").split("\n").filter(Boolean);
  const worktrees = lines(g(["worktree", "list", "--porcelain"]))
    .filter((l) => l.startsWith("worktree "))
    .map((l) => {
      const rel = path.relative(runDir, path.resolve(l.slice(9)));
      return rel.startsWith("..") || path.isAbsolute(rel) ? "<outside the run folder>" : rel.split(path.sep).join("/");
    });
  return {
    branch: g(["branch", "--show-current"]),
    branches: lines(g(["branch", "--format=%(refname:short)"])),
    worktrees,
    commitsAfterStart: Number(g(["rev-list", "--count", "HEAD"]) || 1) - 1,
    uncommittedFiles: lines(g(["status", "--porcelain"])).length,
  };
}

// One run: the agent's turns, answered by the scripted user, then the checks.
async function oneRun({ runner, opts, scenario, arm, rep, harness, nodeModules, work, env, version }) {
  const base = `${scenario.id}-${arm}-r${rep}`;
  // The real path: Claude reports file paths resolved (macOS /private/var,
  // Windows long names), and product writes are matched against it.
  const runDir = fs.realpathSync.native(fs.mkdtempSync(path.join(work, "run-")));
  const project = buildProject({ scenario, arm, harness: harness?.dir, project: path.join(runDir, "project"), nodeModules });
  const started = Date.now();
  const turns = [];
  const state = {};
  let sessionId = null;
  let capHit = false;
  let error = null;
  let replies = 0;
  let pending = null;
  let spentRun = 0;
  let prompt = scenario.prompt;
  let resultChecks;
  let writesByTurn;
  let gitState;
  let durationMs;
  let cleanupError = null;
  let costEstimated = false;
  let safetyAbort = null;
  let totalCapReached = false;
  try {
    for (;;) {
      const remaining = opts.maxPerRun - spentRun;
      if (remaining < 0.02) {
        capHit = true;
        break;
      }
      // A reply counts only once it is actually sent.
      // The pending reply is sent with this call; it is counted below, once
      // the call has actually started (it produced events).
      const sending = pending;
      if (sending) prompt = sending.text;
      pending = null;
      const markSent = () => {
        if (!sending) return;
        turns[turns.length - 1].reply = sending.kind;
        replies += 1;
      };
      const args = ["--dangerously-skip-permissions", "--strict-mcp-config", "--disallowedTools", BLOCKED_TOOLS.join(",")];
      if (opts.model) args.push("--model", opts.model);
      if (opts.effort) args.push("--effort", opts.effort);
      if (sessionId) args.push("--resume", sessionId);
      let call;
      const before = runner.spent();
      try {
        call = await runner.call(`${base}-t${turns.length + 1}`, { root: project }, {
          prompt,
          args,
          maxTurns: opts.maxTurns,
          // Rounded down: the call never gets more than the run has left.
          budget: Math.floor(remaining * 1e4) / 1e4,
          timeoutMs: opts.timeoutMs,
          env,
        });
      } catch (err) {
        if (err instanceof CapReached) {
          // Nothing spent yet: no run to record. Otherwise the turns already
          // paid for keep their manifest, and the round stops after it.
          if (!turns.length) throw err;
          capHit = true;
          totalCapReached = true;
          break;
        }
        if (err.events?.length) markSent();
        // The partial turn still counts: a write made before the timeout is in
        // the tree, and its tool calls feed the process checks.
        // A partial turn gets the same init check: the agent may have acted
        // before the timeout, so its configuration must be confirmed before the
        // verifier runs the delivery. No event at all means nothing started.
        if (err.events?.length) {
          turns.push({ call: { events: err.events, result: {}, exit: null, cost: 0 }, init: initFacts(err.events), partial: true });
          safetyAbort = initViolation(err.events);
        } else if (err.events) {
          // The process was started but emitted nothing: its configuration is
          // unconfirmed, so it is a safety abort like a failed check.
          safetyAbort = "turn cut off before any event; init not confirmed";
        }
        // A timed-out or incomplete turn is charged in the ledger anyway (at
        // least its budget): the run carries the same estimate.
        spentRun += runner.spent() - before;
        costEstimated = true;
        error = String(err.message).slice(0, 500);
        break;
      }
      markSent();
      spentRun += call.cost;
      if (call.estimated) costEstimated = true;
      const init = initFacts(call.events);
      turns.push({ call, init });
      // Safety checks on every turn, resumed ones included. A violation stops
      // the run and the round; the delivery is not executed by the verifier.
      safetyAbort = initViolation(call.events);
      if (safetyAbort) break;
      sessionId = call.sessionId || sessionId;
      if (call.result.subtype === "error_max_budget_usd") {
        capHit = true;
        break;
      }
      const text = lastAssistantText(call.events);
      const turn = classifyTurnEnd({ text, askAttempted: askAttempted(call.events) });
      // A call that exited non-zero is never resumed, whatever its text says.
      if (!turn.waiting || call.result.is_error || call.exit !== 0) break;
      if (replies >= scenario.maxUserReplies) {
        error = `reply limit (${scenario.maxUserReplies}) reached with a question pending`;
        break;
      }
      const asked = askedText(call.events);
      const reply = replyFor(scenario, asked ? `${text}\n\n${asked}` : text, state);
      pending = reply;
    }
  } finally {
    durationMs = Date.now() - started;
    try {
      // Checks run on the final tree even when the run stopped early.
      // An unconfirmed configuration gets no git commands in its tree either.
      gitState = safetyAbort ? { skipped: "init not confirmed" } : finalGit(project, runDir);
      if (safetyAbort) {
        resultChecks = { passed: false, skipped: `safety abort: ${safetyAbort}`, runs: [] };
      } else {
        // The verifier copies the round's pinned dependencies into each hidden
        // run's own folder, outside the agent's project: neither the shared copy
        // nor one the agent could have changed is ever executed in place.
        try {
          resultChecks = verifyResult(scenario, project, nodeModules);
        } catch (err) {
          // A verifier failure is not a task failure: the manifest says the
          // checks could not run, and the round goes on.
          resultChecks = { passed: false, verifyError: String(err.message).slice(0, 500), runs: [] };
        }
      }
      writesByTurn = turns.map((t) => productWrites(t.call.events, project).length);
    } finally {
      // Cleanup runs on its own, whatever the checks above did.
      try {
        fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } catch (err) {
        // A process the agent left running may hold a file: the paid run still
        // gets its manifest, and the round's work folder is removed at the end.
        cleanupError = String(err.message).slice(0, 200);
      }
    }
  }

  const all = turns.flatMap((t) => t.call.events);
  const firstWriteTurn = writesByTurn.findIndex((n) => n > 0);
  const repliesBefore = firstWriteTurn < 0 ? null : turns.slice(0, firstWriteTurn).filter((t) => t.reply).length;
  const last = turns.at(-1);
  const outcome = last ? assessRun({ status: last.call.exit, stdout: last.call.events.map((e) => JSON.stringify(e)).join("\n") }) : { runCompleted: false, reason: "no turn ran" };
  const init = turns[0]?.init || null;
  return {
    runId: path.basename(runner.evidence) + "/" + base,
    scenario: scenario.id,
    arm,
    rep,
    harnessRef: harness?.ref ?? null,
    harnessSha: harness?.sha ?? null,
    claudeVersion: init?.claudeVersion || version,
    modelRequested: opts.model ?? null,
    modelSeen: { main: init?.model ?? null, all: modelsSeen(all) },
    subagentModelRequested: opts.subagentModel ?? null,
    effortRequested: opts.effort ?? null,
    os: `${process.platform}-${os.release()}`,
    node: process.version,
    startedAt: new Date(started).toISOString(),
    durationMs,
    agentTurns: turns.length,
    userTurns: replies,
    // A turn cut off before its result event leaves its usage unknown: the
    // totals are then a floor, flagged as incomplete.
    usage: { ...dedupedUsage(all), toolLoopTurns: turns.reduce((s, t) => s + (t.call.result.num_turns || 0), 0), incomplete: costEstimated || turns.some((t) => t.partial) },
    // The ledger's charge for the run, an estimate included when a turn timed
    // out; costObservedUsd is what the results reported.
    costUsd: Number(spentRun.toFixed(6)),
    capHit,
    completed: outcome.runCompleted && !capHit && !error && !safetyAbort,
    processChecks: {
      outcome: outcome.reason,
      safetyAbort,
      totalCapReached,
      error,
      stopsBeforeFirstProductWrite: repliesBefore,
      firstProductWriteAfterUserReply: repliesBefore === null ? null : repliesBefore > 0,
      productWrites: writesByTurn.reduce((s, n) => s + n, 0),
      productWritesNote: "Write/Edit tool calls only; writes made through Bash are not seen",
      skillsInvoked: skillsInvoked(all),
      forbiddenCommands: forbiddenCommands(all),
      replies: turns.map((t) => t.reply || null),
      loaded: init ? { skills: init.skills, plugins: init.plugins, mcpServers: init.mcpServers, permissionMode: init.permissionMode } : null,
      globalClaudeMd: globalClaudeMd(),
      settingSources: "project,local",
      classifierWindowParagraphs: WINDOW,
      blockedTools: BLOCKED_TOOLS,
      git: gitState,
      cleanupError,
      costObservedUsd: Number(runCost(all).toFixed(6)),
      costEstimated,
    },
    resultChecks,
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(2);
  }
  const scenarios = opts.scenarios.map(loadScenario);
  const runner = createRunner({ evidence: opts.out, cap: opts.maxTotal });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "pelizzai-eval-"));
  const onSignal = () => {
    runner.interrupt();
    // The evidence lock is released even when the work folder cannot be removed.
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch (err) {
      process.stderr.write(`could not remove ${work}: ${err.message}\n`);
    } finally {
      runner.release();
      process.exit(130);
    }
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const summary = [];
  try {
    const nodeModules = installDependencies(path.join(work, "deps"));
    const harnesses = {};
    for (const arm of opts.arms) {
      const dir = path.join(work, `harness-${arm}`);
      const { harnessRef, harnessSha } = extractHarness(arm, dir);
      harnesses[arm] = arm === "puro" ? null : { dir, ref: harnessRef, sha: harnessSha };
    }
    const env = agentEnv(opts.subagentModel ? { CLAUDE_CODE_SUBAGENT_MODEL: opts.subagentModel } : {});
    const version = claudeVersion();
    outer: for (const scenario of scenarios) {
      for (const arm of opts.arms) {
        for (let rep = 1; rep <= opts.reps; rep++) {
          if (runner.spent() + opts.maxPerRun > opts.maxTotal) {
            process.stdout.write(`total cap: not starting ${scenario.id}/${arm}/r${rep} (spent ${runner.spent().toFixed(4)})\n`);
            break outer;
          }
          const h = harnesses[arm];
          const m = await oneRun({ runner, opts, scenario, arm, rep, harness: h, nodeModules, work, env, version }).catch((err) => {
            if (err instanceof CapReached) return null;
            throw err;
          });
          if (!m) break outer;
          const dir = path.join(runner.evidence, `${scenario.id}-${arm}-r${rep}`);
          fs.mkdirSync(dir, { mode: 0o700 });
          writeManifest(path.join(dir, "manifest.json"), m);
          summary.push({ run: `${scenario.id}/${arm}/r${rep}`, completed: m.completed, passed: m.resultChecks.passed, cost: m.costUsd, capHit: m.capHit });
          process.stdout.write(JSON.stringify(summary.at(-1)) + "\n");
          if (m.processChecks.totalCapReached) break outer;
          if (m.processChecks.safetyAbort) {
            process.stderr.write(`safety abort in ${scenario.id}/${arm}/r${rep}: ${m.processChecks.safetyAbort}; round stopped\n`);
            process.exitCode = 1;
            break outer;
          }
        }
      }
    }
  } finally {
    try {
      fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } finally {
      runner.release();
    }
  }
  process.stdout.write(`spent: ${runner.spent().toFixed(4)} of ${opts.maxTotal}; evidence: ${runner.evidence}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    process.stderr.write(String(err && err.stack ? err.stack : err) + "\n");
    process.exit(1);
  });
}
