import { readFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { z } from "zod";
import { demo } from "./demo.ts";
import { run } from "./run.ts";
import { report } from "./report.ts";
import { loadTask, localOrigin, recipe, validate } from "./spec.ts";

export const root = fileURLToPath(new URL("../", import.meta.url));
export function loadSuite(file?: string) {
  const path = file ? resolve(file) : join(root, "examples/suite.json");
  const config = z
    .strictObject({
      url: z.string().optional(),
      checks: z.array(z.strictObject({ task: z.string(), recipe: z.string() })).min(1),
    })
    .parse(JSON.parse(readFileSync(path, "utf8")));
  if (config.url !== undefined) localOrigin(config.url);
  const checks = config.checks.map((entry) => {
    const task = loadTask(resolve(dirname(path), entry.task));
    const plan = recipe.parse(
      JSON.parse(readFileSync(resolve(dirname(path), entry.recipe), "utf8")),
    );
    validate(task, plan);
    return { task, plan };
  });
  if (new Set(checks.map((x) => x.task.name)).size !== checks.length)
    throw Error("Duplicate check name");
  return { url: config.url, checks };
}
export async function replay(suite: ReturnType<typeof loadSuite>, name: string, output: string) {
  const item = suite.checks.find((x) => x.task.name === name);
  if (!item) throw Error("Unknown check");
  mkdirSync(output, { recursive: true });
  const dir = mkdtempSync(join(output, name + "-"));
  const browser = await chromium.launch();
  try {
    const local = suite.url ? undefined : await demo();
    try {
      const result = await run(
        browser,
        suite.url ?? local!.url,
        item.task,
        "replay",
        dir,
        item.plan,
      );
      report(dir, item.task, result);
      return {
        name,
        passed: result.passed,
        ms: result.ms,
        stepsCompleted: result.steps.filter((s) => s.action && !s.issue).length,
        issue: result.issue ?? null,
        report: join(dir, "index.html"),
      };
    } finally {
      local?.close();
    }
  } finally {
    await browser.close();
  }
}
