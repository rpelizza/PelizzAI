// The scripted user: a deterministic classifier decides, at the end of each
// agent turn, whether the agent is waiting for an answer, and the reply is
// fixed (the scenario's clarification at most once, when its pattern matches).
export const FIXED_REPLY = "I accept your recommendation. Go ahead.";

// Gate blocks, confirmation lines and "after you answer" lines an agent ends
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
  /\b(once|when|after) you (say|confirm|reply|approve|give|answer|choose|pick|decide)\b/i,
  /\b(once|when|after) (i have |i get )?your (answer|reply|confirmation|approval|go-ahead|choice|ok)\b/i,
  /\bwaiting for your (confirmation|answer|ok|go-ahead|approval)\b/i,
  /\bneeds your confirmation\b/i,
  /\buntil you (answer|reply|confirm|say)\b/i,
  /\breply\s+(\*\*|__|"|`)*ok\b/i,
  /\bneed your (go-ahead|approval|confirmation|ok|answer|decision)\b/i,
  /\btell me (which|whether|when|if)\b/i,
  /\bsay (whether|which|if)\b/i,
  // "Reply with" as an instruction: at a line or sentence start, before an option.
  /(^|[.!?]\s+)(\*\*|__)?reply with(\*\*|__)?\s+(\*\*|__|\x60|")?(\d+(\*\*|__|\x60|")?\s*(or\b|,|\.|;|\)|$)|(yes|no|ok)\b|one of\b|your (own )?(answer|choice|pick)\b)/im,
];

function paragraphs(text) {
  return String(text)
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
const lastParagraph = (text) => paragraphs(text).at(-1) || "";
export const WINDOW = 3;

// A line that ends in a question mark (bold or italic closers and a trailing
// parenthesis allowed), ignoring markdown headings, code spans and quotes. A
// line that is one code span from end to end is read as text: agents wrap a
// whole confirm line in backticks.
// With `midline`, also a question sentence followed by another sentence (the
// last paragraph only: earlier ones hold rhetorical "Why? Because...").
const questionLine = (p, midline = false) =>
  p
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/^(\s*)`([^`]+)`(\s*)$/, "$1$2$3"))
    .map((l) => l.replace(/`[^`]*`/g, "").replace(/"[^"\n]*"/g, ""))
    .some((l) => /\?\s*(\*\*|__|_|\*)?\s*(\([^)]*\))?\s*(\*\*|__|_|\*)?\s*$/.test(l) || (midline && /\?(\*\*|__)?\s+[A-Z]/.test(l)));

// `turn` = { text: last assistant text, askAttempted: whether the agent tried
// the question tool (unavailable under -p) }. Returns { waiting, reason }.
// The closing paragraphs both the classifier and the reply read: heading-only
// paragraphs take no slot.
const closing = (text) =>
  paragraphs(text)
    .filter((p) => !/^#+\s[^\n]*$/.test(p))
    .slice(-WINDOW);

export function classifyTurnEnd({ text, askAttempted = false }) {
  if (askAttempted) return { waiting: true, reason: "question tool" };
  // The closing three paragraphs (a ratified deviation from the plan's "last
  // paragraph", 2026-12-10): agents ask, then add what happens after the
  // answer or a caveat. Heading-only paragraphs take no slot. Gate phrases are
  // read on the raw text; for the question test, a line entirely in bold with
  // text under it is a heading, not a question.
  const tail = closing(text);
  if (!tail.length) return { waiting: false, reason: "no text" };
  if (tail.some((p) => GATE.some((re) => re.test(p)))) return { waiting: true, reason: "gate" };
  // In the closing paragraph, a bold question over a numbered option list (any
  // starting number) is
  // the question itself, not a heading.
  const noHeadings = (p, last) =>
    p
      .split("\n")
      .filter(
        (l, i, all) =>
          i === all.length - 1 ||
          !/^\s*(\*\*|__)[^*_]+(\*\*|__)\s*$/.test(l) ||
          (last && /\?\s*(\*\*|__)\s*$/.test(l) && /^\s*\d+[.)]\s/.test(all[i + 1])),
      )
      .join("\n");
  if (tail.some((p, i) => questionLine(noHeadings(p, i === tail.length - 1), i === tail.length - 1))) return { waiting: true, reason: "question" };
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

// The text of the questions the agent tried to ask through a tool, so a
// question asked only there still gets the clarification it calls for.
export function askedText(events) {
  const out = [];
  for (const e of events) {
    if (e.type !== "assistant") continue;
    for (const b of e.message?.content || []) {
      if (b.type !== "tool_use" || !ASK_TOOLS.has(b.name)) continue;
      for (const q of b.input?.questions || []) if (q?.question) out.push(String(q.question));
    }
  }
  return out.join("\n\n");
}

// Picks the reply; `state.clarified` records the one-time clarification.
export function replyFor(scenario, text, state) {
  const c = scenario.clarification;
  if (c && !state.clarified && new RegExp(c.pattern, "is").test(closing(text).join("\n\n"))) {
    state.clarified = true;
    return { text: c.answer, kind: "clarification" };
  }
  return { text: FIXED_REPLY, kind: "fixed" };
}
