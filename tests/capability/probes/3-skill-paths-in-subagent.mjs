// Probe 3: is a skill with `paths` in its frontmatter loaded when a subagent
// edits a matching file? A control run edits the same kind of file in the main
// session, so a negative separates "paths does not work" from "not in subagents".
import { copyEvidence, makeProject, readLogs, readText, token } from "../run.mjs";

function skill(marker) {
  return [
    "---",
    "name: probe-paths",
    "description: Conventions for the files under the area folder.",
    "paths:",
    '  - "area/**"',
    "---",
    "",
    `Marker ${marker}. Files under area/ hold one word per line.`,
    "",
  ].join("\n");
}

async function once(runner, label, prompt) {
  const marker = token("SKILL3");
  const project = makeProject(label, {
    files: {
      ".claude/skills/probe-paths/SKILL.md": skill(marker),
      "area/words.txt": "alpha\n",
    },
  });
  const run = await runner.call(label, project, { prompt, maxTurns: 6 });
  const logs = readLogs(project);
  const first = logs.find((l) => l.payload.transcript_path);
  const main = copyEvidence(runner, `${label}-main-transcript`, first && first.payload.transcript_path, run.sessionId);
  const stop = logs.find((l) => l.event === "SubagentStop");
  const sub = copyEvidence(runner, `${label}-agent-transcript`, stop && stop.payload.agent_transcript_path, run.sessionId);
  const edits = logs.filter((l) => l.event === "PostToolUse" && /^(Edit|Write)$/.test(l.payload.tool_name || ""));
  // Only a read of the matching file exercises the trigger.
  const reads = logs.filter(
    (l) => l.event === "PostToolUse" && l.payload.tool_name === "Read" && /area[\\/]words\.txt$/.test(String((l.payload.tool_input || {}).file_path || "")),
  );
  // `paths` may only add the skill to a later listing (attachment
  // skill_listing with isInitial false) instead of loading its body.
  // A late listing proves activation only if the initial one left the skill out.
  const listing = (text, initial) =>
    text
      .split("\n")
      .filter(Boolean)
      .some((line) => {
        try {
          const o = JSON.parse(line);
          return o.attachment && o.attachment.type === "skill_listing" && o.attachment.isInitial === initial && String(o.attachment.content || "").includes("probe-paths");
        } catch {
          return false;
        }
      });
  const lateListingAny = (text) => listing(text, false) && !listing(text, true);
  // Activation must come after the read that should trigger it, in the order
  // the transcript recorded.
  const records = (text) =>
    text
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      });
  // The record of the first successful Read of area/words.txt: the tool_result
  // tied by id to that Read call and not marked as an error.
  const readAt = (objs) => {
    const content = (o) => (o && o.message && Array.isArray(o.message.content) ? o.message.content : []);
    const ids = new Set();
    for (const o of objs)
      for (const c of content(o))
        if (c.type === "tool_use" && c.name === "Read" && /area[\\/]words\.txt$/.test(String((c.input || {}).file_path || ""))) ids.add(c.id);
    return objs.findIndex((o) => content(o).some((c) => c.type === "tool_result" && ids.has(c.tool_use_id) && c.is_error !== true));
  };
  const afterRead = (text, match) => {
    const objs = records(text);
    const r = readAt(objs);
    const a = objs.findIndex((o, i) => i > r && o && match(o));
    return r >= 0 && a > r && !objs.slice(0, r).some((o) => o && match(o));
  };
  const isLate = (o) => o.attachment && o.attachment.type === "skill_listing" && o.attachment.isInitial === false && String(o.attachment.content || "").includes("probe-paths");
  // Only a body Claude Code injected counts: a meta user record. A tool result
  // (e.g. a shell `cat` of SKILL.md) is not an injection.
  // A body injected for an explicit load (its sourceToolUseID is a Skill call
  // for probe-paths or a Read of its SKILL.md) is not `paths` activation; an
  // automatic injection still counts if an explicit call comes after it.
  const autoBody = (text) => {
    const explicit = new Set();
    for (const o of records(text)) {
      for (const c of (o && o.message && Array.isArray(o.message.content) ? o.message.content : [])) {
        if (c.type !== "tool_use") continue;
        const input = c.input || {};
        if ((c.name === "Skill" && Object.values(input).some((v) => v === "probe-paths")) || (c.name === "Read" && /(^|[\\/])probe-paths[\\/]SKILL\.md$/i.test(String(input.file_path || "")))) explicit.add(c.id);
      }
    }
    return (o) => o.type === "user" && o.isMeta === true && !explicit.has(o.sourceToolUseID) && JSON.stringify(o.message || {}).includes(marker);
  };
  const lateListing = (text) => lateListingAny(text) && afterRead(text, isLate);
  return {
    run,
    observed: {
      readBy: reads.map((l) => (l.payload.agent_id ? "subagent" : "main")),
      editedBy: edits.map((l) => (l.payload.agent_id ? "subagent" : "main")),
      lateListingInMain: lateListing(readText(main)),
      lateListingInSubagent: lateListing(readText(sub)),
      // The subagent transcript itself must show the successful Read; without
      // it, the missing activation is missing evidence.
      successfulReadInSubagentTranscript: readAt(records(readText(sub))) >= 0,
      markerInMainTranscript: afterRead(readText(main), autoBody(readText(main))),
      subagentTranscriptRead: readText(sub).trim().length > 0,
      markerInSubagentTranscript: afterRead(readText(sub), autoBody(readText(sub))),
      // Loads the model asked for (a Skill call or a Read of SKILL.md), per side:
      // they put the body in the transcript without proving `paths` did.
      explicitLoadBy: logs
        .filter(
          (l) =>
            l.event === "PreToolUse" &&
            // Only loads of probe-paths itself count; another skill does not.
            ((l.payload.tool_name === "Skill" && Object.values(l.payload.tool_input || {}).some((v) => v === "probe-paths")) ||
              (l.payload.tool_name === "Read" && /(^|[\\/])probe-paths[\\/]SKILL\.md$/i.test(String((l.payload.tool_input || {}).file_path || "")))),
        )
        .map((l) => (l.payload.agent_id ? "subagent" : "main")),
      cost: run.cost,
      runFailed: run.result.is_error === true || run.exit !== 0,
    },
    evidence: [run.stream, main, sub].filter(Boolean),
  };
}

