# QA Pilot

Turn a plain-English browser check into a reviewed set of actions. Run those actions on every commit with Playwright, without calling a model in CI. Keep screenshots of the starting state and every step, including failures.

## Try it locally

Use Node 24.12+ and pnpm 10.20.0. The included demo uses an isolated Chromium context and twelve fictional lessons. You don't need credentials for replay.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm qa replay --out artifacts/first-run
pnpm test
```

Open `artifacts/first-run/index.html`. The check filters the library, cancels a removal, confirms it on a second attempt, reloads, then verifies that the other eleven lessons survived. See the [contract](examples/remove.json) and [replay actions](examples/remove.recipe.json).

## Teach a check

Learning requires a signed-in Claude Code CLI and uses your quota. Only use disposable local apps with synthetic data. Page text, instructions and prior actions go to the model. Your app can still mutate its backend. Never point the tool at production or a local app connected to production.

```sh
pnpm qa draft --goal "Show only North lessons. Check Paper Cities is visible and Quiet Systems is absent. Return to all creators and check both." --out artifacts/draft
# Review the generated task and correct any assumptions before running it.
pnpm qa batch --task artifacts/draft/task.json --out artifacts/learn
# Check the HTML evidence and candidate actions before replay.
pnpm qa replay --task artifacts/draft/task.json --recipe artifacts/learn/candidate.recipe.json --out artifacts/repeat
```

For your own local test instance add the same `--url http://127.0.0.1:3000/` to each command. Use fresh output directories. The CLI exits nonzero on a failed assertion. Tests currently support named buttons, textboxes and reloads.

## Connect an MCP client

Register a local stdio server with command `node` and a single argument containing the absolute path to `src/server.ts`. Call `qa_list`, then `qa_run` with `{"name":"remove"}`. The caller chooses among reviewed checks and cannot supply URLs, JavaScript or arbitrary steps.

Set `QA_SUITE` to an absolute JSON file following [the example](examples/suite.json). Optionally include a loopback HTTP `url` in the file. Paths resolve relative to the suite. The default serves the demo. Set `QA_OUTPUT` to change the base directory for `artifacts/mcp`. The server can modify data via configured browser actions. Only share checks intended for such use.
