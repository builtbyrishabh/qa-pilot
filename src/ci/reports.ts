import { z } from "zod";
import type { History } from "./data.ts";

export const reports = z.enum(["lookup", "priorities", "triage", "latency"]);
export type Report = z.infer<typeof reports>;
export function report(db: History, kind: Report, id?: number) {
  if (kind === "lookup") {
    if (!id) throw Error("Supply the run id");
    const [run] = db.runs({ id });
    return run ? { id: run.id, conclusion: run.conclusion } : null;
  }
  const jobs = db.failedJobs();
  if (kind === "priorities") {
    const stats = Array.from(
      Map.groupBy(jobs, (j) => j.name),
      ([name, rows]) => ({
        name,
        count: rows.length,
        seconds: rows.reduce((sum, j) => sum + j.seconds, 0),
      }),
    );
    stats.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return {
      byCount: stats.toSorted((a, b) => b.count - a.count)[0] ?? null,
      byTime: stats.toSorted((a, b) => b.seconds - a.seconds)[0] ?? null,
    };
  }
  const completed = db
    .runs()
    .filter((r) => r.conclusion === "success" || r.conclusion === "failure");
  const groups = Array.from(Map.groupBy(completed, (r) => r.workflowId));
  if (kind === "triage") {
    return groups
      .flatMap(([workflowId, rows]) => {
        const failures = new Set(rows.filter((r) => r.conclusion === "failure").map((r) => r.id));
        if (!failures.size || rows.length < 4) return [];
        const failedJobSeconds = jobs.reduce(
          (sum, j) => sum + (failures.has(j.runId) ? j.seconds : 0),
          0,
        );
        return [{ workflowId, attempts: rows.length, failures: failures.size, failedJobSeconds }];
      })
      .sort((a, b) => b.failedJobSeconds - a.failedJobSeconds || a.workflowId - b.workflowId);
  }
  return groups
    .flatMap(([workflowId, rows]) => {
      const times = rows
        .filter((r) => r.conclusion === "success")
        .map((r) => r.seconds)
        .sort((a, b) => a - b);
      if (times.length < 4) return [];
      const rank = (p: number) => times[Math.ceil(times.length * p) - 1];
      return [{ workflowId, successes: times.length, p50: rank(0.5), p95: rank(0.95) }];
    })
    .sort((a, b) => b.p95 - a.p95 || a.workflowId - b.workflowId)
    .slice(0, 3);
}
