# How much AI does a repeat browser test need?

A small controlled study by Rishabh Singh, 21 December 2026. [Explore every run](https://builtbyrishabh.github.io/qa-pilot/) or [inspect the raw evidence](docs/results.json).

## Why try this?

[Slack Engineering](https://slack.engineering/agentic-testing-where-agents-fit-in-the-e2e-testing-stack/) measured a trade-off between adaptation and the recurring cost of browser tests. [Playwright MCP](https://github.com/microsoft/playwright-mcp) exposes a structured snapshot. [Stagehand](https://docs.stagehand.dev/v3/best-practices/caching) shows how to cache actions. I wanted to isolate three choices in a smaller workload.

1. How much does the model need to see?
2. How many decisions need a fresh model request?
3. When can we reuse an action sequence without weakening the test?

The motivating case was a source library. Deleting a lesson involves navigating a filter, cancelling a destructive action, confirming the next attempt, and checking that eleven other lessons survived a reload. A successful click alone is weak evidence.

## Results

The unit of comparison is the sum of nine executions per strategy, three rounds of each of three journeys. All 45 clean runs passed. Timing is elapsed wall time inside the runner, in seconds.

| Observation | Planning | Model requests | Tokens | Seconds | Passed |
|---|---|---:|---:|---:|---:|
| Full MCP | One action | 39 | 91,409 | 128.956 | 9/9 |
| Compact | One action | 39 | 51,086 | 132.446 | 9/9 |
| Full MCP | Batch | 12 | 32,459 | 48.181 | 9/9 |
| Compact | Batch | 12 | 17,573 | 46.291 | 9/9 |
| Saved actions | Replay | 0 | 0 | 4.798 | 9/9 |

**Smaller inputs alone saved 44.1% of tokens while taking 2.7% longer.** Batching full snapshots reduced time to 48.181 seconds. Combining both changes saved 73,836 tokens (80.8%) and 82.665 seconds (64.1%) compared with the single-action full snapshot condition. The experiment cannot distinguish CLI startup time from service latency within each request.

**What would three deployments cost?** Select the first batch execution of each workflow, then the recorded replays in rounds two and three. That gives 5,846 tokens and 17.836 seconds, including learning. Replanning from full snapshots each time took 91,409 tokens and 128.956 seconds. This derived comparison saves 93.6% of tokens and 86.2% of time on unchanged UI. It excludes writing and reviewing specifications, changes, CI setup and waiting for runners.

### Accounting for failures

Seven [deliberate defects](src/cases.ts) each ran once with full single-action snapshots, compact batches and strict replay. Each of the three strategies caught 7/7. A catch requires the specified first failing step **and** the expected error. A timeout or arbitrary agent failure earns no credit.

| Fault | First failing step | Evidence |
|---|---:|---|
| Cancel deletes the selected lesson | 3 | It must remain available |
| Confirmation does nothing | 5 | The removed title must disappear |
| A second lesson is deleted | 5 | Another named lesson must survive |
| Removal disappears after reload | 6 | The full library must contain eleven items |
| Confirmation button missing | 2 | The dialog must offer confirmation |
| Filter leaks another creator | 1 | A different creator's lesson must disappear |
| Preview count is wrong | 2 | Exact expected count is missing |

Including those failing runs, the 16 matched executions per strategy took **146,461 tokens and 251.710 s** for full single-action snapshots and **34,274 tokens and 110.979 s** for compact batches. The 16 matching replays took 21.862 s and no model calls, with recipes learned separately. Expected failures include assertion polling time.

**Maintenance has a cost.** Changing “Keep source” to “Cancel removal” broke strict replay at step three after 2.802 s. An opt-in repair run took 3.770 s and 1,284 tokens, including one fresh decision. The same test passed with the new locator. That is 6.572 s including the failed attempt. The candidate never replaces the approved file automatically. Changes to operation kind, input data or expected outcomes are outside this repair path.

### The visual bug that passed

An additional control made the confirmation button fully transparent. Playwright [considers an element with zero opacity visible](https://playwright.dev/docs/actionability#visible). The functional check clicked it successfully even though a person could not see it.

The [visual comparison](docs/visual/index.html) detected 5,961 differing pixels on each dialog frame (steps two and four). All other frames matched. A [second clean run](docs/visual/clean.json) had no differing frames. This separate three-run control is outside the timing table. We use pixelmatch with threshold 0.1, include antialiasing and flag any changed pixel. Match browser, fonts, platform, viewport and seeded data before comparing. Differences require human review.

## Protocol

- The [demo](examples/library.html) has twelve fictional records, three creators and local storage. The other journeys switch between creators and preview a valid then an unknown creator. Chromium starts with a fresh context for each run at 1280 × 900. The test captures a full-page screenshot at entry and after each action, including a failed step.
- The benchmark uses the [same runner](src/run.ts), [same task contracts](examples/) and [same planner](src/model.ts). The full condition obtains the actual `browser_snapshot` response through Microsoft's in-memory MCP server. Compact observations filter Playwright's ARIA tree to control, heading, dialog and status lines. This changes the representation and source of the observation. Execution always uses the shared Playwright executor. This is a snapshot and planning comparison, not a stock autonomous Claude Code versus Playwright CLI benchmark.
- Each decision starts a fresh tool-free Claude Code CLI process. The recorded model was `claude-haiku-5-5`. The model receives the goal, instructions, prior actions and current observation. It returns strictly validated JSON actions. No generated JavaScript runs. A batch can stop at an unseen dialog. A missing queued control triggers fresh observation. The executor validates a human-specified operation type and checks expected outcomes after every step. The planner does not get to grade the result.
- The first verified compact batch per task provides the replay recipe. The order of learning strategies rotates across tasks and rounds. Replay follows them. The study used a shared Chromium process on macOS arm64. Node, browser and CLI versions are in the [metadata](docs/results.json). Network latency, machine load and cache effects remain uncontrolled. Some development and verification work ran concurrently on the same machine.
- Measured time starts before creating the browser context and ends after closing it. It includes snapshots, CLI startup and requests, actions, checks and screenshots. It excludes browser launch, fixture server setup, file packaging and human review. The two browser panels are synchronized recordings of separate runs.
- Token totals sum input, cache creation, cache reads and output reported for each request. Do not add thinking tokens again. Full single-action totals were 78 + 38,942 + 47,400 + 4,989. Compact batch totals were 24 + 6,286 + 8,258 + 3,005. Cache rates differ, so token savings do not directly predict savings on a bill. The `usd` field is the CLI's estimate under subscription access, not a payment record.
- The main matrix starts from written test contracts. Separately, a [natural language test](evidence/authoring/task.json) took 3,052 tokens to draft, 1,346 to learn, then zero to replay. The CLI timings for these stages were 6.207 s for the draft inference, 6.722 s for the learning run and 0.332 s for replay. A reviewer checked the draft before execution.
- A separate [component check](evidence/component.json) mounted the source-library component of an existing application locally. Synthetic data and an in-memory adapter replaced its server API. Full planning used 14,524 tokens in 19.437 s, compact batching used 2,925 in 8.776 s and replay took 0.760 s. One run per strategy. This checks the component, not authentication, a production database or external integrations. Private code and screenshots are excluded. The public study uses an independently written fixture.

## Limits and reproduction

A small synthetic workload with hand-authored assertions cannot establish general QA equivalence. The study measures execution of known tests. It does not measure exploratory bug discovery. Compare against handwritten Playwright first if you already have stable tests. A persistent model session or a more selective MCP client could narrow the gap. The missing button and the opacity bug are distinct. Only the former is one of the seven functional mutations.

Run the [quick start](README.md), then:

```sh
# Uses model quota. Default is three rounds. Set ROUNDS=1 for a smaller pilot.
pnpm bench --live
# Replace the path with the directory printed by the benchmark.
pnpm evidence artifacts/study-<timestamp> artifacts/report
pnpm results artifacts/report
```

The benchmark stores every outcome. The packager checks the run manifest and per-call totals, and stores each distinct screenshot once. The visual-control panel is the published reference experiment. Run `node --test tests/visual.test.ts` to regenerate that control separately. The 68 primary records consist of 45 clean runs, 21 defect runs and two rename runs. The one failed rename replay is intentionally retained. No model access is needed to inspect the report or run the replay suite.
