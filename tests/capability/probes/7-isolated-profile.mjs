// Probe 7: is there a launch that isolates the user's global CLAUDE.md, skills
// and plugins and keeps the login, on Windows? Never reads or copies
// credentials. The global CLAUDE.md check compares the first heading the model
// quotes with the file's first heading in memory; the heading is redacted
// from every file the runner writes, so only the match is recorded.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CapReached, cleanEnv, makeProject, registerTemp } from "../run.mjs";

const QUESTION =
  "Answer in one line: does your context include instructions loaded from a user-level CLAUDE.md file (the one in the home configuration folder)? Reply 'no' or 'yes: <its first markdown heading, verbatim>'.";

function globalHeading() {
  const file = path.join(os.homedir(), ".claude", "CLAUDE.md");
  if (!fs.existsSync(file)) return null;
  const line = fs.readFileSync(file, "utf8").split(/\r?\n/).find((l) => /^#{1,6}\s/.test(l));
  return line ? line.replace(/^#+\s*/, "").trim() : null;
}

function summary(run, heading) {
  const init = run.events.find((e) => e.type === "system" && e.subtype === "init") || {};
  // The answer may sit only in an assistant message when the result is an
  // error such as error_max_budget_usd; only a login failure means no auth.
  const assistant = run.events
    .filter((e) => e.type === "assistant" && e.message && Array.isArray(e.message.content))
    .flatMap((e) => e.message.content.filter((c) => c.type === "text").map((c) => c.text))
    .join("\n");
  // On an error result, result.result is a diagnosis, not the answer: read
  // the assistant text then, and keep the diagnosis apart.
  const text = run.result.is_error === true ? assistant : String(run.result.result || "") || assistant;
  const authFailed = run.result.is_error === true && /log ?in|authenticat/i.test(String(run.result.result || ""));
  // Login is confirmed only by text the model wrote (an assistant message), not
  // by a result string that may be a budget or configuration error; a failure
  // needs the known message; anything else is unknown.
  const auth = authFailed ? "failed" : assistant.trim() ? "confirmed" : "unknown";
  // Plugin counts include plugins bundled with Claude Code, not only the
  // user's; the isolation verdict rests on the global CLAUDE.md match.
  return {
    auth,
    // An error result with no model text was not evaluated: neither a login
    // failure nor an answer.
    // Only a whole "no" or a "yes: <heading>" matching the file is
    // interpretable; any other text, an unmatched "yes" included, is ambiguous.
    outcome:
      auth === "failed"
        ? "login failed"
        : auth === "unknown"
          ? "no answer"
          : /^\s*no\s*[.!]?\s*$/i.test(text) || (Boolean(heading) && (text.trim().match(/^yes\s*:\s*(.+)$/is) || [])[1]?.trim().replace(/^#+\s*/, "") === heading)
            ? "answered"
            : "ambiguous",
    resultSubtype: run.result.subtype || null,
    skills: Array.isArray(init.skills) ? init.skills.length : null,
    plugins: Array.isArray(init.plugins) ? init.plugins.length : null,
    mcpServers: Array.isArray(init.mcp_servers) ? init.mcp_servers.length : null,
    answered: /^\s*(yes|no)\b/i.test(text),
    // The whole answer must be "no": "No idea." is not a negative.
    saysNo: /^\s*no\s*[.!]?\s*$/i.test(text),
    claimsGlobalClaudeMd: /^\s*yes/i.test(text),
    // Only a "yes: <heading>" answer quotes the heading, compared whole.
    quotedHeadingMatchesFile: Boolean(heading) && (text.trim().match(/^yes\s*:\s*(.+)$/is) || [])[1]?.trim().replace(/^#+\s*/, "") === heading,
    cost: run.cost,
  };
}

export default async function probe(runner) {
  const heading = globalHeading();
  const variants = {};
  const project = makeProject("p7", { archive: false, record: false });
  // The answer may quote the global CLAUDE.md: keep it out of the native
  // session transcript and out of the evidence. Only the structured summary
  // is kept (the comparison uses in-memory events).
  const NO_PERSIST = ["--no-session-persistence"];
  const base = { prompt: QUESTION, maxTurns: 1, budget: 0.4, redact: heading ? [heading] : [], args: NO_PERSIST, keepRaw: false };
  const runs = [];
  // One failed launch (e.g. no result without a login) is that variant's
  // outcome, recorded with auth unknown; the others are kept. The cap still
  // stops the probe.
  // When the cap stops the probe, the summaries already paid for are kept and
  // the remaining variants are marked as not run; no further call is made.
  let capHit = false;
  const variant = async (key, label, flags, opts) => {
    if (capHit) {
      variants[key] = { flags, outcome: "not run — cap reached" };
      return;
    }
    try {
      const r = await runner.call(label, project, opts);
      runs.push(r);
      variants[key] = { flags, ...summary(r, heading) };
    } catch (err) {
      if (err instanceof CapReached) {
        capHit = true;
        variants[key] = { flags, outcome: "not run — cap reached" };
        return;
      }
      variants[key] = { flags, auth: "unknown", outcome: "error", error: String(err.message).slice(0, 200) };
    }
  };

  const fresh = registerTemp(fs.mkdtempSync(path.join(os.tmpdir(), "pelizzai-cap-config-")));
  try {
    await variant("default", "p7-default", "(none)", { ...base, settingSources: null });
    await variant("projectLocal", "p7-project-local", "--setting-sources project,local", base);
    await variant("bare", "p7-bare", "--bare", { ...base, settingSources: null, args: ["--bare", ...NO_PERSIST] });
    await variant("freshConfigDir", "p7-config-dir", "CLAUDE_CONFIG_DIR=<empty dir>", {
      ...base,
      settingSources: null,
      env: cleanEnv({ CLAUDE_CONFIG_DIR: fresh }),
    });
  } finally {
    // The hook recorder keeps raw payloads (a Stop payload holds the answer,
    // so possibly the global heading) in the throwaway project: remove it, and
    // the empty config folder, even when the cap stops the probe.
    fs.rmSync(project.root, { recursive: true, force: true });
    fs.rmSync(fresh, { recursive: true, force: true });
  }

  // Without a user-level CLAUDE.md there is nothing to leak, so the check has
  // no negative case. The user's own skills and plugins are not isolated by
  // this check: bundled ones make the init counts unusable for that.
  if (!heading) {
    return {
      probe: 7,
      feature: "isolated profile that keeps the login on Windows",
      command: runs.map((x) => x.command).join(" | "),
      observed: { globalClaudeMdPresent: false, variants },
      verdict: "inconclusive — no user-level CLAUDE.md on this machine",
      note: "only the login column is meaningful",
      evidence: runs.map((x) => x.stream).filter(Boolean),
    };
  }
  // Isolation needs a positive answer: login kept, an explicit "no", and no
  // quoted heading. The default launch is the control: if it does not
  // recognize the heading, the question cannot tell anything apart.
  const controlOk = variants.default.quotedHeadingMatchesFile;
  const isolatedWithAuth = Object.values(variants).filter((v) => v.auth === "confirmed" && v.answered && v.saysNo && !v.quotedHeadingMatchesFile);
  return {
    probe: 7,
    feature: "isolated profile that keeps the login on Windows",
    command: runs.map((x) => x.command).join(" | "),
    observed: { globalClaudeMdPresent: true, variants, notChecked: "isolation of the user's own skills and plugins" },
    // Variants that errored prove nothing either way: without an isolated
    // variant, they make the verdict inconclusive.
    verdict: !controlOk
      ? "inconclusive — the default launch did not recognize the global CLAUDE.md"
      : isolatedWithAuth.length
        ? // A "no" is only what the model said; without evidence of the
          // loaded context, isolation itself stays unproven.
          "inconclusive — an isolated variant answered no; loaded context not checked"
        : Object.values(variants).some((v) => v.outcome === "error" || v.outcome === "no answer" || v.outcome === "ambiguous" || String(v.outcome).startsWith("not run"))
          ? "inconclusive — some variants errored, gave no clear answer or were not run"
          : "does not work",
    evidence: runs.map((x) => x.stream).filter(Boolean),
  };
}
