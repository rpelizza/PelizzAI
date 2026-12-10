// Probe 4: in which events does a hook's additionalContext reach the model?
// Each event answers with its own canary (event + main/sub + run nonce); none
// is in the prompt. Evidence: the canary as hook context in a transcript and
// in the request sent to the model. The canaries the model lists back are
// recorded but not counted.
import { copyEvidence, makeProject, readLogs, readText } from "../run.mjs";

const EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SubagentStart"];
const EXPECTED = [
  "SessionStart-main",
  "UserPromptSubmit-main",
  "PreToolUse-main",
  "PostToolUse-main",
  "SubagentStart-sub",
  "PreToolUse-sub",
  "PostToolUse-sub",
];

export default async function probe(runner) {
  const hooks = Object.fromEntries(EVENTS.map((e) => [e, { contextPrefix: "CTX4" }]));
  const project = makeProject("p4", { hooks, files: { "note.txt": "alpha\n" } });
  const run = await runner.call("p4", project, {
    prompt:
      "Read note.txt yourself. Then use the Agent tool with subagent_type general-purpose; the subagent's whole task: read note.txt and reply with its content plus every token starting with CTX4- that it can see in its context. Finally reply with every token starting with CTX4- that you can see in your own context, one per line.",
    maxTurns: 5,
  });
  const logs = readLogs(project);
  const first = logs.find((l) => l.payload.transcript_path);
  const mainFile = copyEvidence(runner, "p4-main-transcript", first && first.payload.transcript_path, run.sessionId);
  const main = readText(mainFile);
  const stop = logs.find((l) => l.event === "SubagentStop");
  const subFile = copyEvidence(runner, "p4-agent-transcript", stop && stop.payload.agent_transcript_path, run.sessionId);
  const sub = readText(subFile);
  const finalText = String(run.result.result || "");
  const subReply = String((stop && stop.payload.last_assistant_message) || "");
  const emitted = [...new Set(logs.map((l) => l.emitted).filter(Boolean))];
  // Delivered = the canary sits in a hook_additional_context attachment AND,
  // in an api-request-blob (what was sent to the model), inside the block
  // Claude Code labels "hook additional context:". An echo elsewhere in a
  // request, a tool result or an assistant message does not count.
  const delivered = (text, c) => {
    let attached = false;
    let sent = false;
    for (const line of text.split("\n")) {
      if (!line.includes(c)) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o.type === "attachment" && o.attachment && o.attachment.type === "hook_additional_context") attached = true;
      if (o.type === "api-request-blob" && line.includes(`hook additional context: ${c}`)) sent = true;
    }
    return attached && sent;
  };
  // Without a copied transcript holding request records, delivery cannot be
  // judged on that side.
  const judgeable = (text) => text.includes('"api-request-blob"');
  const evidenceAvailable = { main: judgeable(main), subagent: judgeable(sub) };
  // An undelivered canary is untested when Claude Code attached it but sent
  // no request afterwards (e.g. the run stopped on the budget). With no
  // attachment at all, Claude Code did not take the context: a negative.
  const untested = (text, c) => {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.includes(c) && l.includes('"hook_additional_context"'));
    return at >= 0 && !lines.slice(at + 1).some((l) => l.includes('"api-request-blob"'));
  };
  const runFailed = run.result.is_error === true || run.exit !== 0;
  // The run reached the delivery chance when a request followed the emission,
  // attached or not: the first transcript record stamped strictly after the
  // hook's emission time (or the canary's attachment) is followed by an
  // api-request-blob. A later error then leaves the observed negative standing.
  const emittedAt = (c) => Math.min(...logs.filter((l) => l.emitted === c && typeof l.at === "number").map((l) => l.at));
  const attachedThenSent = (text, c) => {
    const lines = text.split("\n");
    const t = emittedAt(c);
    const stamp = (l) => {
      try { return Date.parse(JSON.parse(l).timestamp); } catch { return NaN; }
    };
    const from = lines.findIndex((l) => (l.includes(c) && l.includes('"hook_additional_context"')) || stamp(l) > t);
    // The starting record counts too: a request stamped after the emission is
    // itself the chance (an attachment record is never a request).
    return from >= 0 && lines.slice(from).some((l) => l.includes('"api-request-blob"'));
  };
  const perCanary = emitted.map((c) => ({
    canary: c.replace(/-[0-9a-f]{8}$/, ""),
    deliveredInMain: delivered(main, c),
    deliveredInSubagent: delivered(sub, c),
    // A run that ended in an error may stop before the attachment is
    // written: an emission with no delivery is then untested too.
    untestedInMain: !delivered(main, c) && (untested(main, c) || (runFailed && !attachedThenSent(main, c))),
    untestedInSubagent: !delivered(sub, c) && (untested(sub, c) || (runFailed && !attachedThenSent(sub, c))),
    listedByMain: finalText.includes(c),
    listedBySubagent: subReply.includes(c),
  }));
  // A canary is per event and side, not per tool call. An expected event that
  // never fired fails the probe.
  const reached = perCanary.filter((p) => (p.canary.endsWith("-main") ? p.deliveredInMain : p.deliveredInSubagent));
  const notTested = perCanary.filter((p) => (p.canary.endsWith("-main") ? p.untestedInMain : p.untestedInSubagent));
  const missing = EXPECTED.filter((e) => !perCanary.some((p) => p.canary === `CTX4-${e}`));
  return {
    probe: 4,
    feature: "additionalContext from hooks",
    command: run.command,
    observed: { evidenceAvailable, perCanary, eventsThatNeverFired: missing, cost: run.cost, resultError: run.result.is_error === true },
    verdict:
      !evidenceAvailable.main || !evidenceAvailable.subagent
        ? "inconclusive — a transcript with request records is missing"
        : notTested.length
          ? `inconclusive — no request after: ${notTested.map((p) => p.canary).join(", ")}`
        : !missing.length && reached.length === perCanary.length
          ? "works"
          : reached.length
            ? "partial"
            : "does not work",
    evidence: [run.stream, mainFile, subFile].filter(Boolean),
  };
}
