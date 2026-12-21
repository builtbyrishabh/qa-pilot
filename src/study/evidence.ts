import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import type { Run } from "../run.ts";
import { tokens } from "../model.ts";
import { journeys, mutations } from "../cases.ts";

export type BrowserTrial = {
  id: string;
  variant: string;
  arm: string;
  round: number;
  correct: boolean;
  program?: string;
  map?: string[];
  result: Run;
  sourceId?: string;
};
// Publish only the reviewed synthetic fixture. Content hashes share frames with the first study.
if (import.meta.main) {
  const [input, root = "artifacts/export", pilot] = process.argv.slice(2);
  if (!input) throw Error("Supply the study:browser directory");
  const { rounds, results }: { rounds: number; results: BrowserTrial[] } = JSON.parse(
    readFileSync(join(input, "browser.json"), "utf8"),
  );
  const dest = join(root, "code-mode");
  mkdirSync(join(root, "frames"), { recursive: true });
  mkdirSync(dest, { recursive: true });
  const byId = new Map(results.map((r) => [r.id, r]));
  assert.equal(results.length, byId.size);
  for (const task of journeys) {
    assert(byId.has(task + "-clean-map-0"));
    const changes: string[] = mutations.filter((m) => m.task === task).map((m) => m.version);
    if (task === "remove") changes.push("layout", "rename", "copy");
    for (const variant of changes) assert(byId.has([task, variant, "recipe", 0].join("-")));
    for (let round = 1; round <= rounds; round++) {
      assert(byId.has([task, "clean", "batch", round].join("-")));
      for (const arm of ["code", "mapped"])
        for (const variant of ["clean", ...changes])
          assert(byId.has([task, variant, arm, round].join("-")), "Incomplete replay matrix");
    }
  }
  function addShots(result: Run, dir: string) {
    assert.deepEqual(result, JSON.parse(readFileSync(join(dir, "run.json"), "utf8")));
    assert.equal(
      result.tokens,
      result.usage.reduce((a, b) => a + tokens(b), 0),
    );
    for (const step of result.steps) {
      assert.match(step.shot, /^\d\d\.png$/);
      const frame = readFileSync(join(dir, step.shot));
      const name = createHash("sha256").update(frame).digest("hex").slice(0, 20) + ".png";
      const file = join(root, "frames", name);
      if (existsSync(file)) assert(readFileSync(file).equals(frame));
      else writeFileSync(file, frame);
      step.shot = "../frames/" + name;
    }
  }
  for (const r of results) {
    assert.match(r.id, /^[a-z0-9-]+$/);
    const dir = join(input, r.id);
    addShots(r.result, dir);
    if (r.program !== undefined)
      assert.equal(readFileSync(join(dir, "program.js.txt"), "utf8"), r.program);
    if (r.result.mode === "code-replay") {
      r.sourceId = [r.result.task, "clean", r.arm, r.round].join("-");
      assert.equal(r.program, byId.get(r.sourceId)?.program);
      delete r.program;
    }
  }
  const smoke = pilot
    ? {
        program: readFileSync(join(pilot, "program.js.txt"), "utf8"),
        result: JSON.parse(readFileSync(join(pilot, "run.json"), "utf8")) as Run,
      }
    : undefined;
  if (smoke) addShots(smoke.result, pilot);
  writeFileSync(
    join(dest, "browser.json"),
    JSON.stringify({ rounds, results, smoke }, null, 2) + "\n",
  );
  console.log(results.length, "trials recorded");
}
