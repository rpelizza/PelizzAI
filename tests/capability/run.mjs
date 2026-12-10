#!/usr/bin/env node
// Capability probes for the installed Claude Code (E1 task 5). Paid: every
// probe calls `claude -p`. Not part of the gate. Usage:
//   node tests/capability/run.mjs --evidence <dir> [--cap 5] [--only 1,2]
// Raw output (stream, hook payloads, transcripts) goes to the evidence dir,
// which must stay out of Git: it names the user's plugins/paths. Inside the
// repository it is refused unless Git ignores it.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");

export const RECORDED_EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "SubagentStart",
  "SubagentStop",
  "Stop",
];
const TOOL_EVENTS = new Set(["PreToolUse", "PostToolUse"]);

export class CapReached extends Error {}

export function token(prefix) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

// Hook recorder written into each throwaway project. It saves the payload and,
// when .probe/hooks.json asks, answers with additionalContext or a rewrite of
// the subagent tool input.
const RECORDER = `import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const event = process.argv[2];
const dir = path.dirname(fileURLToPath(import.meta.url));
let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); } catch { payload = { unparsed: raw }; }
  const spec = JSON.parse(fs.readFileSync(path.join(dir, "hooks.json"), "utf8"));
  const rule = spec[event] || {};
  const where = payload.agent_id ? "sub" : "main";
  let out = null;
  let emitted = null;
  if (rule.contextPrefix) {
    emitted = rule.contextPrefix + "-" + event + "-" + where + "-" + spec.nonce;
    out = { hookSpecificOutput: { hookEventName: event, additionalContext: emitted } };
  }
  if (rule.rewriteSubagent && /^(Agent|Task)$/.test(payload.tool_name || "")) {
    const input = { ...(payload.tool_input || {}) };
    input.prompt = String(input.prompt || "") + "\\n\\n" + rule.rewriteSubagent;
    emitted = rule.rewriteSubagent;
    out = { hookSpecificOutput: { hookEventName: event, permissionDecision: "allow", updatedInput: input } };
  }
  const name = Date.now() + "-" + process.hrtime.bigint() + "-" + event + ".json";
  fs.writeFileSync(path.join(dir, "log", name), JSON.stringify({ event, emitted, payload }, null, 2));
  if (out) process.stdout.write(JSON.stringify(out));
});
`;

// Throwaway projects hold raw hook payloads (.probe/log); the run removes them
// all at the end, also after a failure, the cap or an interrupt.
const CREATED = [];
// With an archive folder (the run's private evidence folder), each project's
// hook payloads are copied there first, so the verdicts stay auditable.
// A temp folder a probe creates outside makeProject (e.g. an empty config
// dir) joins the same cleanup, so an interrupt removes it too; never archived.
export function registerTemp(dir) {
  CREATED.push({ root: dir, keep: false });
  return dir;
}

// On Windows the mode bits do nothing: the run folder gets a new ACL, not
// inherited, whose only entry is full control for the current user.
export function makePrivate(dir) {
  if (process.platform !== "win32") return;
  const script =
    "$ErrorActionPreference='Stop';" +
    "$u=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;" +
    "$a=New-Object System.Security.AccessControl.DirectorySecurity;" +
    "$a.SetAccessRuleProtection($true,$false);" +
    "$a.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($u,'FullControl','ContainerInherit,ObjectInherit','None','Allow')));" +
    "Set-Acl -LiteralPath $env:PELIZZAI_PRIVATE_DIR -AclObject $a";
  const r = spawnSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, PELIZZAI_PRIVATE_DIR: dir },
  });
  if (r.error || r.status !== 0) throw new Error(`cannot make ${dir} private: ${(r.stderr || String(r.error)).trim()}`);
}

const POWERSHELL = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

