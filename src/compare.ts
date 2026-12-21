import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { z } from "zod";
import { action } from "./spec.ts";
const record = z.object({
  task: z.string(),
  passed: z.literal(true),
  steps: z
    .array(
      z.object({
        step: z.int().nonnegative(),
        shot: z.string().regex(/^\d\d\.png$/),
        action: action.optional(),
      }),
    )
    .min(1),
});
function read(dir: string) {
  const result = record.parse(JSON.parse(readFileSync(join(dir, "run.json"), "utf8")));
  if (result.steps.some((s, i) => s.step !== i || s.shot !== String(i).padStart(2, "0") + ".png"))
    throw Error("Unexpected screenshot order");
  return result;
}
// Compare identical actions at identical viewport sizes. Never update the baseline here.
export function compare(before: string, after: string, out: string) {
  const a = read(before),
    b = read(after);
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw Error("Use two passing runs with identical actions");
  mkdirSync(resolve(out, ".."), { recursive: true });
  mkdirSync(out);
  const frames = a.steps.map(({ step, shot }) => {
    const left = join(before, shot),
      right = join(after, shot);
    const x = PNG.sync.read(readFileSync(left)),
      y = PNG.sync.read(readFileSync(right));
    let pixels: number | null = null;
    if (x.width === y.width && x.height === y.height) {
      const delta = new PNG({ width: x.width, height: x.height });
      pixels = pixelmatch(x.data, y.data, delta.data, x.width, x.height, {
        threshold: 0.1,
        includeAA: true,
        diffColor: [239, 25, 74],
      });
      if (pixels > 0) writeFileSync(join(out, "diff-" + shot), PNG.sync.write(delta));
    }
    if (pixels !== 0) {
      copyFileSync(left, join(out, "before-" + shot));
      copyFileSync(right, join(out, "after-" + shot));
    }
    return { step, shot, pixels };
  });
  const changes = frames.filter((x) => x.pixels !== 0);
  writeFileSync(join(out, "comparison.json"), JSON.stringify(frames, null, 2) + "\n");
  writeFileSync(
    join(out, "index.html"),
    `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Pilot • Screenshot comparison</title>
 <style>body{font:16px/1.5 system-ui;color:#182537;margin:4%;background:#f6f8fc}section{display:flex;gap:12px;flex-wrap:wrap}a{flex:1;min-width:min(280px,100%)}img{width:100%;border:1px solid #ccc}</style>
 <h1>${changes.length} of ${frames.length} frames changed</h1>
 ${changes.map((c) => `<h2>Step ${c.step} · ${c.pixels === null ? "Image dimensions changed" : c.pixels + " pixels differ"}</h2><section>${(c.pixels === null ? ["before", "after"] : ["before", "after", "diff"]).map((key) => `<a href="${key}-${c.shot}">${key}<img src="${key}-${c.shot}" alt="${key}"></a>`).join("")}</section>`).join("")}`,
  );
  return changes;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [before, after, out] = process.argv.slice(2);
  if (!before || !after || !out)
    throw Error("Usage: pnpm compare BASELINE CANDIDATE NEW_REPORT_DIR");
  const changes = compare(before, after, out);
  console.log(changes.length, "frames changed.", join(out, "index.html"));
  if (changes.length) process.exitCode = 1;
}
