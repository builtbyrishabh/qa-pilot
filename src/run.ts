import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Browser, Page } from "playwright";
import { compact, microsoft } from "./observe.ts";
import { predict, type Usage, tokens } from "./model.ts";
import {
  fingerprint,
  localOrigin,
  validate,
  type Action,
  type Checks,
  type Recipe,
  type Spec,
} from "./spec.ts";

export type Mode =
  "code" | "code-replay" | "mcp" | "full-batch" | "compact" | "batch" | "replay" | "repair";
export type Step = {
  step: number;
  action?: Action;
  decision?: number;
  ms: number;
  shot: string;
  issue?: string;
};
export type Run = {
  task: string;
  mode: Mode;
  passed: boolean;
  ms: number;
  tokens: number;
  usage: Usage[];
  steps: Step[];
  observations: number[];
  issue?: string;
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textbox = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

async function mismatch(page: Page, c: Checks) {
  for (const name of c.buttons ?? [])
    if (!(await button(page, name).isVisible())) return "Missing button: " + name;
  for (const name of c.absent ?? [])
    if (await button(page, name).count()) return "Unexpected button: " + name;
  for (const text of c.see ?? [])
    if (!(await page.getByText(text, { exact: true }).isVisible())) return "Missing text: " + text;
  for (const text of c.gone ?? [])
    if (await page.getByText(text, { exact: true }).filter({ visible: true }).count())
      return "Unexpected text: " + text;
  if (c.value) {
    const box = textbox(page, c.value.name);
    if (!(await box.isVisible()) || (await box.inputValue()) !== c.value.text)
      return "Incorrect field: " + c.value.name;
  }
  if (c.buttonCount) {
    const { prefix, total } = c.buttonCount;
    const found = await page
      .getByRole("button", { name: new RegExp("^" + RegExp.escape(prefix)) })
      .count();
    if (found !== total)
      return "Expected " + total + " buttons starting with " + prefix + " but found " + found;
  }
}

async function check(page: Page, checks: Checks) {
  const end = performance.now() + 2000;
  let issue;
  do {
    issue = await mismatch(page, checks);
    if (!issue) return;
    await wait(60);
  } while (performance.now() < end);
  throw Error(issue);
}
async function perform(page: Page, a: Action) {
  if (a.op === "reload") {
    await page.reload({ waitUntil: "domcontentloaded" });
    return;
  }
  if (a.op === "fill") await textbox(page, a.name).fill(a.value);
  else await button(page, a.name).click();
}
export function toRecipe(task: Spec, result: Run): Recipe {
  if (!result.passed || result.task !== task.name)
    throw Error("Only a fully checked run can be saved");
  const plan = {
    specHash: fingerprint(task),
    actions: result.steps.flatMap((s) => (s.action ? [s.action] : [])),
  };
  validate(task, plan);
  return plan;
}
export async function run(
  browser: Browser,
  url: string,
  task: Spec,
  mode: Mode,
  out: string,
  plan?: Recipe,
  program?: string,
  map?: string[],
): Promise<Run> {
  const origin = localOrigin(url);
  if ((mode === "code-replay") !== (program !== undefined))
    throw Error("Only code-replay takes a saved program");
  const batch = mode === "batch" || mode === "full-batch";
  if (mode === "replay" || mode === "repair") {
    if (!plan) throw Error("Missing recipe");
    validate(task, plan);
  } else if (plan) throw Error("A learning run cannot use a recipe");
  mkdirSync(out, { recursive: true });
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const result: Run = {
    task: task.name,
    mode,
    passed: false,
    ms: 0,
    tokens: 0,
    usage: [],
    steps: [],
    observations: [],
  };
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
    acceptDownloads: false,
    reducedMotion: "reduce",
  });
  await context.route("**/*", (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  );
  await context.routeWebSocket("**/*", (ws) => ws.close());
  const page = await context.newPage();
  page.setDefaultTimeout(2500);
  page.setDefaultNavigationTimeout(10000);
  const screen = async (s: Step) => {
    await page.screenshot({
      path: join(out, s.shot),
      animations: "disabled",
      fullPage: true,
      timeout: 5000,
    });
    s.ms = elapsed();
  };
  let connection: Awaited<ReturnType<typeof microsoft>> | undefined;
  let current: Step = { step: 0, ms: 0, shot: "00.png" };
  result.steps.push(current);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await check(page, task.ready);
    await screen(current);
    if (mode === "mcp" || mode === "full-batch") connection = await microsoft(page);
    const history: string[] = [];
    const queue: Action[] = [];
    function begin(i: number) {
      current = { step: i + 1, ms: 0, shot: String(i + 1).padStart(2, "0") + ".png" };
      result.steps.push(current);
    }
    async function apply(i: number, a: Action) {
      const step = task.steps[i];
      current.action = a;
      if (plan) {
        const old = plan.actions[i];
        if (old.op === "fill" && a.op === "fill" && old.value !== a.value)
          throw Error("Repair cannot change input data");
      }
      if (step.op !== a.op) throw Error("Expected operation: " + step.op);
      await perform(page, a);
      await check(page, step.expect);
      await screen(current);
      if (mode === "replay" && map) {
        const controls = compact(await page.locator("body").ariaSnapshot()).split("\n");
        for (const c of controls) if (c && !map.includes(c)) map.push(c);
      }
      history.push(JSON.stringify(a));
    }
    if (mode === "code" || mode === "code-replay") {
      const { drive, generateProgram } = await import("./program.ts");
      if (mode === "code") {
        const view = compact(await page.locator("body").ariaSnapshot());
        result.observations.push(view.length);
        current.decision = 1;
        program = await generateProgram(task, view, result.usage, map);
      }
      writeFileSync(join(out, "program.js.txt"), program!);
      await drive(program!, page, task, async (i, a) => {
        begin(i);
        await apply(i, a);
      });
    } else {
      for (const [i] of task.steps.entries()) {
        begin(i);
        let a = plan?.actions[i] ?? queue.shift();
        if (a && a.op !== "reload" && (mode === "repair" || batch)) {
          const control = a.op === "click" ? button(page, a.name) : textbox(page, a.name);
          if (!(await control.count())) a = undefined;
        }
        if (!a) {
          if (mode === "replay") throw Error("Missing action");
          const view = connection
            ? await connection.snapshot()
            : compact(await page.locator("body").ariaSnapshot());
          current.decision = result.usage.length + 1;
          result.observations.push(view.length);
          queue.length = 0;
          queue.push(...(await predict(task, i, view, batch, result.usage, history)));
          a = queue.shift()!;
        }
        await apply(i, a);
      }
    }
    result.passed = true;
  } catch (e) {
    result.issue = current.issue =
      e instanceof Error ? e.message.split("\n")[0] : "Execution error";
    await screen(current).catch(() => {
      current.shot = "";
      current.ms = elapsed();
    });
  } finally {
    await connection?.close();
    await context.close();
  }
  result.ms = elapsed();
  result.tokens = result.usage.reduce((sum, u) => sum + tokens(u), 0);
  writeFileSync(join(out, "run.json"), JSON.stringify(result, null, 2) + "\n");
  return result;
}