// Windows only: lists the identities other than the current user, SYSTEM and
// Administrators that hold a write right on the folder, and refuses it if any.
// Only the change bits count (FullControl and Modify contain them); read-only
// access is accepted.
export function assertNoForeignWriters(dir) {
  if (process.platform !== "win32") return;
  const script =
    "$ErrorActionPreference='Stop';" +
    "$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;" +
    "$ok=@($me,'S-1-5-18','S-1-5-32-544');" +
    "$w=[System.Security.AccessControl.FileSystemRights]'WriteData,AppendData,WriteExtendedAttributes,WriteAttributes,Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership';" +
    "$acl=Get-Acl -LiteralPath $env:PELIZZAI_CHECK_DIR;" +
    // The owner keeps an implicit right to change the ACL: it must be allowed too.
    "$o=$acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value; if ($ok -notcontains $o) { 'owner:' + $o };" +
    "$acl.Access | Where-Object { $_.AccessControlType -eq 'Allow' -and ($_.FileSystemRights -band $w) } | ForEach-Object { try { $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { $_.IdentityReference.Value } } | Where-Object { $ok -notcontains $_ }";
  const r = spawnSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, PELIZZAI_CHECK_DIR: dir },
  });
  if (r.error || r.status !== 0) throw new Error(`cannot read the ACL of ${dir}: ${(r.stderr || String(r.error)).trim()}`);
  const foreign = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (foreign.length) throw new Error(`--evidence is writable by other identities (${[...new Set(foreign)].join(", ")}); use a private folder`);
}

export function removeProjects(archive) {
  // A project made with archive: false (probe 7, whose payloads may hold the
  // global heading) is removed without copying. A failed copy never stops the
  // removal.
  while (CREATED.length) {
    const { root, keep } = CREATED.pop();
    try {
      const files = archive && keep ? logFiles(root) : [];
      if (files.length) {
        const dest = path.join(archive, "hook-logs", path.basename(root));
        fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
        for (const { name, src } of files) writeEvidence(archive, path.join(dest, name), fs.readFileSync(src));
      }
    } catch (err) {
      process.stderr.write(`hook logs of ${root} not archived: ${err.message}\n`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}

export function makeProject(probe, { hooks = {}, files = {}, allow = [], archive = true, record = true } = {}) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), `pelizzai-cap-${probe}-`));
  // Compare real paths (links resolved) before the first write; a refused
  // folder is removed at once.
  const root = fs.realpathSync(made);
  const refuse = (why) => {
    fs.rmSync(made, { recursive: true, force: true });
    throw new Error(why);
  };
  if (inside(fs.realpathSync(REPO), root)) refuse("probe project must live outside the repository");
  // The recorder path goes into a shell command inside double quotes: refuse a
  // temp path with characters a shell could read as syntax there.
  if (/["`$!]/.test(root)) refuse(`temp path has shell metacharacters: ${root}`);
  CREATED.push({ root, keep: archive });
  // Hook payloads land here while the probe runs: private before any write.
  makePrivate(root);
  fs.mkdirSync(path.join(root, ".probe", "log"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  const nonce = randomBytes(4).toString("hex");
  fs.writeFileSync(path.join(root, ".probe", "recorder.mjs"), RECORDER);
  fs.writeFileSync(path.join(root, ".probe", "hooks.json"), JSON.stringify({ nonce, ...hooks }));
  const recorder = path.join(root, ".probe", "recorder.mjs").replace(/\\/g, "/");
  const settingsHooks = {};
  // record: false leaves the project without recording hooks (probe 7 reads
  // no payload, and a Stop payload could hold its answer).
  for (const event of record ? RECORDED_EVENTS : []) {
    const entry = { hooks: [{ type: "command", command: `node "${recorder}" ${event}` }] };
    if (TOOL_EVENTS.has(event)) entry.matcher = "*";
    settingsHooks[event] = [entry];
  }
  const settings = {
    permissions: { allow: ["Read", "Edit", "Write", "Glob", "Grep", "Agent", "Task", ...allow] },
    hooks: settingsHooks,
  };
  fs.writeFileSync(path.join(root, ".claude", "settings.json"), JSON.stringify(settings, null, 2));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return { root, nonce };
}

// The hook-log entries both the verdicts and the archive read: the log folder
// must resolve inside the real project, and only regular files count, never a
// link.
function logFiles(root) {
  const log = path.join(root, ".probe", "log");
  if (!fs.existsSync(log)) return [];
  const realLog = fs.realpathSync(log);
  if (!inside(fs.realpathSync(root), realLog)) throw new Error("log folder leaves the project");
  return fs
    .readdirSync(realLog)
    .sort()
    .map((name) => ({ name, src: path.join(realLog, name) }))
    .filter(({ src }) => fs.lstatSync(src).isFile());
}

export function readLogs(project) {
  return logFiles(project.root).map(({ src }) => JSON.parse(fs.readFileSync(src, "utf8")));
}

// Case-insensitive on Windows, and only on a path-segment boundary.
function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

// spawn without a shell cannot run a .cmd shim on Windows: require the .exe.
function resolveClaude() {
  const names = process.platform === "win32" ? ["claude.exe"] : ["claude"];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    for (const name of names) {
      // Skip a directory or, on POSIX, a file without execute permission;
      // return an absolute path, since the call changes its working folder.
      const full = path.resolve(dir, name);
      try {
        if (!fs.statSync(full).isFile()) continue;
        if (process.platform !== "win32") fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch {
        continue;
      }
    }
  }
  throw new Error(process.platform === "win32" ? "claude.exe not found in PATH" : "claude not found in PATH");
}

// The parent may be a Claude Code session: its CLAUDE*/ANTHROPIC* variables
// would make the child depend on the parent's auth and configuration.
export function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Windows variable names ignore case, so the filter does too.
    if (/^(CLAUDE|ANTHROPIC)/i.test(k)) continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

// The evidence names the user's plugins, skills and home paths. Its real path
// (links resolved) must be outside the repository, or a folder Git ignores as
// a whole and holding no tracked file, so every file written into it stays out
// of Git. A folder whose files are ignored one by one (e.g. `/ev/*`) is refused
// on purpose: a later negation rule could bring a file back. Returns the real
// path, which every write then uses.
// Git's repository-context variables (GIT_DIR, GIT_WORK_TREE...) would point
// the guard at another tree; the checks run without any GIT_* variable.
// Discovery also crosses filesystem boundaries, so a volume mounted inside a
// checkout is still seen as part of it.
const GIT_ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k))), GIT_DISCOVERY_ACROSS_FILESYSTEM: "1" };

