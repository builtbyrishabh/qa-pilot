import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadHistory, history, type Snapshot } from "../src/ci/data.ts";
import { query } from "../src/ci/tools.ts";
import { reports, type Report } from "../src/ci/reports.ts";
import { reuse } from "../src/study/reuse.ts";
import type { BrowserTrial } from "../src/study/evidence.ts";
import { tokens, type Usage } from "../src/model.ts";
import { mutations } from "../src/cases.ts";

const folder = "docs/code-mode/";
function read(name: string) {
  return JSON.parse(readFileSync(folder + name + ".json", "utf8"));
}

// Recompute the answer key independently from ISO timestamps, without the server's reporting code.
function answerKey(data: Snapshot, id: number) {
  const db = new DatabaseSync(":memory:");
  try {
    db.prepare(
      `CREATE TABLE runs AS SELECT value->>'id' id,value->>'workflowId' workflowId,
      value->>'conclusion' conclusion, unixepoch(value->>'updated')-unixepoch(value->>'started') seconds
      FROM json_each(?)`,
    ).run(JSON.stringify(data.runs));
    db.prepare(
      `CREATE TABLE jobs AS SELECT value->>'runId' runId,value->>'name' name,
      unixepoch(value->>'completed')-unixepoch(value->>'started') seconds FROM json_each(?)`,
    ).run(JSON.stringify(data.jobs));
    const top = (field: "seconds" | "count") =>
      db
        .prepare(
          `SELECT name, count(*) count, sum(seconds) seconds FROM jobs
      GROUP BY name ORDER BY ${field} DESC,name LIMIT 1`,
        )
        .get() ?? null;
    const key = {
      lookup: db.prepare("SELECT id,conclusion FROM runs WHERE id=?").get(id),
      priorities: { byCount: top("count"), byTime: top("seconds") },
      triage: db
        .prepare(
          `WITH failed AS (SELECT runId,sum(seconds) runtime FROM jobs GROUP BY runId)
        SELECT workflowId,count(*) attempts,sum(conclusion='failure') failures,coalesce(sum(runtime),0) failedJobSeconds
        FROM runs LEFT JOIN failed ON id=runId WHERE conclusion IN ('success','failure')
        GROUP BY workflowId HAVING attempts>=4 AND failures>=1 ORDER BY failedJobSeconds DESC,workflowId`,
        )
        .all(),
      latency: db
        .prepare(
          `WITH ranked AS (
        SELECT workflowId,seconds,row_number() OVER(PARTITION BY workflowId ORDER BY seconds) position,
        count(*) OVER(PARTITION BY workflowId) successes FROM runs WHERE conclusion='success'
      ) SELECT workflowId,successes,
          min(seconds) FILTER(WHERE position*2>=successes) p50,
          min(seconds) FILTER(WHERE position*100>=95*successes) p95
        FROM ranked WHERE successes>=4 GROUP BY workflowId ORDER BY p95 DESC, workflowId LIMIT 3`,
        )
        .all(),
    };
    return JSON.parse(JSON.stringify(key));
  } finally {
    db.close();
  }
}
type Study = {
  rounds: number;
  questions: Record<Report, string>;
  expected: Record<Report, unknown>;
  results: {
    id: string;
    mode: string;
    kind: Report;
    round: number;
    correct: boolean;
    answer: unknown;
    status?: string;
    ms?: number;
    usage: Usage | null;
    tokens: number | null;
    calls: {
      tool: string;
      args: { source?: string };
      error?: string;
      chars?: number;
      reads?: { tool: string; rows: number }[];
    }[];
  }[];
};
for (const [name, file, strategies] of [
  ["ci", "history", ["direct", "code", "report"]],
  ["focused", "history", ["focused"]],
  ["large", "earlier", ["direct", "code", "report", "focused"]],
  ["naming", "earlier", ["focused", "scoped"]],
] as const) {
  test(name + " results match independent SQL, tool traces and usage", async () => {
    const data = loadHistory(folder + file + ".json");
    const db = history(data);
    const study: Study = read(name);
    const id = Number(study.questions.lookup.match(/run (\d+)/)?.[1]);
    assert.ok(id);
    assert.deepEqual(study.expected, answerKey(data, id));
    const ids = new Set(study.results.map((r) => r.id));
    const questions = name === "naming" ? ["triage", "latency"] : reports.options;
    assert.equal(ids.size, study.rounds * strategies.length * questions.length);
    assert.equal(ids.size, study.results.length);
    for (const mode of strategies)
      for (const kind of questions)
        for (let i = 1; i <= study.rounds; i++) assert(ids.has([kind, mode, i].join("-")));
    for (const r of study.results) {
      assert.equal(r.id, [r.kind, r.mode, r.round].join("-"));
      assert.equal(
        r.correct,
        r.calls.length > 0 && isDeepStrictEqual(study.expected[r.kind], r.answer),
      );
      if (r.usage) {
        assert.equal(r.tokens, tokens(r.usage));
        assert.ok(r.usage.ms > 0);
      } else {
        assert.equal(r.status, "timeout");
        assert.equal(r.ms, 90000);
        assert.equal(r.tokens, null);
        assert.equal(r.correct, false);
      }
      for (const call of r.calls.filter((c) => c.tool === "execute")) {
        assert.ok(call.args.source);
        const reads: { tool: string; rows: number }[] = [];
        const output = query(db, call.args.source, (tool, rows) => reads.push({ tool, rows }));
        if (call.error) await assert.rejects(output, { message: call.error });
        else assert.equal(JSON.stringify(await output).length, call.chars);
        assert.deepEqual(reads, call.reads);
      }
    }
  });
}

test("held-out histories are disjoint and every transfer verdict is reproducible", async () => {
  const original = new Set(loadHistory().runs.map((r) => r.id));
  assert.equal(original.size, 100);
  const validation = loadHistory(folder + "earlier.json");
  assert.equal(validation.runs.length, 500);
  assert.ok(validation.runs.every((r) => !original.has(r.id)));
  const rows = await reuse();
  assert.deepEqual(rows, read("reuse"));
  for (const dataset of ["history", "earlier", "vite", "vscode"]) {
    const source = loadHistory(folder + dataset + ".json");
    const key = answerKey(source, source.runs[0].id);
    for (const row of rows.filter((r) => r.dataset === dataset)) {
      assert.equal(row.correct, "answer" in row && isDeepStrictEqual(row.answer, key[row.kind]));
    }
  }
});

test("every published UI trial points to its evidence and only the expected failure counts", () => {
  const { results }: { results: BrowserTrial[] } = read("browser");
  const ids = new Map(results.map((r) => [r.id, r]));
  assert.equal(ids.size, 100);
  const images = new Set<string>();
  for (const row of results) {
    const r = row.result;
    assert.equal(
      r.tokens,
      r.usage.reduce((s, u) => s + tokens(u), 0),
    );
    const fault = mutations.find((f) => f.version === row.variant);
    const caught = fault
      ? !r.passed && r.issue === fault.error && r.steps.at(-1)?.step === fault.step
      : r.passed;
    assert.equal(row.correct, caught);
    if (r.mode === "code-replay") assert.ok(row.sourceId && ids.get(row.sourceId)?.program);
    for (const step of r.steps) images.add(step.shot);
  }
  for (const path of images) {
    assert.match(path, /^\.\.\/frames\/[a-f0-9]{20}\.png$/);
    const digest = createHash("sha256")
      .update(readFileSync(folder + path))
      .digest("hex");
    assert.equal(path, "../frames/" + digest.slice(0, 20) + ".png");
  }
});
