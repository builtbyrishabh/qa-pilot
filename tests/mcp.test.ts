import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
test("an MCP client can inspect and replay only configured checks", async (t) => {
  const client = new Client({ name: "qa-ci", version: "1.0" });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: ["src/server.ts"] }),
  );
  t.after(() => client.close());
  const tools = await client.listTools();
  assert.ok(JSON.stringify(tools).length < 4096);
  assert.deepEqual(tools.tools.map((x) => x.name).sort(), ["qa_list", "qa_run"]);
  const list = await client.callTool({ name: "qa_list", arguments: {} });
  assert.equal(
    z
      .object({ checks: z.array(z.object({ name: z.string(), goal: z.string() })) })
      .parse(list.structuredContent).checks.length,
    3,
  );
  for (const args of [{ name: "bogus" }, { name: "remove", url: "https://example.org" }]) {
    const invalid = await client.callTool({ name: "qa_run", arguments: args });
    assert.equal(invalid.isError, true);
  }
  const r = await client.callTool({ name: "qa_run", arguments: { name: "remove" } });
  const data = z
    .object({ passed: z.literal(true), stepsCompleted: z.literal(6), report: z.string() })
    .parse(r.structuredContent);
  assert.ok(existsSync(data.report));
});
