import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const id = z.int().positive();
const time = z.iso.datetime();
export const repository = z.string().regex(/^[\w.-]+\/[\w.-]+$/);
export const snapshot = z.strictObject({
  repo: repository,
  captured: z.iso.date(),
  runs: z
    .array(
      z.strictObject({
        id,
        workflowId: id,
        conclusion: z.string(),
        started: time,
        updated: time,
      }),
    )
    .min(1),
  jobs: z.array(
    z.strictObject({
      id,
      runId: id,
      name: z.string(),
      started: time,
      completed: time,
    }),
  ),
});
export type Snapshot = z.infer<typeof snapshot>;
export const fixture = fileURLToPath(new URL("../../docs/code-mode/history.json", import.meta.url));
export function loadHistory(path = fixture) {
  return snapshot.parse(JSON.parse(readFileSync(path, "utf8")));
}
function seconds(start: string, end: string) {
  const span = (Date.parse(end) - Date.parse(start)) / 1000;
  if (span < 0) throw Error("Negative duration in snapshot");
  return span;
}
export const runFilter = z.strictObject({ id: id.optional(), conclusion: z.string().optional() });
export const jobFilter = z.strictObject({ runId: id.optional() });
export function history(data: Snapshot) {
  const runs = data.runs.map(({ id, workflowId, conclusion, started, updated }) => ({
    id,
    workflowId,
    conclusion,
    seconds: seconds(started, updated),
  }));
  const jobs = data.jobs.map(({ id, runId, name, started, completed }) => ({
    id,
    runId,
    name,
    seconds: seconds(started, completed),
  }));
  if (
    new Set(runs.map((r) => r.id)).size !== runs.length ||
    new Set(jobs.map((j) => j.id)).size !== jobs.length
  )
    throw Error("Duplicate ID in snapshot");
  const failures = new Set(runs.filter((r) => r.conclusion === "failure").map((r) => r.id));
  if (jobs.some((j) => !failures.has(j.runId))) throw Error("Unmatched failed job");
  return {
    runs({ id, conclusion }: z.infer<typeof runFilter> = {}) {
      return runs.filter(
        (r) =>
          (id === undefined || id === r.id) &&
          (conclusion === undefined || conclusion === r.conclusion),
      );
    },
    failedJobs({ runId }: z.infer<typeof jobFilter> = {}) {
      return jobs.filter((j) => runId === undefined || runId === j.runId);
    },
  };
}
export type History = ReturnType<typeof history>;
