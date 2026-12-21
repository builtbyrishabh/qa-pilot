import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { history, loadHistory } from "../ci/data.ts";
import { query } from "../ci/tools.ts";
import { report, reports } from "../ci/reports.ts";

// No extra model calls, retries, or edits. Only the final program of each focused answer is tested.
const trial = z.object({
  id: z.string(),
  kind: reports,
  mode: z.literal("focused"),
  calls: z.array(z.object({ tool: z.literal("execute"), args: z.object({ source: z.string() }) })),
});
export async function reuse(path = "docs/code-mode/focused.json") {
  const { results } = z
    .object({ results: z.array(trial) })
    .parse(JSON.parse(readFileSync(path, "utf8")));
  const rows = [];
  for (const dataset of ["history", "earlier", "vite", "vscode"]) {
    const data = loadHistory("docs/code-mode/" + dataset + ".json");
    const db = history(data);
    for (const row of results) {
      if (row.kind === "lookup") continue;
      const source = row.calls.at(-1)?.args.source;
      const expected = report(db, row.kind);
      const info = { dataset, repo: data.repo, id: row.id, kind: row.kind };
      try {
        if (!source) throw Error("No program");
        const answer = await query(db, source);
        rows.push({ ...info, correct: isDeepStrictEqual(answer, expected), answer });
      } catch (e) {
        rows.push({
          ...info,
          correct: false,
          error: e instanceof Error ? e.message : "Execution error",
        });
      }
    }
  }
  return rows;
}
if (import.meta.main) console.log(JSON.stringify(await reuse(process.argv[2]), null, 2));
