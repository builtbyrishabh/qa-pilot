import { appendFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { history, loadHistory, runFilter, jobFilter } from "./data.ts";
import { report, reports } from "./reports.ts";
import { modes, query } from "./tools.ts";

const [modeArg = "scoped", path, trace] = process.argv.slice(2);
const mode = modes.parse(modeArg);
const db = history(loadHistory(path));
const server = new McpServer({ name: "ci-history", version: "0.1.0" });
const annotations = { readOnlyHint: true, openWorldHint: false };
const listRuns =
  "Runs as {id,workflowId,conclusion,seconds}. Optional exact filters id and conclusion. Seconds span run start to last update.";
const listJobs =
  "Failed jobs as {id,runId,name,seconds} from failed runs. Optional runId filter. Seconds span job start to completion.";
function log(data: object) {
  if (trace) appendFileSync(trace, JSON.stringify(data) + "\n");
}
function reply(tool: string, args: object, data: unknown, reads?: object[]) {
  const text = JSON.stringify(data);
  log({
    tool,
    args,
    chars: text.length,
    rows: Array.isArray(data) ? data.length : undefined,
    reads,
  });
  return { content: [{ type: "text" as const, text }] };
}
if (mode === "direct") {
  server.registerTool(
    "runs",
    { description: listRuns, inputSchema: runFilter, annotations },
    async (args) => reply("runs", args, db.runs(args)),
  );
  server.registerTool(
    "failed_jobs",
    { description: listJobs, inputSchema: jobFilter, annotations },
    async (args) => reply("failed_jobs", args, db.failedJobs(args)),
  );
} else if (mode === "code" || mode === "scoped") {
  const prefix = mode === "scoped" ? "ci." : "";
  server.registerTool(
    "execute",
    {
      description: `Compute on a read-only snapshot. Supply the body of a synchronous JavaScript function. Return a compact JSON value with return. No network, imports or console. ${prefix}runs({id?,conclusion?} = {}) — ${listRuns} ${prefix}failedJobs({runId?} = {}) — ${listJobs}`,
      inputSchema: z.strictObject({ source: z.string().max(12000) }),
      annotations,
    },
    async (args) => {
      const reads: { tool: string; rows: number }[] = [];
      try {
        const result = await query(db, args.source, (tool, rows) => reads.push({ tool, rows }));
        return reply("execute", args, result, reads);
      } catch (e) {
        const error = e instanceof Error ? e.message.slice(0, 300) : "Program failed";
        log({ tool: "execute", args, reads, error });
        return { isError: true, content: [{ type: "text", text: error }] };
      }
    },
  );
} else {
  server.registerTool(
    "report",
    {
      description:
        "Fixed reports. lookup = run id and conclusion, requires id. priorities = top failed job names by frequency and total seconds. triage = workflows with failures and >=4 successes+failures, ordered by failed job seconds. latency = top 3 workflows by successful p95 duration, >=4 successes, nearest ranks.",
      inputSchema: z.strictObject({ kind: reports, id: z.int().positive().optional() }),
      annotations,
    },
    async (args) => reply("report", args, report(db, args.kind, args.id)),
  );
}
await server.connect(new StdioServerTransport());
