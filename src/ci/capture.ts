import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { z } from "zod";
import { history, repository, snapshot } from "./data.ts";

function get(endpoint: string, query: string, pages = false): unknown {
  const text = execFileSync(
    "gh",
    [
      "api",
      "--hostname",
      "github.com",
      endpoint,
      ...(pages ? ["--paginate"] : []),
      "--jq",
      pages ? query + " | @json" : query,
    ],
    {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return pages
    ? text
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : JSON.parse(text);
}
const repo = repository.parse(process.argv[2]);
if (get("repos/" + repo, '.visibility=="public"') !== true)
  throw Error("Use a public GitHub repository");
const pages = z.coerce
  .number()
  .int()
  .min(1)
  .max(5)
  .parse(process.argv[3] ?? 1);
const before = z.iso.datetime().optional().parse(process.argv[4]);
const cutoff = before ? "&created=" + encodeURIComponent("<" + before) : "";
const runs = [];
for (let page = 1; page <= pages; page++) {
  const rows = z
    .array(snapshot.shape.runs.element)
    .parse(
      get(
        `repos/${repo}/actions/runs?branch=main&status=completed&per_page=100&page=${page}${cutoff}`,
        "[.workflow_runs[] | {id,workflowId:.workflow_id,conclusion,started:.run_started_at,updated:.updated_at}]",
      ),
    );
  runs.push(...rows);
  if (rows.length < 100) break;
}
const jobs = [];
for (const run of runs.filter((r) => r.conclusion === "failure")) {
  const rows = get(
    `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`,
    `[.jobs[] | select(.conclusion=="failure") | {id,runId:.run_id,name,started:.started_at,completed:.completed_at}]`,
    true,
  );
  jobs.push(...z.array(snapshot.shape.jobs).parse(rows).flat());
}
const data = snapshot.parse({ repo, captured: new Date().toISOString().slice(0, 10), runs, jobs });
history(data);
mkdirSync("artifacts", { recursive: true });
const path = "artifacts/history-" + Date.now() + ".json";
writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
console.log(path, runs.length, "runs", jobs.length, "failed jobs");
