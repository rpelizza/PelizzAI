// Probe 5: which hook payloads carry the model id, and whether a subagent in
// the foreground differs from one in the background.
import { makeProject, readLogs } from "../run.mjs";

// Every key path whose name mentions "model", at any depth (e.g.
// tool_response.resolvedModel), with its string value.
function modelPaths(value, prefix = "", out = []) {
  if (!value || typeof value !== "object") return out;
  for (const [k, v] of Object.entries(value)) {
    const p = prefix ? prefix + "." + k : k;
    if (/model/i.test(k) && (typeof v === "string" || v === null)) out.push([p, v]);
    else modelPaths(v, p, out);
  }
  return out;
}

export default async function probe(runner) {
  const project = makeProject("p5", { files: { "note.txt": "alpha\n" } });
  const run = await runner.call("p5", project, {
    prompt:
      "Launch two subagents with the Agent tool, subagent_type general-purpose, each with the task: read note.txt and reply with its content. Launch the first normally (foreground). Launch the second with run_in_background set to true. Wait for both results, then reply done.",
    maxTurns: 6,
    timeoutMs: 300000,
  });
  const logs = readLogs(project);
  // Each launch's agent id comes from its own tool response; an agent id
  // matched to neither launch stays "sub-unknown".
  const background = new Set();
  const foreground = new Set();
  for (const l of logs) {
    // Only launches by the main session (no agent_id): a nested launch by a
    // subagent is not one of the two agents compared.
    if (l.event === "PostToolUse" && !l.payload.agent_id && /^(Agent|Task)$/.test(l.payload.tool_name || "")) {
      const resp = JSON.stringify(l.payload.tool_response || {});
      const m = resp.match(/agent[-_]?[iI]d"?\s*[:=]\s*"([^"]+)"/);
      if (m) (l.payload.tool_input && l.payload.tool_input.run_in_background ? background : foreground).add(m[1]);
    }
  }
  const rows = logs.map((l) => {
    const id = l.payload.agent_id;
    const who = !id ? "main" : background.has(id) ? "sub-bg" : foreground.has(id) ? "sub" : "sub-unknown";
    const found = modelPaths(l.payload);
    const modelKeys = found.map(([p]) => p);
    return {
      event: l.event + (l.payload.tool_name ? ":" + l.payload.tool_name : ""),
      who,
      modelKeys,
      model: found.map(([, v]) => v),
      effort: l.payload.effort ?? null,
      backgroundFlag: l.payload.tool_input ? l.payload.tool_input.run_in_background ?? null : null,
    };
  });
  // Every model key stays in the rows for diagnosis; the verdict counts only
  // a resolved, non-empty model outside tool_input (the requested one).
  const resolved = (r) => r.modelKeys.some((k, i) => !/^tool_input\./.test(k) && typeof r.model[i] === "string" && r.model[i].trim());
  const withModel = rows.filter(resolved);
  // Each launch is tied to its events separately: the foreground one by the
  // Agent tool call without run_in_background, the background one by the
  // agent id its tool response returned. Without both, no comparison holds.
  const launch = (bg) => rows.filter((r) => /^PostToolUse:(Agent|Task)$/.test(r.event) && Boolean(r.backgroundFlag) === bg);
  const scenarios = {
    foreground: { launched: launch(false).length > 0, subagentEvents: rows.some((r) => r.who === "sub"), modelOnLaunch: launch(false).some(resolved) },
    background: { launched: launch(true).length > 0, idTied: background.size > 0, subagentEvents: rows.some((r) => r.who === "sub-bg"), modelOnLaunch: launch(true).some(resolved) },
  };
  // Tied = launched, and subagent events observed on that side.
  const bothTied =
    scenarios.foreground.launched &&
    scenarios.foreground.subagentEvents &&
    scenarios.background.launched &&
    scenarios.background.idTied &&
    scenarios.background.subagentEvents;
  return {
    probe: 5,
    feature: "model id resolved in the hook payload",
    command: run.command,
    observed: { scenarios, rows, backgroundAgentIds: [...background], resultModels: Object.keys(run.result.modelUsage || {}), cost: run.cost },
    // "works" only when the subagent's own events carry the model; a model
    // reported back to the parent's tool event alone is "partial".
    verdict: !bothTied
      ? "inconclusive — events not tied to both launches"
      : withModel.length === 0
        ? "does not work"
        : withModel.some((r) => r.who === "sub" || r.who === "sub-bg")
            ? "works"
            : scenarios.foreground.modelOnLaunch || scenarios.background.modelOnLaunch
              ? "partial"
              : "does not work — model only outside the tied agents and launches",
    evidence: [run.stream],
  };
}
