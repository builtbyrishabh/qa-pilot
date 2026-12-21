# QA Pilot

Turn a plain-English browser check into a reviewed set of actions. Run those actions on every commit with Playwright, without calling a model in CI. Keep screenshots of the starting state and every step, including failures.

[**Open the interactive study**](https://builtbyrishabh.github.io/qa-pilot/) · [30-second demo](https://builtbyrishabh.github.io/qa-pilot/qa-pilot.mp4) · [Research notes](RESEARCH.md) · [Raw results](docs/results.json) · [CI evidence](https://github.com/builtbyrishabh/qa-pilot/actions/workflows/browser.yml)

[![Two recorded Chromium runs at the same point in time](docs/overview.png)](https://builtbyrishabh.github.io/qa-pilot/)

## What happened

I tested three workflows in a local source library using full Playwright MCP snapshots, compact observations, batched planning and saved actions. Same model for learning, same browser executor and same expected outcomes.

| Nine clean runs each | Model calls | Tokens | Elapsed | Passed |
|---|---:|---:|---:|---:|
| Full snapshots, one action at a time | 39 | 91,409 | 128.96 s | 9/9 |
| Compact snapshots, one action at a time | 39 | 51,086 | 132.45 s | 9/9 |
| Full snapshots, batched | 12 | 32,459 | 48.18 s | 9/9 |
| Compact snapshots, batched | 12 | 17,573 | 46.29 s | 9/9 |
| Replay after learning | 0 | 0 | 4.80 s | 9/9 |

Compact batches used **80.8% fewer tokens and 64.1% less time** than the single-action full snapshot baseline. Compact observations alone reduced tokens but took longer. Each model decision starts a new CLI process, so fewer requests also avoid process startup time.

Full single-action planning, compact batches and replay each caught seven seeded functional defects. Then I made the confirm button transparent. The functional test passed. [The screenshot diff caught it](https://builtbyrishabh.github.io/qa-pilot/visual/).

These are measured results on a small fixture. Replay requires a verified recipe. The study starts with written contracts, and [reports drafting, rejection and repair costs separately](RESEARCH.md).

## Try it locally

Use Node 24.12+ and pnpm 10.20.0. The included demo uses an isolated Chromium context and twelve fictional lessons. You don't need credentials for replay.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm qa replay --out artifacts/first-run
pnpm test
```

Open `artifacts/first-run/index.html`. The check filters the library, cancels a removal, confirms it on a second attempt, reloads, then verifies that the other eleven lessons survived. See the [contract](examples/remove.json) and [replay actions](examples/remove.recipe.json).

Run `pnpm results` to explore the published evidence at http://127.0.0.1:4200/. In GitHub Actions, download **browser-evidence** from a completed run and open the per-check HTML files. CI never calls a model.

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

## Compare releases

A contract specifies the expected result after every operation. A recipe supplies the exact button or field names and is bound to that contract. The model cannot accept a failed assertion or change the contract.

```sh
pnpm qa replay --out artifacts/baseline
# Deploy a candidate to your isolated test instance, or repeat the example.
pnpm qa replay --out artifacts/candidate
pnpm compare artifacts/baseline artifacts/candidate artifacts/diff
```

Use the same task, recipe and browser environment for both runs. The comparison writes HTML and JSON, then exits nonzero for any differing frame. It never rewrites the baseline. Review screenshots before sharing them.

If a button was renamed, run `pnpm qa repair` with the original task, recipe and test URL. It asks the model for a replacement only when a target is absent. A passing repair produces a separate candidate for review. Never auto-approve a changed action.

## Connect an MCP client

```json
{
  "mcpServers": {
    "qa-pilot": {
      "command": "node",
      "args": ["/absolute/path/to/qa-pilot/src/server.ts"]
    }
  }
}
```

Register a local stdio server with command `node` and a single argument containing the absolute path to `src/server.ts`. Call `qa_list`, then `qa_run` with `{"name":"remove"}`. The caller chooses among reviewed checks and cannot supply URLs, JavaScript or arbitrary steps.

Set `QA_SUITE` to an absolute JSON file following [the example](examples/suite.json). Optionally include a loopback HTTP `url` in the file. Paths resolve relative to the suite. The default serves the demo. Set `QA_OUTPUT` to change the base directory for `artifacts/mcp`. The server can modify data via configured browser actions. Only share checks intended for such use.
