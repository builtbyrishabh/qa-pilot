import { z } from "zod";
import { execute } from "../sandbox.ts";
import { jobFilter, runFilter, type History } from "./data.ts";

export const modes = z.enum(["direct", "code", "report", "scoped"]);
export const toolNames = {
  direct: ["runs", "failed_jobs"],
  code: ["execute"],
  scoped: ["execute"],
  report: ["report"],
};
const request = z.discriminatedUnion("tool", [
  z.strictObject({ tool: z.literal("runs"), args: runFilter }),
  z.strictObject({ tool: z.literal("failed_jobs"), args: jobFilter }),
]);
export function query(db: History, source: string, onCall?: (tool: string, rows: number) => void) {
  return execute(
    source,
    `
    const runs=(args={})=>call({tool:"runs",args});
    const failedJobs=(args={})=>call({tool:"failed_jobs",args});
    const ci=Object.freeze({runs,failedJobs});
  `,
    async (input) => {
      const req = request.parse(input);
      const rows = req.tool === "runs" ? db.runs(req.args) : db.failedJobs(req.args);
      onCall?.(req.tool, rows.length);
      return rows;
    },
  );
}
