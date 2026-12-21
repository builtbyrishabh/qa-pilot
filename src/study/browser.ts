import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { demo } from "../demo.ts";
import { loadTask, recipe } from "../spec.ts";
import { run, type Mode, type Run } from "../run.ts";
import { journeys, mutations } from "../cases.ts";

if (!process.argv.includes("--live"))
  throw Error("Use --live to spend model quota on the local demo");
const rounds = Number(process.env.ROUNDS ?? 3);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) throw Error("Use 1–5 rounds");
const out = join("artifacts", "code-ui-" + Date.now());
mkdirSync(out, { recursive: true });
console.log(out);
const browser = await chromium.launch();
const base = readFileSync("examples/library.html", "utf8");
const row = async (
  name: string,
  variant: string,
  arm: string,
  round: number,
  mode: Mode,
  program?: string,
  map?: string[],
) => {
  const task = loadTask("examples/" + name + ".json");
  const id = [name, variant, arm, round].join("-");
  const dir = join(out, id);
  const html =
    variant === "layout"
      ? base.replace(
          "</style>",
          "footer{flex-direction:row-reverse} #cards{grid-template-columns:1fr} </style>",
        )
      : variant === "copy"
        ? base.replace(">Keep source<", ">Leave in library<")
        : base;
  const fixture = await demo(0, Buffer.from(html));
  try {
    const plan =
      mode === "replay"
        ? recipe.parse(JSON.parse(readFileSync("examples/" + name + ".recipe.json", "utf8")))
        : undefined;
    const r = await run(
      browser,
      fixture.url + (variant === "clean" ? "" : "?version=" + variant),
      task,
      mode,
      dir,
      plan,
      program,
      map,
    );
    const source = join(dir, "program.js.txt");
    const code = existsSync(source) ? readFileSync(source, "utf8") : undefined;
    const fault = mutations.find((m) => m.version === variant);
    const correct = fault
      ? !r.passed && r.issue === fault.error && r.steps.at(-1)?.step === fault.step
      : r.passed;
    results.push({
      id,
      variant,
      arm,
      round,
      correct,
      program: code,
      map: arm === "map" ? map : undefined,
      result: r,
    });
    writeFileSync(join(out, "browser.json"), JSON.stringify({ rounds, results }, null, 2) + "\n");
    console.log(id, correct ? "ok" : "miss", r.tokens, r.ms, r.issue ?? "");
    if (r.issue?.includes("Planner unavailable")) throw Error("Model unavailable");
    return code;
  } finally {
    fixture.close();
  }
};
const results: {
  id: string;
  variant: string;
  arm: string;
  round: number;
  correct: boolean;
  program?: string;
  map?: string[];
  result: Run;
}[] = [];
try {
  for (const name of journeys) {
    const map: string[] = [];
    await row(name, "clean", "map", 0, "replay", undefined, map);
    const sources: { code: string; round: number; arm: string }[] = [];
    const arms = ["batch", "code", "mapped"];
    for (let i = 0; i < rounds; i++) {
      for (const arm of [...arms.slice(i % 3), ...arms.slice(0, i % 3)]) {
        const code = await row(
          name,
          "clean",
          arm,
          i + 1,
          arm === "batch" ? "batch" : "code",
          undefined,
          arm === "mapped" ? map : undefined,
        );
        if (code) sources.push({ code, round: i + 1, arm });
      }
    }
    const changes = name === "remove" ? ["layout", "rename", "copy"] : [];
    const faults = mutations.filter((m) => m.task === name).map((m) => m.version);
    for (const change of [...changes, ...faults]) {
      await row(name, change, "recipe", 0, "replay");
      for (const s of sources) await row(name, change, s.arm, s.round, "code-replay", s.code);
    }
  }
} finally {
  await browser.close();
}