function assertEvidenceOutsideGit(evidence) {
  const real = fs.realpathSync(evidence);
  // The same rule holds for any Git work tree that contains the folder, not
  // only this repository.
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: real, encoding: "utf8", env: GIT_ENV });
  // Only Git's own "not a git repository" answer means outside Git; a missing
  // Git or any other failure refuses the folder.
  if (top.error) throw new Error(`cannot check --evidence with Git: ${top.error.message}`);
  if (top.status !== 0) {
    if (/not a git repository/i.test(top.stderr || "")) return real;
    throw new Error(`cannot check --evidence with Git: ${(top.stderr || "").trim()}`);
  }
  if (!top.stdout.trim()) throw new Error("cannot check --evidence with Git: empty work tree path");
  const tree = fs.realpathSync(top.stdout.trim());
  const probe = spawnSync("git", ["check-ignore", "-q", "--no-index", real], { cwd: tree, env: GIT_ENV });
  if (probe.status !== 0) throw new Error(`--evidence is inside the Git work tree ${tree} and Git does not ignore the folder`);
  const tracked = spawnSync("git", ["ls-files", "--", real], { cwd: tree, encoding: "utf8", env: GIT_ENV });
  if (tracked.status !== 0 || tracked.stdout.trim()) throw new Error("--evidence holds files tracked by Git");
  return real;
}

// One run per evidence folder: two runs reading the same ledger could each
// pass the cap check and spend past it together.
function lockEvidence(evidence) {
  const lock = path.join(evidence, "run.lock");
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch (err) {
    if (err.code === "EEXIST") throw new Error(`another run holds ${lock}; remove it only if no run is active`);
    throw err;
  }
  const release = () => fs.rmSync(lock, { force: true });
  process.once("exit", release);
  return release;
}

// Each result carries the cost since the previous result of the same session;
// total_cost_usd is cumulative per session, across --resume too.
// A zero delta is a real zero; only when no result carries the delta does the
// cost fall back to the cumulative total, and then it is an estimate.
// A delta is usable only when every per-model entry carries a numeric costUSD
// (an empty object is an explicit zero); entries without one mean no metric.
const hasDelta = (r) => {
  const d = r.model_usage_since_last_result;
  return Boolean(d && typeof d === "object" && Object.values(d).every((m) => m && typeof m.costUSD === "number"));
};
export function callCost(results) {
  if (!results.some(hasDelta)) return Math.max(0, ...results.map((r) => (typeof r.total_cost_usd === "number" ? r.total_cost_usd : 0)));
  return results.reduce(
    (sum, r) => (hasDelta(r) ? sum + Object.values(r.model_usage_since_last_result).reduce((s, m) => s + ((m && m.costUSD) || 0), 0) : sum),
    0,
  );
}

