import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Spec } from "./spec.ts";
import type { Run } from "./run.ts";

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function report(out: string, task: Spec, r: Run) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Pilot · ${escape(task.name)}</title>
<style>
body{font:16px/1.5 system-ui;max-width:1050px;margin:40px auto;padding:0 24px;color:#182537;background:#f7f9fc}
h1{letter-spacing:-1px;margin-bottom:0}strong{color:${r.passed ? "#096544" : "#b43324"}}summary{cursor:pointer;font-size:18px;font-weight:600}
details{padding:20px;background:white;border:1px solid #dae0ed;margin:12px 0;border-radius:12px}img{width:100%;border:1px solid #dae0ed}
code{overflow-wrap:anywhere}p{color:#40506a}a{color:#263c97}small{float:right}
</style><a href="run.json">Run JSON</a>
<h1>${escape(task.name)} · <strong>${r.passed ? "Passed" : "Failed"}</strong></h1>
<p>${escape(task.goal)}</p><p>${r.mode} · ${r.tokens.toLocaleString("en-US")} tokens · ${r.usage.length} model requests · ${(r.ms / 1000).toFixed(2)}s</p>
${r.steps
  .map(
    (
      s,
    ) => `<details ${s.issue || s === r.steps.at(-1) ? "open" : ""}><summary><small>${(s.ms / 1000).toFixed(2)}s</small>${s.step}. ${escape(s.step ? task.steps[s.step - 1].do : "Ready")} ${s.issue ? "✗" : "✓"}</summary>
${s.issue ? "<p><strong>" + escape(s.issue) + "</strong></p>" : ""}
<p><code>${escape(JSON.stringify(s.action ?? "Initial page"))}</code></p>
<p>Expected <code>${escape(JSON.stringify(s.step ? task.steps[s.step - 1].expect : task.ready))}</code></p>
${s.shot ? '<img loading="lazy" src="' + s.shot + '" alt="Browser at step ' + s.step + '">' : ""}</details>`,
  )
  .join("")}`;
  writeFileSync(join(out, "index.html"), html);
}
