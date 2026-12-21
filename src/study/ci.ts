import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ask, focusedInstruction, readTrace, type Strategy } from "../ci/ask.ts";
import { history, loadHistory, fixture } from "../ci/data.ts";
import { report, reports, type Report } from "../ci/reports.ts";
import { InferenceTimeout, inferenceTimeout } from "../model.ts";
import assert from "node:assert/strict";

if (!process.argv.includes("--live"))
  throw Error("Use --live to spend model quota on the public snapshot");
const naming = process.argv.includes("--naming");
const large = process.argv.includes("--large") || naming;
const followUp = process.argv.includes("--focused");
if (large && followUp) throw Error("The large study already includes focused runs");
const rounds = Number(process.env.ROUNDS ?? (large ? 4 : 3));
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) throw Error("Use 1–5 rounds");
const path = large ? "docs/code-mode/earlier.json" : fixture;
const db = history(loadHistory(path));
const lookup = large ? db.runs({ conclusion: "failure" })[0].id : 50704504226;
const questions: Record<Report, string> = {
  lookup: `Did run ${lookup} fail? Return {"id":number,"conclusion":string}.`,
  priorities:
    'Which failed job name occurs most often, and which accounts for the most total failed job seconds? Group by exact name. Break ties by name ascending. For both winners include number of failed jobs and summed seconds. Return {"byCount":{"name":string,"count":number,"seconds":number},"byTime":{"name":string,"count":number,"seconds":number}}.',
  triage:
    'Where should we start investigating repeated failures? Group runs by workflowId. Count only success or failure as attempts. Include workflows with at least 4 attempts and at least one failed run. Sum failed job seconds for each workflow by joining job runId to run id. Count a failed run once even if several jobs failed. Return [{"workflowId":number,"attempts":number,"failures":number,"failedJobSeconds":number}] sorted by failedJobSeconds descending then workflowId ascending.',
  latency:
    'Which 3 workflows have the slowest p95 among successful runs? Group by workflowId, use only successes, require at least 4 successes. Compute p50 and p95 from run seconds using nearest rank (sorted ascending, 1-based index ceil(p*n)). Return [{"workflowId":number,"successes":number,"p50":number,"p95":number}] sorted by p95 descending then workflowId ascending, at most 3.',
};
const out =
  process.env.QA_RESUME ??
  join(
    "artifacts",
    (naming ? "naming-ci-" : large ? "large-ci-" : followUp ? "focused-ci-" : "code-ci-") +
      Date.now(),
  );
mkdirSync(out, { recursive: true });
console.log(out);
const expected = Object.fromEntries(
  reports.options.map((kind) => [kind, report(db, kind, lookup)]),
);
const results: ((
  | Awaited<ReturnType<typeof ask>>
  | {
      status: "timeout";
      tokens: null;
      usage: null;
      calls: unknown[];
      answer: null;
      ms: number;
    }
) & {
  id: string;
  mode: Strategy;
  kind: Report;
  round: number;
  correct: boolean;
})[] = [];
if (process.env.QA_RESUME) {
  const partial = JSON.parse(readFileSync(join(out, "results.json"), "utf8"));
  assert.equal(partial.rounds, rounds);
  assert.deepEqual(partial.questions, questions);
  assert.deepEqual(partial.expected, expected);
  assert.equal(partial.focusedInstruction, followUp || large ? focusedInstruction : undefined);
  results.push(...partial.results);
}
const kinds: Report[] = naming ? ["triage", "latency"] : reports.options;
const order: Strategy[] = naming
  ? ["focused", "scoped"]
  : large
    ? ["direct", "code", "report", "focused"]
    : followUp
      ? ["focused"]
      : ["direct", "code", "report"];
assert(results.every((r) => kinds.includes(r.kind) && order.includes(r.mode)));
for (let i = 0; i < rounds; i++) {
  for (const [j, kind] of kinds.entries()) {
    const start = (i + j) % order.length;
    for (const mode of [...order.slice(start), ...order.slice(0, start)]) {
      const id = [kind, mode, i + 1].join("-");
      if (results.some((previous) => previous.id === id)) continue;
      const file = join(out, id + ".jsonl");
      if (existsSync(file)) throw Error("Review the interrupted trace before resuming: " + file);
      const row = await ask(questions[kind], mode, path, file).catch((e) => {
        if (!(e instanceof InferenceTimeout)) throw e;
        return {
          status: "timeout" as const,
          tokens: null,
          usage: null,
          calls: readTrace(file),
          answer: null,
          ms: inferenceTimeout,
        };
      });
      const correct = row.calls.length > 0 && isDeepStrictEqual(row.answer, expected[kind]);
      results.push({ id, mode, kind, round: i + 1, correct, ...row });
      writeFileSync(
        join(out, "results.json"),
        JSON.stringify(
          {
            rounds,
            questions,
            expected,
            focusedInstruction: followUp || large ? focusedInstruction : undefined,
            results,
          },
          null,
          2,
        ) + "\n",
      );
      console.log(
        id,
        correct ? "ok" : "miss",
        row.tokens,
        row.usage?.ms ?? "timeout",
        row.calls.length,
      );
    }
  }
}
