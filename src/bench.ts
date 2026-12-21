import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demo } from "./demo.ts";
import { journeys, mutations } from "./cases.ts";
import { loadTask, type Recipe } from "./spec.ts";
import { run, toRecipe, type Run, type Mode } from "./run.ts";

const rounds = Number(process.env.ROUNDS ?? 3);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw Error("Use 1–10 rounds");
if (!process.argv.includes("--live"))
  throw Error("Pass --live to run Claude CLI on the fictional library. This consumes model quota.");
const root = join("artifacts", "study-" + Date.now());
mkdirSync(root, { recursive: true });
const data: { id: string; version: string; round: number; correct: boolean; result: Run }[] = [];
const server = await demo();
const browser = await chromium.launch();
const meta = {
  created: new Date().toISOString(),
  rounds,
  node: process.version,
  arch: process.arch,
  platform: process.platform,
  browser: browser.version(),
  cli: execFileSync("claude", ["--version"], { encoding: "utf8" }).trim(),
};
const modes = ["mcp", "compact", "full-batch", "batch"] as const;
async function trial(name: string, mode: Mode, round: number, version = "clean", plan?: Recipe) {
  const task = loadTask("examples/" + name + ".json");
  const id = [name, version, mode, round].join("-");
  const result = await run(
    browser,
    server.url + (version === "clean" ? "" : "?version=" + version),
    task,
    mode,
    join(root, id),
    plan,
  );
  const fault = mutations.find((f) => f.version === version);
  const correct = fault
    ? !result.passed && result.steps.at(-1)?.step === fault.step && result.issue === fault.error
    : result.passed;
  data.push({ id, version, round, correct, result });
  writeFileSync(join(root, "study.json"), JSON.stringify({ meta, data }, null, 2) + "\n");
  console.log(id, correct ? "✓" : "✗", result.tokens, result.ms, result.issue ?? "");
  if (result.issue?.includes("Planner unavailable"))
    throw Error("Inference unavailable. Partial results retained.");
  return result;
}
try {
  console.log(root);
  const learned = new Map<string, Recipe>();
  for (let i = 0; i < rounds; i++) {
    for (const [j, name] of journeys.entries()) {
      const offset = (i + j) % modes.length;
      for (const mode of [...modes.slice(offset), ...modes.slice(0, offset)]) {
        const result = await trial(name, mode, i + 1);
        if (mode === "batch" && result.passed && !learned.has(name)) {
          const plan = toRecipe(loadTask("examples/" + name + ".json"), result);
          learned.set(name, plan);
          writeFileSync(join(root, name + ".recipe.json"), JSON.stringify(plan, null, 2) + "\n");
        }
      }
      if (learned.has(name)) await trial(name, "replay", i + 1, "clean", learned.get(name));
    }
  }
  for (const fault of mutations) {
    for (const mode of ["mcp", "batch", "replay"] as const)
      await trial(
        fault.task,
        mode,
        1,
        fault.version,
        mode === "replay" ? learned.get(fault.task) : undefined,
      );
  }
  for (const mode of ["replay", "repair"] as const)
    await trial("remove", mode, 1, "rename", learned.get("remove"));
} finally {
  await browser.close();
  server.close();
}
