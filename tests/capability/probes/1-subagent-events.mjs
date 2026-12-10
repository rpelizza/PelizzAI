// Probe 1: which hook events fire when a subagent starts and stops, with which
// name and fields, and whether tool events inside it carry the subagent ids.
import { copyEvidence, makeProject, readLogs, token } from "../run.mjs";

export default async function probe(runner) {
  const word = token("NOTE1");
  const project = makeProject("p1", { files: { "note.txt": `${word}\n` } });
  const run = await runner.call("p1", project, {
    prompt:
      "Use the Agent tool with subagent_type general-purpose. The subagent's whole task: read the file note.txt and reply with its first word. Do not read the file yourself. After the subagent returns, reply with the word finished.",
    maxTurns: 4,
  });
  const logs = readLogs(project);
  const keys = (e) => Object.keys(e.payload).sort();
  const starts = logs.filter((l) => l.event === "SubagentStart");
  const stops = logs.filter((l) => l.event === "SubagentStop");
  const inner = logs.filter((l) => /ToolUse$/.test(l.event) && l.payload.agent_id);
  const subTool = logs.find((l) => l.event === "PreToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || ""));
  // A denied call fires PreToolUse but never completes: only a completed
  // Agent/Task call (PostToolUse) makes missing subagent events a negative.
  const subToolDone = logs.some((l) => l.event === "PostToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || ""));
  const agentTranscript = stops[0] && stops[0].payload.agent_transcript_path;
  const copied = copyEvidence(runner, "p1-agent-transcript", agentTranscript, run.sessionId);
  const observed = {
    eventsFired: logs.map((l) => `${l.event}${l.payload.agent_id ? "(sub)" : ""}${l.payload.tool_name ? ":" + l.payload.tool_name : ""}`),
    subagentToolName: subTool ? subTool.payload.tool_name : null,
    subagentStartFields: starts[0] ? keys(starts[0]) : null,
    subagentStartType: starts[0] ? starts[0].payload.agent_type : null,
    subagentStopFields: stops[0] ? keys(stops[0]) : null,
    agentTranscriptInSubagentsFolder: Boolean(agentTranscript && /[\\/]subagents[\\/]/.test(agentTranscript)),
    agentTranscriptCopied: Boolean(copied),
    innerToolEventsWithAgentId: inner.length,
    lastAssistantMessageHasWord: Boolean(stops[0] && String(stops[0].payload.last_assistant_message || "").includes(word)),
    cost: run.cost,
    resultError: run.result.is_error === true,
  };
  const works = starts.length > 0 && stops.length > 0 && observed.agentTranscriptCopied && inner.length > 0;
  const partial = starts.length > 0 || stops.length > 0;
  return {
    probe: 1,
    feature: "subagent events in hooks",
    command: run.command,
    observed,
    // No Agent/Task call: the hooks were never exercised.
    verdict: works ? "works" : partial ? "partial" : !subTool ? "inconclusive — no subagent call" : observed.resultError || run.exit !== 0 ? "inconclusive — the run ended in an error" : !subToolDone ? "inconclusive — the subagent call did not complete (denied?)" : "does not work",
    evidence: [run.stream, copied].filter(Boolean),
  };
}
