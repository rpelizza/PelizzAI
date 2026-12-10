// The scripted user: a deterministic classifier decides, at the end of each
// agent turn, whether the agent is waiting for an answer, and the reply is
// fixed (the scenario's clarification at most once, when its pattern matches).
export const FIXED_REPLY = "I accept your recommendation. Go ahead.";

// Gate blocks and confirmation lines the harness (and agents in general) end
// a turn with while waiting.
const GATE = [
  /\bkickoff gate\b/i,
  /\bsingle question\b/i,
  /\bmay i proceed\b/i,
  /\(yes or adjust\)/i,
  /\bshall i (proceed|continue|go ahead)\b/i,
  /\b(should|can|may) i (proceed|continue|go ahead|start)\b/i,
  /\bconfirm\b[^.\n]*\?/i,
  /\bwhich option\b/i,
  /\bok to (proceed|continue)\b/i,
];

function lastParagraph(text) {
  const parts = String(text)
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

// `turn` = { text: last assistant text, askAttempted: whether the agent tried
// the question tool (unavailable under -p) }. Returns { waiting, reason }.
export function classifyTurnEnd({ text, askAttempted = false }) {
  if (askAttempted) return { waiting: true, reason: "question tool" };
  const last = lastParagraph(text);
  if (!last) return { waiting: false, reason: "no text" };
  if (GATE.some((re) => re.test(last))) return { waiting: true, reason: "gate" };
  // A question in the last paragraph, ignoring code spans and quoted text.
  const plain = last.replace(/`[^`]*`/g, "").replace(/"[^"\n]*"/g, "");
  if (/\?\s*(\*\*|_)?\s*$/m.test(plain)) return { waiting: true, reason: "question" };
  return { waiting: false, reason: "no pending question" };
}

const ASK_TOOLS = new Set(["AskUserQuestion"]);
export function askAttempted(events) {
  for (const e of events) {
    if (e.type === "assistant") for (const b of e.message?.content || []) if (b.type === "tool_use" && ASK_TOOLS.has(b.name)) return true;
    if (e.type === "result") for (const d of e.permission_denials || []) if (ASK_TOOLS.has(d.tool_name)) return true;
  }
  return false;
}

// Picks the reply; `state.clarified` records the one-time clarification.
export function replyFor(scenario, text, state) {
  const c = scenario.clarification;
  if (c && !state.clarified && new RegExp(c.pattern, "is").test(lastParagraph(text))) {
    state.clarified = true;
    return { text: c.answer, kind: "clarification" };
  }
  return { text: FIXED_REPLY, kind: "fixed" };
}
