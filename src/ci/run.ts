import { readFileSync } from "node:fs";
import { history, loadHistory, fixture } from "./data.ts";
import { query } from "./tools.ts";
import { report, reports } from "./reports.ts";

const [name, path = fixture, id] = process.argv.slice(2);
if (!name)
  throw Error(
    "Use pnpm ci:run priorities|triage|latency|lookup|file.js.txt [snapshot.json] [runID]",
  );
const data = loadHistory(path);
const db = history(data);
const kind = reports.safeParse(name);
const answer = kind.success
  ? report(db, kind.data, Number(id))
  : await query(db, readFileSync(name, "utf8"));
console.log(
  JSON.stringify(
    {
      repo: data.repo,
      captured: data.captured,
      runs: data.runs.length,
      failedJobs: data.jobs.length,
      answer,
    },
    null,
    2,
  ),
);
