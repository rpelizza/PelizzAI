// Probe 6: how a headless run gets the user's answer. (a) What the question
// tool does under -p; (b) --resume <session> with the answer; (c) the same
// with --input-format stream-json in one process; (d) the question tool with
// CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL=1; (e) --continue with the answer.
import { cleanEnv, makeProject } from "../run.mjs";

const ASK =
  "Use the AskUserQuestion tool to ask me one question, 'Red or blue?', with the options Red and Blue. When you have my answer, reply with only the chosen color in lowercase. If you cannot ask, reply with the word cannot.";

function toolTrace(run) {
  const uses = [];
  const results = [];
  for (const e of run.events) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const c of content) {
      if (c.type === "tool_use") uses.push(c.name);
      if (c.type === "tool_result") results.push(String(typeof c.content === "string" ? c.content : JSON.stringify(c.content)).slice(0, 200));
    }
  }
  const init = run.events.find((e) => e.type === "system" && e.subtype === "init");
  return {
    toolAvailable: Boolean(init && Array.isArray(init.tools) && init.tools.includes("AskUserQuestion")),
    toolUses: uses,
    toolResults: results,
    finalText: String(run.result.result || "").slice(0, 200),
    sessionId: run.sessionId || null,
    cost: run.cost,
  };
}

export default async function probe(runner) {
  const project = makeProject("p6");
  const a = await runner.call("p6-ask", project, { prompt: ASK, maxTurns: 3, budget: 0.4 });
  const ta = toolTrace(a);
  let tb = null;
  if (ta.sessionId) {
    const b = await runner.call("p6-resume", project, {
      prompt: "Blue.",
      maxTurns: 2,
      budget: 0.4,
      args: ["--resume", ta.sessionId],
    });
    tb = { ...toolTrace(b), stream: b.stream };
  }
  const c = await runner.call("p6-stream", makeProject("p6s"), { turns: [ASK, "Blue."], maxTurns: 3, budget: 0.4 });
  const tc = toolTrace(c);
  // (d) A Claude Code parent may set this variable and cleanEnv strips it: check
  // whether it makes the question tool appear under -p.
  const d = await runner.call("p6-ask-enabled", makeProject("p6e"), {
    prompt: ASK,
    maxTurns: 3,
    budget: 0.4,
    env: cleanEnv({ CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL: "1" }),
  });
  const td = toolTrace(d);
  // (e) --continue picks the most recent session of the folder.
  const eProject = makeProject("p6c");
  const e1 = await runner.call("p6-continue-ask", eProject, { prompt: ASK, maxTurns: 3, budget: 0.4 });
  const e2 = await runner.call("p6-continue", eProject, { prompt: "Blue.", maxTurns: 2, budget: 0.4, args: ["--continue"] });
  const te = { ask: toolTrace(e1), answer: toolTrace(e2) };
  const continueWorks = /\bblue\b/i.test(te.answer.finalText) && te.answer.sessionId === te.ask.sessionId;
  const resumeWorks = Boolean(tb && /\bblue\b/i.test(tb.finalText) && tb.sessionId === ta.sessionId);
  const streamWorks = /\bblue\b/i.test(tc.finalText);
  return {
    probe: 6,
    feature: "user answer in headless mode",
    command: a.command,
    observed: { ask: ta, resume: tb, streamInput: tc, askEnabled: td, continue: te, resumeWorks, streamWorks, continueWorks },
    verdict: resumeWorks && streamWorks && continueWorks ? "works" : resumeWorks || streamWorks || continueWorks ? "partial" : "does not work",
    evidence: [a.stream, tb ? tb.stream : null, c.stream, d.stream, e1.stream, e2.stream].filter(Boolean),
  };
}
