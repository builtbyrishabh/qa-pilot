import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { resolve } from "node:path";
import { loadSuite, replay, root } from "./suite.ts";

const suite = loadSuite(process.env.QA_SUITE);
const server = new McpServer(
  { name: "qa-pilot", version: "0.1.0" },
  {
    instructions:
      "Replay operator-configured browser checks on disposable local data. Check names are the only accepted input. Report paths are local.",
  },
);
server.registerTool(
  "qa_list",
  {
    title: "List browser checks",
    description: "Show the names and goals of configured checks.",
    inputSchema: z.strictObject({}),
    outputSchema: { checks: z.array(z.object({ name: z.string(), goal: z.string() })) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    const data = { checks: suite.checks.map(({ task }) => ({ name: task.name, goal: task.goal })) };
    return { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] };
  },
);
let running = false;
server.registerTool(
  "qa_run",
  {
    title: "Replay a browser check",
    description:
      "Executes the reviewed actions for one configured check, which can change test data. Writes a local HTML report and screenshots. No model calls.",
    inputSchema: z.strictObject({ name: z.string().describe("Exact check name from qa_list") }),
    outputSchema: {
      name: z.string(),
      passed: z.boolean(),
      stepsCompleted: z.number(),
      ms: z.number(),
      issue: z.string().nullable(),
      report: z.string(),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  async ({ name }) => {
    if (running) throw Error("A check is already running");
    running = true;
    try {
      const data = await replay(
        suite,
        name,
        resolve(process.env.QA_OUTPUT ?? root, "artifacts", "mcp"),
      );
      return { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] };
    } finally {
      running = false;
    }
  },
);
await server.connect(new StdioServerTransport());
