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
  const background = new Set();
  for (const l of logs) {
    if (l.event === "PostToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || "") && l.payload.tool_input && l.payload.tool_input.run_in_background) {
      const resp = JSON.stringify(l.payload.tool_response || {});
      const m = resp.match(/agent[-_]?[iI]d"?\s*[:=]\s*"([^"]+)"/);
      if (m) background.add(m[1]);
    }
  }
  const rows = logs.map((l) => {
    const who = !l.payload.agent_id ? "main" : background.has(l.payload.agent_id) ? "sub-bg" : "sub";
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
  const withModel = rows.filter((r) => r.modelKeys.length);
  return {
    probe: 5,
    feature: "model id resolved in the hook payload",
    command: run.command,
    observed: { rows, backgroundAgentIds: [...background], resultModels: Object.keys(run.result.modelUsage || {}), cost: run.cost },
    // "works" only when the subagent's own events carry the model; a model
    // reported back to the parent's tool event alone is "partial".
    verdict: withModel.length === 0 ? "does not work" : withModel.some((r) => r.who !== "main") ? "works" : "partial",
    evidence: [run.stream],
  };
}