// Writes refuse a path that is already a link, so a planted link cannot send
// evidence into a tracked or unrelated file.
function refuseLink(file) {
  let st = null;
  try {
    st = fs.lstatSync(file);
  } catch {}
  if (st && st.isSymbolicLink()) throw new Error(`refusing to write through a link: ${file}`);
  // A hard link would write into a file outside the checked folder too: an
  // existing target must be a regular file with a single link.
  if (st && (!st.isFile() || st.nlink > 1)) throw new Error(`refusing to write to a non-regular or hard-linked file: ${file}`);
}
// `root` is the run folder of the runner doing the write, as a path built
// from the validated real root (never re-resolved). Each write re-resolves its
// parent folder and refuses it unless it is still inside that root, so a
// swapped ancestor cannot redirect a write elsewhere.
function writeEvidence(root, file, data) {
  if (!inside(root, fs.realpathSync(path.dirname(file)))) {
    throw new Error(`refusing to write outside the evidence folder: ${file}`);
  }
  refuseLink(file);
  fs.writeFileSync(file, data, { mode: 0o600 });
}

// The whole tree goes: on POSIX the child leads its own process group.
function killTree(child) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

export function createRunner({ evidence: given, cap }) {
  // A root the runner creates is born private; an existing one is only checked.
  const existed = fs.existsSync(given);
  fs.mkdirSync(given, { recursive: true, mode: 0o700 });
  if (!existed) makePrivate(given);
  const evidence = assertEvidenceOutsideGit(given);
  // The root holds the ledger and the lock: no other user may write there.
  // POSIX: no group/other bits. Windows: no write right for anyone but the
  // current user, SYSTEM and Administrators.
  if (process.platform !== "win32" && fs.statSync(evidence).mode & 0o077) {
    throw new Error("--evidence is readable by other users; use a folder with mode 700");
  }
  assertNoForeignWriters(evidence);
  const release = lockEvidence(evidence);
  // The ledger accumulates across runs at the root; each run writes its
  // artifacts to its own folder, named in every ledger line.
  const ledger = path.join(evidence, "ledger.jsonl");
  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(evidence, runId);
  fs.mkdirSync(dir, { mode: 0o700 });
  makePrivate(dir);
  const claude = resolveClaude();
  let active = null;
  // A call reserves its budget in the ledger before it starts; its final line
  // settles the reservation. A reservation never settled (the runner died
  // mid-call) keeps counting its budget.
  const spent = () => {
    if (!fs.existsSync(ledger)) return 0;
    const rows = fs.readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const settled = new Set(rows.filter((r) => r.settles).map((r) => r.settles));
    return rows.reduce((sum, r) => sum + (r.reserve ? (settled.has(r.reserve) ? 0 : r.budget || 0) : r.cost || 0), 0);
  };

  // One `claude -p` call. `prompt` goes through stdin; `turns` (stream-json
  // input) sends each message after the previous result event.
  async function call(label, project, opts) {
    const {
      prompt,
      turns,
      args = [],
      maxTurns = 4,
      budget = 0.6,
      timeoutMs = 240000,
      env = cleanEnv(),
      settingSources = "project,local",
      redact = [],
      // false: no raw stream or stderr file, only what the probe returns.
      keepRaw = true,
    } = opts;
    // The ledger is checked before any paid work: a link there would feed a
    // false balance and then refuse the charge.
    refuseLink(ledger);
    if (spent() + budget > cap) throw new CapReached(`cap ${cap} would be passed by ${label}`);
    const full = ["-p", "--output-format", "stream-json", "--verbose", "--max-turns", String(maxTurns), "--max-budget-usd", String(budget)];
    if (settingSources) full.push("--setting-sources", settingSources);
    if (turns) full.push("--input-format", "stream-json");
    full.push(...args);
    const command = `claude ${full.join(" ")}`;
    const reserve = `${runId}:${label}:${randomBytes(4).toString("hex")}`;
    fs.appendFileSync(ledger, JSON.stringify({ run: runId, probe: label, reserve, budget }) + "\n");
    const child = spawn(claude, full, {
      cwd: project.root,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    active = { child, label, budget, reserve };
    let spawnError = null;
    child.on("error", (err) => (spawnError = err));
    child.stdin.on("error", () => {});
    const lines = [];
    active.lines = lines;
    let buf = "";
    let stderr = "";
    let pending = turns ? [...turns] : null;
    const send = (text) =>
      child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    if (pending) send(pending.shift());
    else child.stdin.end(prompt);
    // Decode as a stream so a multibyte character split across chunks survives.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        lines.push(line);
        if (pending) {
          let ev;
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === "result") {
            if (pending.length) send(pending.shift());
            else child.stdin.end();
          }
        }
      }
    });
    child.stderr.on("data", (c) => (stderr += c));
    let timedOut = false;
    const code = await new Promise((resolve) => {
      // A descendant holding a pipe open can delay "close": after the kill,
      // give it a short grace period of its own and move on.
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
        setTimeout(() => {
          // Let go of a descendant that kept the pipes open, so Node can exit.
          child.stdout.destroy();
          child.stderr.destroy();
          child.unref();
          resolve(null);
        }, 10000).unref();
      }, timeoutMs);
      child.on("close", (c) => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    active = null;
    if (spawnError) {
      // The process never started: nothing was spent.
      fs.appendFileSync(ledger, JSON.stringify({ run: runId, probe: label, settles: reserve, cost: 0, spawnError: true }) + "\n");
      throw spawnError;
    }
    if (buf.trim()) lines.push(buf.trim());
    const events = lines.map((l) => {
      try { return JSON.parse(l); } catch { return { type: "unparsed", line: l }; }
    });
    const results = events.filter((e) => e.type === "result");
    // After a timeout or without a result the real cost is unknown: charge at
    // least the whole budget, keeping any larger observed cost, so the cap
    // never under-counts (a multi-turn call can time out after one result).
    // One result per message sent: a process that ends early leaves the call
    // incomplete, and an earlier turn's result must not pass for the last one.
    const expected = turns ? turns.length : 1;
    const incomplete = timedOut || results.length < expected;
    const observed = callCost(results);
    // Mixed results (some without the delta) leave turns uncounted: charge at
    // least the last cumulative total and mark the cost as an estimate.
    const mixed = results.some(hasDelta) && !results.every(hasDelta);
    // No delta and no numeric total anywhere: the cost is unknown, not zero.
    // Without deltas the last result must carry the cumulative total; an
    // earlier total alone leaves later turns uncounted.
    const noMetric = !results.some(hasDelta) && !(results.length && typeof results[results.length - 1].total_cost_usd === "number");
    const estimated = incomplete || mixed || noMetric || !results.some(hasDelta);
    const lastTotal = results.length ? results[results.length - 1].total_cost_usd || 0 : 0;
    // Mixed results whose last one has no total leave the cost unknown too.
    const mixedUnknown = mixed && typeof results[results.length - 1].total_cost_usd !== "number";
    // Any valid cumulative total already reported is a floor too.
    const maxTotal = Math.max(0, ...results.map((r) => (typeof r.total_cost_usd === "number" ? r.total_cost_usd : 0)));
    const cost =
      incomplete || noMetric || mixedUnknown
        ? Math.max(observed, budget, maxTotal)
        : mixed
          ? Math.max(observed, lastTotal)
          : observed;
    refuseLink(ledger);
    fs.appendFileSync(ledger, JSON.stringify({ run: runId, probe: label, settles: reserve, cost, observed, estimated, timedOut, exit: code }) + "\n");
    // `redact` keeps strings the probe compares in memory out of the files.
    // Each string is also redacted in its JSON-escaped form, as it appears in
    // the serialized stream.
    const forms = redact.filter(Boolean).flatMap((s) => [s, JSON.stringify(s).slice(1, -1)]);
    const scrub = (text) => forms.reduce((t, s) => t.split(s).join("<redacted>"), text);
    const stream = keepRaw ? path.join(dir, `${label}.stream.jsonl`) : null;
    if (keepRaw) writeEvidence(dir, stream, scrub(lines.join("\n") + "\n"));
    if (keepRaw && stderr) writeEvidence(dir, path.join(dir, `${label}.stderr.txt`), scrub(stderr));
    if (incomplete) {
      const why = timedOut ? "timed out" : `${results.length} of ${expected} result events`;
      const err = new Error(`${label}: ${why} (exit ${code})${stream ? `; see ${stream}` : ""}`);
      // The partial stream stays available: a write made before the timeout
      // is still in the caller's tree.
      err.events = events;
      throw err;
    }
    const last = results[results.length - 1];
    return { label, command, exit: code, events, results, result: last, cost, estimated, sessionId: last.session_id, stream };
  }

  // An interrupted call is killed and charged its whole budget.
  const interrupt = () => {
    if (!active) return;
    killTree(active.child);
    // A cost already reported above the budget is kept.
    const seen = (active.lines || [])
      .map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      })
      .filter((e) => e && e.type === "result");
    const observed = callCost(seen);
    // Same floor as an incomplete call: the largest reported total counts too.
    const maxTotal = Math.max(0, ...seen.map((r) => (typeof r.total_cost_usd === "number" ? r.total_cost_usd : 0)));
    refuseLink(ledger);
    fs.appendFileSync(
      ledger,
      JSON.stringify({ run: runId, probe: active.label, settles: active.reserve, cost: Math.max(active.budget, observed, maxTotal), observed, estimated: true, interrupted: true }) + "\n",
    );
    active = null;
  };

  return { call, spent, evidence: dir, release, interrupt };
}

