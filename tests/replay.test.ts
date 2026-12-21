import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { loadSuite } from "../src/suite.ts";
import { demo } from "../src/demo.ts";
import { mutations } from "../src/cases.ts";
import { run, toRecipe } from "../src/run.ts";
import { report } from "../src/report.ts";
import { validate, localOrigin, spec, action } from "../src/spec.ts";

const { checks } = loadSuite();
test("contracts fail closed", () => {
  const { task, plan } = checks[0];
  assert.throws(() => validate({ ...task, goal: "Different outcome" }, plan));
  assert.throws(() => validate(task, { ...plan, actions: [] }));
  assert.throws(() => action.parse({ op: "click", name: "OK", script: "hello" }));
  assert.throws(() => spec.parse({ ...task, ready: { gone: ["Spinner"] } }));
  for (const bad of [
    "https://example.org",
    "http://localhost.example.org",
    "http://guest@localhost",
    "file:///tmp/a",
  ])
    assert.throws(() => localOrigin(bad));
});

test("real browser verification", async (t) => {
  const d = await demo(),
    browser = await chromium.launch();
  t.after(async () => {
    d.close();
    await browser.close();
  });
  for (const { task, plan } of checks) {
    await t.test(task.name, async () => {
      const out = join("artifacts", "ci", task.name);
      const r = await run(browser, d.url, task, "replay", out, plan);
      report(out, task, r);
      assert.ok(r.passed, r.issue);
      assert.equal(r.tokens, 0);
      assert.deepEqual(toRecipe(task, r), plan);
      assert.equal(r.steps.length, task.steps.length + 1);
      for (const step of r.steps) {
        assert.ok(existsSync(join(out, step.shot)));
        assert.equal(readFileSync(join(out, step.shot))[0], 137);
      }
    });
  }
  for (const fault of mutations) {
    await t.test("caught " + fault.version, async () => {
      const { task, plan } = checks.find((x) => x.task.name === fault.task)!;
      const out = join("artifacts", "ci", fault.version);
      const result = await run(
        browser,
        d.url + "?version=" + fault.version,
        task,
        "replay",
        out,
        plan,
      );
      report(out, task, result);
      assert.equal(result.passed, false);
      assert.equal(result.steps.at(-1)?.step, fault.step);
      assert.equal(result.issue, fault.error);
      assert.throws(() => toRecipe(task, result));
    });
  }
});
