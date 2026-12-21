# QA Pilot

Investigate CI failures with a local MCP server, then replay reviewed checks without a model. This repo contains the working tools, frozen public GitHub Actions data and two case studies.

[**Explore Code Mode**](https://builtbyrishabh.github.io/qa-pilot/code-mode/) · [30-second video](https://builtbyrishabh.github.io/qa-pilot/code-mode/ci-study.mp4) · [Method and results](CODE-MODE.md) · [Raw answers and generated code](docs/code-mode/large.json) · [Browser study](#browser-checks)

## Which failed job should I investigate first?

I pulled 500 completed workflow runs from [microsoft/playwright](https://github.com/microsoft/playwright/actions). The most frequent failure, `merge-reports`, took 15 minutes across 35 failed jobs. Android failed 25 times and accounted for **19 hours and 31 minutes** of failed job time. I would start with Android if the goal is to investigate long failures.

Run the [reviewed calculation](examples/investigate.js.txt) locally. It finds the recurring job with the largest summed duration and returns two run IDs to open. Node 24.12+ and pnpm 10.20.0 are enough for this example.

```sh
pnpm install --frozen-lockfile
pnpm ci:run examples/investigate.js.txt docs/code-mode/earlier.json
```

### Does Code Mode save tokens?

I gave Claude Haiku 5.5 four questions, four times each. Direct MCP returns compact rows to the model. Code Mode lets it run JavaScript over those same rows in QuickJS. The fixed report already implements the calculations.

| 500-run sample | Tokens, 15 matched trials | Elapsed, all 16 | Exact answers |
| --- | ---: | ---: | ---: |
| Direct MCP | 313,796 | 511.43 s | 12/16 |
| Code Mode | 116,135 | 100.19 s | 16/16 |
| Code Mode with a compact-output instruction | 92,430 | 111.14 s | 16/16 |
| Fixed report via MCP | 51,524 | 71.62 s | 16/16 |

Code Mode used **63.0% fewer tokens** and **80.4% less elapsed time** than direct MCP on this sample. One direct answer timed out after 90 seconds with unknown usage. I excluded that same question and round for every strategy from token totals. Timing and accuracy include the timeout. On a separate [100-run sample](docs/code-mode/ci.json), Code Mode used **22.1% more tokens** than direct MCP. The two samples differ in both size and content.

**Where I'd use it** — ask new questions that need joins, grouping or percentiles. For a single lookup, call the tool directly. For a known recurring report, use a reviewed function without an LLM.

### The retry hidden by a correct answer

In a separate experiment I changed the function names advertised to the model from `runs()` and `failedJobs()` to `ci.runs()` and `ci.failedJobs()`. The change avoided a JavaScript name collision. Both versions answered 8/8 correctly. MCP calls fell from 18 to 8, and token use fell from 68,449 to 37,104. [Inspect every attempt](docs/code-mode/naming.json).

[![First generated line with a namespaced API and the results of eight first calls](docs/code-mode/overview.png)](https://builtbyrishabh.github.io/qa-pilot/code-mode/#naming)

To [ask a new question or connect the MCP server](CODE-MODE.md#ask-something-new), use a signed-in Claude Code CLI or your own MCP client. New snapshots use the GitHub CLI. The checked-in datasets contain public metadata. Failed job durations can overlap and don't represent recoverable time or billing.

## Browser checks

Turn a plain-English browser check into a reviewed set of actions. Run those actions on every commit with Playwright, without calling a model in CI. Keep screenshots of the starting state and every step, including failures.

[**Open the interactive study**](https://builtbyrishabh.github.io/qa-pilot/) · [30-second demo](https://builtbyrishabh.github.io/qa-pilot/qa-pilot.mp4) · [Research notes](RESEARCH.md) · [Raw results](docs/results.json) · [CI evidence](https://github.com/builtbyrishabh/qa-pilot/actions/workflows/browser.yml)

[![Two recorded Chromium runs at the same point in time](docs/overview.png)](https://builtbyrishabh.github.io/qa-pilot/)

### What happened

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

### Try it locally

Use Node 24.12+ and pnpm 10.20.0. The included demo uses an isolated Chromium context and twelve fictional lessons. You don't need credentials for replay.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm qa replay --out artifacts/first-run
pnpm test
```

Open `artifacts/first-run/index.html`. The check filters the library, cancels a removal, confirms it on a second attempt, reloads, then verifies that the other eleven lessons survived. See the [contract](examples/remove.json) and [replay actions](examples/remove.recipe.json).

Run `pnpm results` to explore the published evidence at http://127.0.0.1:4200/. In GitHub Actions, download **browser-evidence** from a completed run and open the per-check HTML files. CI never calls a model.

### Teach a check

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

### Connect a browser MCP client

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