export function copyEvidence(runner, label, file, sessionId) {
  if (!file || !fs.existsSync(file)) return null;
  // Only a regular transcript file under Claude Code's projects folder, and of
  // the call's own session (<session>.jsonl or <session>/subagents/*.jsonl),
  // is copied, whatever the hook payload says.
  const real = fs.realpathSync(file);
  const projects = path.join(os.homedir(), ".claude", "projects");
  // Exact layout: <projects>/<project>/<session>.jsonl or
  // <projects>/<project>/<session>/subagents/<file>.jsonl.
  const rel = fs.existsSync(projects) ? path.relative(fs.realpathSync(projects), real).split(path.sep) : [];
  const ofSession =
    Boolean(sessionId) &&
    ((rel.length === 2 && rel[1] === `${sessionId}.jsonl`) || (rel.length === 4 && rel[1] === sessionId && rel[2] === "subagents"));
  if (!ofSession || !fs.existsSync(projects) || !inside(fs.realpathSync(projects), real) || !fs.statSync(real).isFile() || !/\.jsonl$/.test(real)) {
    throw new Error(`refusing to copy a file outside the Claude Code transcripts: ${file}`);
  }
  const dest = path.join(runner.evidence, `${label}${path.extname(file) || ".txt"}`);
  writeEvidence(runner.evidence, dest, fs.readFileSync(real));
  return dest;
}

