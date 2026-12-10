// Probe 6: how a headless run gets the user's answer. (a) What the question
// tool does under -p; (b) --resume <session> with the answer; (c) the same
// with --input-format stream-json in one process; (d) the question tool with
// CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL=1; (e) --continue with the answer.
import { CapReached, cleanEnv, makeProject, token } from "../run.mjs";

// The two option words exist only in the first turn and the answer names an
// option by position, so a correct reply proves the first turn was carried
// over, not echoed from the answer.
function question() {
  const first = token("opt").toLowerCase();
  const second = token("opt").toLowerCase();
  return {
    ask: `Use the AskUserQuestion tool to ask me one question, 'Which word?', with exactly two options: ${first} and ${second}. When you have my answer, reply with only the chosen word, nothing else. If you cannot ask, reply with the word cannot.`,
    answer: "The second option.",
    expected: second,
  };
}

const exact = (trace, q) => trace.finalText.trim().replace(/[.`'"]/g, "").toLowerCase() === q.expected;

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
  // A scenario that fails (e.g. no second result) is recorded and the
  // independent ones still run; only the cap stops the probe.
  const errors = {};
  const attempt = async (key, ...args) => {
    try {
      const r = await runner.call(...args);
      // An error result (e.g. the budget) is a failed scenario, not negative
      // evidence; a word it still carries is checked as usual.
      if (r.result.is_error === true) errors[key] = `error result: ${r.result.subtype || "unknown"}`;
      return r;
    } catch (err) {
      if (err instanceof CapReached) throw err;
      errors[key] = String(err.message).slice(0, 200);
      return null;
    }
  };
  const qa = question();
  const project = makeProject("p6");
  const a = await attempt("ask", "p6-ask", project, { prompt: qa.ask, maxTurns: 3, budget: 0.4 });
  const ta = a ? toolTrace(a) : null;
  let tb = null;
  if (ta && ta.sessionId) {
    const b = await attempt("resume", "p6-resume", project, {
      prompt: qa.answer,
      maxTurns: 2,
      budget: 0.4,
      args: ["--resume", ta.sessionId],
    });
    tb = b ? { ...toolTrace(b), stream: b.stream } : null;
  }
  const qc = question();
  const c = await attempt("stream", "p6-stream", makeProject("p6s"), { turns: [qc.ask, qc.answer], maxTurns: 3, budget: 0.4 });
  const tc = c ? toolTrace(c) : null;
  // (d) A Claude Code parent may set this variable and cleanEnv strips it: check
  // whether it makes the question tool appear under -p.
  const d = await attempt("askEnabled", "p6-ask-enabled", makeProject("p6e"), {
    prompt: question().ask,
    maxTurns: 3,
    budget: 0.4,
    env: cleanEnv({ CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL: "1" }),
  });
  const td = d ? toolTrace(d) : null;
  // (e) --continue picks the most recent session of the folder.
  const eProject = makeProject("p6c");
  const qe = question();
  const e1 = await attempt("continueAsk", "p6-continue-ask", eProject, { prompt: qe.ask, maxTurns: 3, budget: 0.4 });
  const e2 = e1 ? await attempt("continue", "p6-continue", eProject, { prompt: qe.answer, maxTurns: 2, budget: 0.4, args: ["--continue"] }) : null;
  const te = e1 && e2 ? { ask: toolTrace(e1), answer: toolTrace(e2), expected: qe.expected } : null;
  // Session identity needs a real id on both sides; null === null proves nothing.
  const sameSession = (x, y) => Boolean(x && y && x.sessionId && x.sessionId === y.sessionId);
  const continueWorks = Boolean(te && exact(te.answer, qe) && sameSession(te.answer, te.ask));
  const resumeWorks = Boolean(ta && tb && exact(tb, qa) && sameSession(tb, ta));
  const streamWorks = Boolean(tc && exact(tc, qc));
  const any = resumeWorks || streamWorks || continueWorks;
  const failed = Object.keys(errors);
  return {
    probe: 6,
    feature: "user answer in headless mode",
    command: a ? a.command : null,
    observed: { ask: ta, resume: tb, streamInput: tc, askEnabled: td, continue: te, resumeWorks, streamWorks, continueWorks, errors },
    verdict:
      resumeWorks && streamWorks && continueWorks
        ? "works"
        : any
          ? "partial"
          : failed.length
            ? `inconclusive — scenarios failed: ${failed.join(", ")}`
            : "does not work",
    evidence: [a && a.stream, tb && tb.stream, c && c.stream, d && d.stream, e1 && e1.stream, e2 && e2.stream].filter(Boolean),
  };
}
