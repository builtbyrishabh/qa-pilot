import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { execute } from "../src/sandbox.ts";
import { query } from "../src/ci/tools.ts";
import { history, loadHistory } from "../src/ci/data.ts";
import { report } from "../src/ci/reports.ts";
import { loadTask } from "../src/spec.ts";
import { demo } from "../src/demo.ts";
import { run } from "../src/run.ts";
import type { BrowserTrial } from "../src/study/evidence.ts";

const db = history(loadHistory());
test("programs have only the JSON bridge and cannot hide rejected requests", async () => {
  assert.deepEqual(
    await query(db, "return [typeof process,typeof require,typeof fetch,typeof document]"),
    Array(4).fill("undefined"),
  );
  await assert.rejects(
    query(db, 'try {runs({path:"/tmp"})} catch {} return true;'),
    /Unrecognized key/,
  );
  await assert.rejects(
    execute("call({});call({});", "", async () => null, 1),
    /budget/,
  );
  await assert.rejects(query(db, "while(true){}"), /interrupted/);
  await assert.rejects(query(db, 'return "x".repeat(33000);'), /smaller result/);
  await assert.rejects(query(db, "let ="), { name: "SyntaxError" });
  assert.equal(await query(db, "return runs().length"), 100);
});

test("the direct and code tools use the same snapshot and expose only the configured methods", async (t) => {
  for (const [mode, names, tool, args] of [
    ["direct", ["failed_jobs", "runs"], "runs", { id: 50704504226 }],
    ["code", ["execute"], "execute", { source: "return runs({id:50704504226});" }],
    [
      "scoped",
      ["execute"],
      "execute",
      { source: "const runs=ci.runs({id:50704504226}); return runs;" },
    ],
    ["report", ["report"], "report", { kind: "lookup", id: 50704504226 }],
  ] as const) {
    const client = new Client({ name: "test-ci", version: "1" });
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: ["src/ci/server.ts", mode] }),
    );
    t.after(() => client.close());
    assert.deepEqual((await client.listTools()).tools.map((x) => x.name).sort(), names);
    const result = await client.callTool({ name: tool, arguments: args });
    const value =
      mode === "report" ? { id: 50704504226, conclusion: "failure" } : db.runs({ id: 50704504226 });
    assert.deepEqual(result.content, [{ type: "text", text: JSON.stringify(value) }]);
    if (mode === "code") {
      const bad = await client.callTool({
        name: tool,
        arguments: { source: "return fetch('file:///tmp')" },
      });
      assert.equal(bad.isError, true);
    }
  }
});

test("real CI triage counts distinct runs, preserves ties, and covers no recurring failures", async () => {
  const source = readFileSync("examples/investigate.js.txt", "utf8");
  assert.deepEqual(report(db, "priorities"), {
    byCount: { name: "merge-reports", count: 12, seconds: 283 },
    byTime: { name: "Android - ubuntu-large", count: 4, seconds: 12180 },
  });
  assert.deepEqual(await query(db, source), {
    name: "Android - ubuntu-large",
    failedRuns: 4,
    seconds: 12180,
    examples: [50584332390, 50584358171],
  });
  const vite = history(loadHistory("docs/code-mode/vite.json"));
  assert.deepEqual(report(vite, "triage"), [
    { workflowId: 6990137, attempts: 11, failures: 2, failedJobSeconds: 276 },
  ]);
  assert.equal(await query(vite, source), null);
  const empty = history(loadHistory("docs/code-mode/vscode.json"));
  assert.deepEqual(report(empty, "priorities"), { byCount: null, byTime: null });
  assert.equal(await query(empty, source), null);
  const fixture = loadHistory();
  assert.throws(
    () => history({ ...fixture, jobs: [...fixture.jobs, fixture.jobs[0]] }),
    /Duplicate/,
  );
  assert.throws(
    () => history({ ...fixture, jobs: [{ ...fixture.jobs[0], runId: 1 }] }),
    /Unmatched/,
  );
});

test("frozen browser code repeats the label failure and the mapped success without inference", async (t) => {
  const { results }: { results: BrowserTrial[] } = JSON.parse(
    readFileSync("docs/code-mode/browser.json", "utf8"),
  );
  const browser = await chromium.launch(),
    local = await demo();
  t.after(async () => {
    local.close();
    await browser.close();
  });
  const task = loadTask("examples/remove.json");
  for (const [name, path, ok] of [
    ["code", "", "cancel"],
    ["mapped", "", true],
    ["mapped", "?version=rename", "Keep source"],
  ] as const) {
    const trial = results.find((x) => x.id === "remove-clean-" + name + "-1");
    assert.ok(trial?.program);
    const r = await run(
      browser,
      local.url + path,
      task,
      "code-replay",
      "artifacts/code-check/" + name + (path ? "-rename" : ""),
      undefined,
      trial.program,
    );
    assert.equal(r.tokens, 0);
    assert.equal(r.passed, ok === true);
    if (ok !== true) assert.ok(r.issue?.includes(ok), r.issue);
  }
});
