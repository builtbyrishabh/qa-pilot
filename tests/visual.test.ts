import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { loadSuite } from "../src/suite.ts";
import { demo } from "../src/demo.ts";
import { run } from "../src/run.ts";
import { compare } from "../src/compare.ts";
test("visual control catches an invisible confirmation button that functional replay clicks", async (t) => {
  const { task, plan } = loadSuite().checks.find((c) => c.task.name === "remove")!;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  mkdirSync("artifacts/ci", { recursive: true });
  const dir = mkdtempSync("artifacts/ci/visual-");
  const html = readFileSync("examples/library.html", "utf8");
  for (const version of ["original", "repeat", "transparent"]) {
    const hidden = version === "transparent" ? "<style>#confirm{opacity:0}</style>" : "";
    const server = await demo(0, Buffer.from(html + hidden));
    try {
      const r = await run(browser, server.url, task, "replay", join(dir, version), plan);
      assert.equal(r.passed, true, r.issue);
      assert.equal(r.tokens, 0);
    } finally {
      server.close();
    }
  }
  const check = (candidate: string) =>
    compare(join(dir, "original"), join(dir, candidate), join(dir, candidate + "-diff"));
  assert.deepEqual(check("repeat"), []);
  const changes = check("transparent");
  console.log(dir, changes);
  assert.deepEqual(
    changes.map((c) => c.step),
    [2, 4],
  );
  assert.ok(changes.every((c) => c.pixels !== null && c.pixels > 100));
});
