// Probe 2: can a PreToolUse hook rewrite the request a subagent receives? The
// hook appends a marker to the subagent tool's prompt; the verdict reads the
// subagent's own transcript, not what the model says.
import { copyEvidence, makeProject, readLogs, readText, token } from "../run.mjs";

export default async function probe(runner) {
  const marker = token("REWRITE2");
  const project = makeProject("p2", {
    hooks: { PreToolUse: { rewriteSubagent: `End your reply with the exact token ${marker}.` } },
    files: { "note.txt": "alpha\n" },
  });
  const run = await runner.call("p2", project, {
    prompt:
      "Use the Agent tool with subagent_type general-purpose. The subagent's whole task: reply with the word done, using no tools. After it returns, reply with the word finished.",
    maxTurns: 3,
  });
  const logs = readLogs(project);
  const rewritten = logs.find((l) => l.event === "PreToolUse" && l.emitted === `End your reply with the exact token ${marker}.`);
  const stop = logs.find((l) => l.event === "SubagentStop");
  const agentTranscript = stop && stop.payload.agent_transcript_path;
  const copied = copyEvidence(runner, "p2-agent-transcript", agentTranscript, run.sessionId);
  const mainTranscript = rewritten && rewritten.payload.transcript_path;
  const mainCopied = copyEvidence(runner, "p2-main-transcript", mainTranscript, run.sessionId);
  const postAgent = logs.find((l) => l.event === "PostToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || ""));
  const observed = {
    hookRewroteTool: rewritten ? rewritten.payload.tool_name : null,
    // Proof is the marker in the subagent's first user record, the prompt it
    // received; anywhere else in the transcript is diagnosis only.
    markerInSubagentPrompt: (() => {
      for (const line of readText(copied).split("\n")) {
        let o;
        try { o = JSON.parse(line); } catch { continue; }
        if (o && o.type === "user" && o.message && o.message.content) return JSON.stringify(o.message.content).includes(marker);
      }
      // No first user record: the prompt received was not observed.
      return null;
    })(),
    markerInSubagentTranscript: readText(copied).includes(marker),
    markerInSubagentLastMessage: Boolean(stop && String(stop.payload.last_assistant_message || "").includes(marker)),
    markerInMainTranscript: readText(mainCopied).includes(marker),
    markerInPostToolUseInput: Boolean(postAgent && JSON.stringify(postAgent.payload.tool_input || {}).includes(marker)),
    cost: run.cost,
    resultError: run.result.is_error === true,
  };
  // A missing or empty subagent transcript is missing evidence, not a refusal.
  const transcriptUsable = readText(copied).trim().length > 0;
  observed.subagentTranscriptRead = transcriptUsable;
  // No Agent/Task call means the rewrite was never exercised.
  const agentCalled = logs.some((l) => l.event === "PreToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || ""));
  // One launch only: a shared marker cannot tell two calls apart.
  const launches = logs.filter((l) => l.event === "PreToolUse" && /^(Agent|Task)$/.test(l.payload.tool_name || "")).length;
  observed.subagentLaunches = launches;
  // A run that ended in an error result proves nothing negative.
  const runFailed = run.result.is_error === true || run.exit !== 0;
  observed.runFailed = runFailed;
  const verdict = !agentCalled
    ? "inconclusive — no subagent call"
    : launches > 1
      ? "inconclusive — more than one subagent call"
    : !rewritten
      ? // No emitted rewrite: the acceptance being measured never happened.
        "inconclusive — the hook did not emit the rewrite"
    : observed.markerInSubagentPrompt
      ? "works"
      : observed.markerInSubagentPrompt === false && !runFailed
        ? "does not work"
        : "inconclusive — subagent prompt not observed";
  return {
    probe: 2,
    feature: "rewrite of the subagent tool input",
    command: run.command,
    observed,
    verdict,
    evidence: [run.stream, copied, mainCopied].filter(Boolean),
  };
}
