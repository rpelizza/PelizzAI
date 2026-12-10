// One manifest per run. Every planned field must be present (null is an
// explicit "not available"); extra fields record the setup decisions.
import fs from "node:fs";

export const MANIFEST_FIELDS = [
  "runId",
  "scenario",
  "arm",
  "rep",
  "harnessRef",
  "harnessSha",
  "claudeVersion",
  "modelRequested",
  "modelSeen",
  "subagentModelRequested",
  "effortRequested",
  "os",
  "node",
  "startedAt",
  "durationMs",
  "agentTurns",
  "userTurns",
  "usage",
  "costUsd",
  "capHit",
  "completed",
  "processChecks",
  "resultChecks",
];

export function checkManifest(m) {
  const missing = MANIFEST_FIELDS.filter((k) => !(k in m) || m[k] === undefined);
  if (missing.length) throw new Error(`manifest missing: ${missing.join(", ")}`);
  return m;
}

export function writeManifest(file, m) {
  checkManifest(m);
  fs.writeFileSync(file, JSON.stringify(m, null, 2) + "\n", { mode: 0o600 });
}