export function readText(file) {
  return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

function parseArgs(argv) {
  const out = { cap: 5, only: null, evidence: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cap") out.cap = Number(argv[++i]);
    else if (a === "--only") out.only = new Set(argv[++i].split(",").map(Number));
    else if (a === "--evidence") out.evidence = path.resolve(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.evidence) throw new Error("--evidence <dir> is required");
  if (!(Number.isFinite(out.cap) && out.cap > 0)) throw new Error("--cap must be a finite positive number");
  return out;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const runner = createRunner(opts);
  // Ctrl+C or a kill: stop the running call's tree, charge its budget, and
  // remove the throwaway projects.
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.once(sig, () => {
      runner.interrupt();
      removeProjects(runner.evidence);
      process.exit(130);
    });
  }
  try {
    await runAll(opts, runner);
  } finally {
    removeProjects(runner.evidence);
  }
}

async function runAll(opts, runner) {
  const files = fs.readdirSync(path.join(HERE, "probes")).filter((f) => /^\d+-.*\.mjs$/.test(f)).sort();
  const report = [];
  for (const file of files) {
    const n = Number(file.split("-")[0]);
    if (opts.only && !opts.only.has(n)) continue;
    const mod = await import(pathToFileURL(path.join(HERE, "probes", file)).href);
    let row;
    try {
      row = await mod.default(runner);
    } catch (err) {
      row = err instanceof CapReached
        ? { probe: n, verdict: "not tested — cap reached", observed: err.message }
        : { probe: n, verdict: "error", observed: String(err && err.stack ? err.stack : err) };
    }
    report.push(row);
    writeEvidence(runner.evidence, path.join(runner.evidence, `probe-${n}.result.json`), JSON.stringify(row, null, 2));
    process.stdout.write(JSON.stringify(row, null, 2) + "\n");
  }
  process.stdout.write(`spent so far: ${runner.spent().toFixed(4)} of ${opts.cap}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    process.stderr.write(String(err && err.message ? err.message : err) + "\n");
    process.exit(2);
  });
}
