import { parseArgs } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { z } from "zod";
import { demo } from "./demo.ts";
import { loadTask, recipe, localOrigin } from "./spec.ts";
import { run, toRecipe } from "./run.ts";
import { draft, tokens } from "./model.ts";
import { report } from "./report.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    task: { type: "string" },
    recipe: { type: "string" },
    goal: { type: "string" },
    out: { type: "string" },
    headed: { type: "boolean" },
    help: { type: "boolean" },
  },
});
if (values.help || !positionals.length) {
  console.log(`QA Pilot — disposable local apps only
 pnpm qa replay [--task examples/remove.json --recipe examples/remove.recipe.json]
 pnpm qa draft --goal "Show only North lessons and check Paper Cities remains visible"
 pnpm qa batch --task reviewed.json [--url http://127.0.0.1:3000/]
 pnpm qa repair --task reviewed.json --recipe approved.json
 Also: mcp, compact, full-batch, code. All commands except replay use Claude CLI.
 --out <new directory>  --headed. Omit --url for the isolated demo.`);
  process.exit(0);
}
const mode = z
  .enum(["draft", "code", "batch", "mcp", "full-batch", "compact", "replay", "repair"])
  .parse(positionals[0]);
if (positionals.length !== 1) throw Error("Provide exactly one mode");
const taskPath = values.task ?? "examples/remove.json";
const task = loadTask(taskPath);
const plan = ["replay", "repair"].includes(mode)
  ? recipe.parse(
      JSON.parse(
        readFileSync(values.recipe ?? taskPath.replace(/\.json$/, ".recipe.json"), "utf8"),
      ),
    )
  : undefined;
const out = resolve(values.out ?? join("artifacts", mode + "-" + Date.now()));
mkdirSync(resolve(out, ".."), { recursive: true });
mkdirSync(out);
const local = values.url ? undefined : await demo();
const url = values.url ?? local!.url;
const browser = await chromium.launch({ headless: !values.headed });
try {
  if (mode === "draft") {
    if (!values.goal) throw Error("Provide --goal");
    const origin = localOrigin(url);
    const page = await browser.newPage({ serviceWorkers: "block", acceptDownloads: false });
    await page
      .context()
      .route("**/*", (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
    await page.context().routeWebSocket("**/*", (ws) => ws.close());
    await page.goto(url);
    const result = await draft(values.goal, await page.locator("body").ariaSnapshot());
    writeFileSync(join(out, "task.json"), JSON.stringify(result.task, null, 2) + "\n");
    writeFileSync(join(out, "usage.json"), JSON.stringify(result.usage, null, 2) + "\n");
    console.log(
      "Review draft before running:",
      join(out, "task.json"),
      tokens(result.usage),
      "tokens",
    );
  } else {
    const result = await run(browser, url, task, mode, out, plan);
    report(out, task, result);
    console.log(
      task.name,
      result.passed ? "PASS" : "FAIL",
      result.ms + "ms",
      result.tokens + " tokens",
      result.issue ?? "",
      join(out, "index.html"),
    );
    if (!result.passed) process.exitCode = 1;
    else if (mode !== "replay") {
      writeFileSync(
        join(out, "candidate.recipe.json"),
        JSON.stringify(toRecipe(task, result), null, 2) + "\n",
      );
      console.log("Review candidate.recipe.json before enabling replay.");
    }
  }
} finally {
  await browser.close();
  local?.close();
}
