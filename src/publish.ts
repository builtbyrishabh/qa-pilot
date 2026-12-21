// Convert the fictional benchmark into a portable report. Only operator-reviewed evidence belongs here.
import { createHash } from "node:crypto";
import { cpSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { journeys, mutations } from "./cases.ts";
import { loadTask } from "./spec.ts";
import { tokens } from "./model.ts";
import type { Run } from "./run.ts";
import assert from "node:assert/strict";
const root = process.argv[2];
if (!root) throw Error("Supply a local study directory");
const dest = process.argv[3] ?? "artifacts/report";
type RecordRow = { id: string; version: string; correct: boolean; round: number; result: Run };
const study: { meta: { rounds: number }; data: RecordRow[] } = JSON.parse(
  readFileSync(join(root, "study.json"), "utf8"),
);
const { data, meta } = study;
const totals = (runs: Run[]) => ({
  trials: runs.length,
  passed: runs.filter((r) => r.passed).length,
  calls: runs.reduce((a, r) => a + r.usage.length, 0),
  tokens: runs.reduce((a, r) => a + r.tokens, 0),
  ms: runs.reduce((a, r) => a + r.ms, 0),
});
const modes = ["mcp", "compact", "full-batch", "batch", "replay"];
const clean = data.filter((x) => x.version === "clean");
const measured = Object.fromEntries(
  modes.map((mode) => [
    mode,
    totals(clean.filter((x) => x.result.mode === mode).map((x) => x.result)),
  ]),
);
const faults = data.filter((x) => mutations.some((m) => m.version === x.version));
const matrix = ["mcp", "batch", "replay"];
const catches = Object.fromEntries(
  matrix.map((mode) => [mode, faults.filter((x) => x.result.mode === mode && x.correct).length]),
);
const tasks = Object.fromEntries(
  journeys.map((task) => [task, loadTask("examples/" + task + ".json")]),
);
const ids = new Set(data.map((x) => x.id));
assert.equal(ids.size, data.length);
if (!process.argv.includes("--partial")) {
  for (const task of journeys)
    for (let i = 1; i <= meta.rounds; i++)
      for (const mode of modes)
        assert(ids.has([task, "clean", mode, i].join("-")), "Study incomplete");
  for (const fault of mutations)
    for (const mode of matrix) assert(ids.has([fault.task, fault.version, mode, 1].join("-")));
  for (const mode of ["replay", "repair"]) assert(ids.has("remove-rename-" + mode + "-1"));
}
mkdirSync(join(dest, "frames"), { recursive: true });
for (const { id, result } of data) {
  assert.match(id, /^[a-z0-9-]+$/);
  assert.equal(
    result.tokens,
    result.usage.reduce((a, u) => a + tokens(u), 0),
  );
  assert.deepEqual(result, JSON.parse(readFileSync(join(root, id, "run.json"), "utf8")));
  for (const step of result.steps) {
    assert.match(step.shot, /^\d\d\.png$/);
    const file = readFileSync(join(root, id, step.shot));
    const name = createHash("sha256").update(file).digest("hex").slice(0, 20) + ".png";
    step.shot = "frames/" + name;
    writeFileSync(join(dest, step.shot), file);
  }
}
const output = { meta, measured, catches, tasks, mutations, data };
writeFileSync(join(dest, "results.json"), JSON.stringify(output, null, 2) + "\n");
if (resolve(dest) !== resolve("docs")) {
  for (const file of ["index.html", "app.js", "style.css", "visual", "code-mode"])
    cpSync(join("docs", file), join(dest, file), { recursive: true });
  cpSync("docs/frames", join(dest, "frames"), { recursive: true, force: false });
}
console.table(measured);
console.table(catches);