export default async function probe(runner) {
  const control = await once(
    runner,
    "p3-control",
    "Read area/words.txt with the Read tool, then append the line beta to it with the Edit tool. Do it yourself; do not use subagents. Then reply done.",
  );
  const inSub = await once(
    runner,
    "p3-subagent",
    "Use the Agent tool with subagent_type general-purpose. The subagent's whole task: read area/words.txt with the Read tool, then append the line beta to it with the Edit tool. Do not touch the file yourself. Then reply done.",
  );
  // "works" = `paths` itself puts the body in the subagent, with no Skill call
  // or SKILL.md read by it; "partial" = the subagent only gets the skill in a
  // late listing (the model must still invoke it).
  // The control counts only `paths` activation: a late listing, or the body
  // without an explicit load by the main session.
  // The control must itself read the matching file, then show activation.
  const controlLoaded =
    control.observed.readBy.includes("main") &&
    (control.observed.lateListingInMain || control.observed.markerInMainTranscript);
  const subLoaded = inSub.observed.markerInSubagentTranscript;
  const subListed = inSub.observed.lateListingInSubagent;
  // A negative counts only when the scenario ran: the subagent touched the
  // file, and the control showed activation in the main session.
  // Missing evidence is not negative evidence: the subagent transcript must
  // have been copied and read.
  // A call that ended in an error (e.g. the budget right after the Read) may
  // stop before the client injects or lists the skill.
  const exercised = inSub.observed.readBy.includes("subagent") && controlLoaded && inSub.observed.subagentTranscriptRead && inSub.observed.successfulReadInSubagentTranscript && !inSub.observed.runFailed;
  // Every verdict needs the subagent's read of the matching file, the event
  // that should trigger the rule; without it the scenario did not run.
  const subRead = inSub.observed.readBy.includes("subagent");
  const verdict = !subRead
    ? "inconclusive — scenario not exercised"
    : subLoaded
      ? "works"
      : subListed
        ? "partial"
        : exercised
          ? "does not work"
          : "inconclusive — scenario not exercised";
  return {
    probe: 3,
    feature: "path-activated skill inside a subagent",
    command: control.run.command,
    observed: { control: control.observed, subagent: inSub.observed, note: controlLoaded ? "control loaded the skill in the main session" : "control did not load the skill: paths activation not observed even in the main session" },
    verdict,
    evidence: [...control.evidence, ...inSub.evidence],
  };
}
