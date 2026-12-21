import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Page } from "playwright";
import { z } from "zod";

export async function microsoft(page: Page) {
  const { createConnection } = await import("@playwright/mcp");
  const server = await createConnection({}, async () => page.context());
  const client = new Client({ name: "qa-pilot", version: "0.1.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  return {
    async snapshot() {
      const result = await client.callTool({ name: "browser_snapshot", arguments: {} });
      if (result.isError) throw Error("Playwright MCP snapshot failed");
      return z
        .array(z.object({ type: z.literal("text"), text: z.string() }))
        .parse(result.content)
        .map((x) => x.text)
        .join("\n");
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
export function compact(tree: string) {
  return tree
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^- (button|textbox|dialog|alertdialog|alert|heading|status)\b/.test(line))
    .join("\n");
}
