# When should an agent write code to call tools?

I wanted a useful test of Code Mode. The original idea was an agent that could navigate a changing frontend. It did poorly at guessing the meaning of a new dialog. The better question turned out to be the one that comes after CI fails.

> I only have time to investigate one recurring failure. Which job consumed the most time, and which runs should I open?

[Interactive results](https://builtbyrishabh.github.io/qa-pilot/code-mode/) · [Review the program](examples/investigate.js.txt) · [Compare generated programs](docs/code-mode/investigation.json) · [Independent SQL checks](tests/study.test.ts)

## A real investigation

I took 500 completed workflow runs from the public [Playwright repository](https://github.com/microsoft/playwright/actions), using the GitHub API's `branch=main` filter. There were 84 failed runs and 166 failed jobs. The filter includes several kinds of workflows. It doesn't mean 500 pushes, releases or unique commits.

| How I ranked the job names | First place | Failed jobs | Combined duration |
| --- | --- | ---: | ---: |
| Number of failures | `merge-reports` | 35 | 15m 11s |
| Total time spent in failed jobs | `Android - ubuntu-large` | 25 | 19h 31m 19s |

The question changes the answer. For a time investigation I'd start with [this Android run](https://github.com/microsoft/playwright/actions/runs/50136486863) and [this one](https://github.com/microsoft/playwright/actions/runs/50187045608). For a noise investigation I'd first check whether repeated report failures are downstream of other failures. A name and duration alone can't establish a root cause.

Jobs can overlap. These totals count elapsed seconds between job start and completion, including work done before a failure. They don't estimate billing, avoidable spend, developer time or potential savings.

## Run it on your machine

Node 24.12+ and pnpm 10.20.0. These commands work with the committed snapshots and require no browser, GitHub credentials or model.

```sh
pnpm install --frozen-lockfile
pnpm ci:run examples/investigate.js.txt docs/code-mode/earlier.json
pnpm ci:run examples/investigate.js.txt docs/code-mode/vite.json
pnpm ci:run triage
pnpm ci:run latency
pnpm results
```

The on-call query only ranks a name after failures in two distinct runs. Vite has four failed jobs but no repeated name in its sample, so it returns `null`. The built-in reports are `priorities`, `triage`, `latency` and `lookup`. For a lookup, provide the snapshot followed by a numeric run ID. The default snapshot has 100 Playwright runs. Open the study locally at [localhost](http://127.0.0.1:4200/code-mode/).

### Ask something new

```sh
# Optional. Read a public repo on github.com using a signed-in GitHub CLI.
pnpm ci:capture vitejs/vite

# A signed-in Claude Code CLI is needed only for model calls.
pnpm ci:ask "Group failed jobs by name. Which names failed in at least two different runs? Return an array of names in alphabetical order." docs/code-mode/history.json --save
```

Use the path printed by `ci:capture` to ask about a different snapshot. With `--save` the local tool trace goes under `artifacts/query-*`. A candidate file is written only if the last generated program reads the snapshot and reproduces the model's JSON answer. Read it and check the calculation independently. Two copies of the same mistake can agree. Run the reviewed file with `pnpm ci:run path/to/candidate.js.txt path/to/history.json` on future snapshots.

Collecting a new sample makes a repository visibility request, one request per 100 runs, and at least one more request for each failed run. The second argument selects 1–5 pages. The optional third argument is an exclusive UTC creation cutoff. The historical sample used `pnpm ci:capture microsoft/playwright 5 2026-12-20T00:00:00Z`. A new capture can differ as GitHub data changes.

### Use it as an MCP server

Use a Node 24.12+ executable and absolute paths for both files.

```json
{
  "mcpServers": {
    "ci-history": {
      "command": "node",
      "args": ["/path/to/qa-pilot/src/ci/server.ts", "scoped", "/path/to/history.json"]
    }
  }
}
```

Ask the model to calculate the answer in one program and return only the final JSON from the tool. The `execute` input is a synchronous JavaScript function body. For example, this query finds failed runs with more than one failed job.

```js
const counts = new Map()
for (const job of ci.failedJobs()) {
  counts.set(job.runId, (counts.get(job.runId) ?? 0) + 1)
}
return [...counts].filter(([, count]) => count > 1)
```

The operator chooses the file. The model can read rows only from that snapshot. `ci.runs({ id?, conclusion? })` returns run ID, workflow ID, conclusion and seconds. `ci.failedJobs({ runId? })` returns job ID, run ID, exact name and seconds. Both accept no arguments. The server also supports `direct` for the two row tools, `code` for the original unqualified API and `report` for the four hand-written calculations. The original browser MCP server is separate.

### Data boundaries

Use public or disposable data. The benchmark sends questions, tool schemas and returned data to the model. Direct mode can send hundreds of rows. A generated program can return rows too. Compact output is a technique to save context and offers no confidentiality guarantee. Do not put secrets in job names or prompts.

[QuickJS compiled to WebAssembly](https://github.com/justjake/quickjs-emscripten) runs each program in a fresh context. The bridge accepts validated JSON requests. It exposes no host filesystem, shell or network capability. The bridge has a call budget, a 16 MiB runtime memory limit, a 32,768-character result limit and interrupt checks. This is a local experiment. Do not expose it as a multi-tenant execution service. Never copy unreviewed generated code into a Node process. The separate browser experiment permits real interactions on disposable loopback apps.

## What I measured

I compared four ways to answer the same question in a fresh Claude Code process.

| Strategy | What the model gets |
| --- | --- |
| Direct MCP | Two read-only tools for compact run and failed-job rows. Both support filters. No log dumps or per-row calls required. |
| Code Mode | One MCP tool that runs a synchronous JavaScript program over the identical functions. The model can make exploratory calls. |
| Guided code | The same Code Mode tool plus an instruction to do the work in one program and return just the required JSON. Errors and retries still count. |
| Fixed report | One MCP tool with a prebuilt calculation for every question. This is the strongest specialized baseline. It includes the natural-language model round trip. |

Each strategy faced the same four tasks in the main comparison. [The exact prompts are in the data](docs/code-mode/large.json).

1. Fetch one run's conclusion by ID.
2. Find the failed job names with the highest frequency and largest total duration.
3. Join runs and jobs by ID. For each eligible workflow, return attempt count, distinct failed run count and failed job seconds. An attempt here means a successful or failed run record. Skipped and cancelled records are excluded. The sample does not expand earlier rerun attempts.
4. Rank three workflows by p95 successful run duration and also report p50. I used nearest rank, measured from run start to last update. This is a run-duration proxy. With small samples p95 may simply select the maximum.

A correct answer must use a tool and match every requested field, value and sorted array position. Object key order and surrounding JSON fences don't matter. A [separate SQLite implementation](tests/study.test.ts) checks the answer keys directly against the timestamps. A timeout counts as incorrect.

### What changed with the size of the job?

The initial sample contained 100 completed runs. I asked four questions three times each. Direct MCP, Code Mode and the fixed report rotated. Guided code was a follow-up after I saw the model sometimes pull every row back into the conversation. All four got every answer right.

| 100-run sample | Total tokens | Total elapsed | Exact answers |
| --- | ---: | ---: | ---: |
| Direct MCP | 73,616 | 89.24 s | 12/12 |
| Code Mode | 89,850 | 75.65 s | 12/12 |
| Guided code | 69,262 | 126.11 s | 12/12 |
| Fixed report | 40,837 | 56.44 s | 12/12 |

Plain Code Mode used **22.1% more tokens** here. Guided code used 5.9% fewer tokens and took 41.3% longer. Tool traces explain why. In one [triage answer](docs/code-mode/ci.json) the program returned 100 runs, then 21 jobs, before calculating a summary. The model paid to see the rows and to write the code.

Next I froze an earlier sample of 500 completely different runs. This time the four strategies rotated across four rounds so that each went first once for each question.

| 500-run sample | Tokens, 15 matched questions | Elapsed, 16 attempts | Exact answers | MCP calls |
| --- | ---: | ---: | ---: | ---: |
| Direct MCP | 313,796 | 511.43 s | 12/16 | 20 |
| Code Mode | 116,135 | 100.19 s | 16/16 | 36 |
| Guided code | 92,430 | 111.14 s | 16/16 | 26 |
| Fixed report | 51,524 | 71.62 s | 16/16 | 16 |

Code Mode used **197,661 fewer tokens (63.0%)** and took **80.4% less elapsed time** than direct MCP. It actually made more MCP calls. Computing over the rows locally mattered more here than the call count. The fixed report was still best for the four questions I had implemented in advance. For a scheduled check with a known rule I'd call the function directly, with zero inference.

One direct percentile attempt read 280 success rows and produced no CLI result at the 90-second cutoff. The initial harness stopped at that point. I recorded the timeout from the saved trace and elapsed log times, added timeout handling and resumed with the next planned trial. I counted the attempt as incorrect and charged the 90-second limit to elapsed time. Its token count is unknown. Every strategy excludes that same question and round from the token comparison. On those **same 15 trials**, elapsed time was 421.43 s for direct MCP and 93.53 s for Code Mode, a 77.8% reduction.

### Where I would actually use it

| Question on the 500-run sample | Direct MCP | Code Mode | Exact answers, direct → code |
| --- | ---: | ---: | ---: |
| One lookup | 12,408 tokens · 14.98 s | 11,990 tokens · 16.01 s | 4/4 → 4/4 |
| Rank failed jobs | 60,421 tokens · 82.52 s | 14,746 tokens · 18.73 s | 4/4 → 4/4 |
| Join runs and jobs | 181,135 tokens · 244.79 s | 67,472 tokens · 41.60 s | 2/4 → 4/4 |
| Successful-run percentiles | 59,832 tokens · 169.14 s | 21,927 tokens · 23.86 s | 2/4 → 4/4 |

The percentile row uses three matched trials for tokens and four for elapsed time and accuracy. The other rows use four throughout. The first direct percentile answer put the median at 2,107 seconds for a workflow with 15 successes. It picked the seventh value instead of the eighth, 2,133. Two direct answers also miscounted workflow attempts.

I'd use a direct tool for a lookup, Code Mode when I need a new combination of filters, joins or percentiles, and a reviewed function when the same calculation becomes a recurring check. A database with a good query interface can already do much of this work. This study compares specific MCP designs. It doesn't establish a universal advantage over SQL, a native analytics API or a different model.

[100-run traces](docs/code-mode/ci.json) · [Guided follow-up](docs/code-mode/focused.json) · [All 64 larger trials](docs/code-mode/large.json) · [Study runner](src/study/ci.ts)

## A small API change eliminated a recurring error

The guided programs on the two harder questions all hit the same first-call error in the 500-run experiment. The model would often write the following.

```js
const runs = runs()
```

The local `runs` binding shadows the function while that binding is still uninitialized. A separate paired follow-up changed the MCP description to advertise `ci.runs()` and `ci.failedJobs()`. The interpreter exposed both spellings in this follow-up. The wording of the two questions, the guided instruction, the model and the 500-run input stayed the same. I alternated which version ran first over four rounds per question.

| API documented to the model | Successful first tool calls | Total MCP calls | Tokens | Elapsed | Exact final answers |
| --- | ---: | ---: | ---: | ---: | ---: |
| `runs()` | 0/8 | 18 | 68,449 | 60.11 s | 8/8 |
| `ci.runs()` | 8/8 | 8 | 37,104 | 40.01 s | 8/8 |

The original programs recovered by retrying. The namespaced version used **45.8% fewer tokens and 33.4% less time**. This is a small follow-up on questions selected because they showed the bug. It's an API design lesson for this model and workload. It doesn't predict a 45.8% saving for an arbitrary MCP server. [Every attempt and error](docs/code-mode/naming.json)

`pnpm ci:ask` now defaults to the guided, namespaced interface. For the full comparison, the optional third argument can be `direct`, `code`, `focused` (guided without the prefix), `scoped` (guided with the prefix), or `report`.

## Can a generated program be reused?

I took the last JavaScript program from **all nine** guided aggregation answers in the 100-run study. A lookup for a hard-coded run ID wouldn't transfer. I didn't edit programs, retry them, strip extra fields or let a model rewrite their answers.

| Frozen snapshot | Exact program outputs |
| --- | ---: |
| [Original 100 Playwright runs](docs/code-mode/history.json) | 9/9 |
| [500 different Playwright runs](docs/code-mode/earlier.json) | 9/9 |
| [100 Vite runs](docs/code-mode/vite.json) | 9/9 |
| [100 VS Code runs](docs/code-mode/vscode.json) | 7/9 |

The three new samples produced **25/27** exact results with zero extra model calls. This measures nine programs across three datasets. The replays share their original model generations. Vite had four failed jobs across two failed runs. The VS Code sample had no failures. Two programs dereferenced an empty list while selecting a winner. The original question didn't specify an empty-result representation. The reference returns null winners. Both misses threw before producing any answer. [Raw reuse results](docs/code-mode/reuse.json)

The [on-call example](docs/code-mode/investigation.json) is a separate practical check. Two CLI invocations on the 100-run sample found the same job and example runs. The first invocation correctly answered but the CLI's save validator required an absent error field. I fixed the validator and reran it. I also exercised the new default on the 500-run snapshot. It returned two matching Android links in 4.72 seconds using 4,445 tokens. The [reviewed program](examples/investigate.js.txt) handles zero recurring names and groups by run ID before selecting examples. Use that version for repeat checks.

## Why I moved away from browser Code Mode

This is a separate browser experiment. It uses generated JavaScript over a local Playwright bridge, while the CI study uses a native stdio MCP client. I kept the existing per-step assertions outside the generated program.

| Learning on a fictional library | Passed | Tokens | Elapsed |
| --- | ---: | ---: | ---: |
| Compact action batches | 9/9 | 17,662 | 49.49 s |
| JavaScript from the first screen | 6/9 | 23,641 | 76.96 s |
| JavaScript with previously seen controls | 9/9 | 26,380 | 76.69 s |

The initial screen doesn't contain the removal dialog. All three one-shot programs on that flow guessed a cancel control and missed `Keep source`. For mapped runs I first replayed reviewed recipes to collect the visible controls. That setup took another 1.69 seconds for three tasks and required existing recipes. Its cost is separate from the table.

I replayed each program unchanged, including failed generations. All three mapped removal programs survived a layout change. None survived either rename to `Cancel removal` or `Leave in library`. One of the original three unmapped programs worked on `Cancel removal` even though it had failed before. Across seven seeded faults repeated with three programs each, mapped code caught 21/21 at the expected step. Unmapped code caught 9/21. A reviewed action recipe caught 7/7 in a single pass. A premature crash is a miss.

These are 100 browser trials including setup and replays, plus a separately identified exploratory smoke test. The sample is too small to make a general claim about other frontends or models. For a known user journey I'd use Playwright and the [original reviewed actions](README.md). Stable role names or explicit test IDs help when the UI contract is under your control. [All recorded browser trials, generated source, checks and screenshot paths](docs/code-mode/browser.json)

## Method and reproduction

- Captured on 21 December 2026 UTC. I used the [GitHub workflow runs API](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-repository) for completed runs and the [jobs API](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run) for failed runs, using the default latest execution. Only IDs, statuses, exact failed job names and timestamps used for durations are retained. No logs or commit messages.
- Node 26.8.2, pnpm 10.20.0, Claude Code 2.1.346, Claude Haiku 5.5. Each independent question used a fresh process with built-in tools disabled, a strict local MCP configuration and an empty working directory. Token totals include input, cache writes, cache reads and output. The CLI's USD field is a reported estimate. I wouldn't treat these totals as an invoice.
- Each timer starts before spawning the CLI and includes MCP startup, computation, model time and tool retries. It excludes collecting GitHub data, which all strategies share. The larger capture took about 5½ minutes on this machine. These timings describe asking questions of an existing snapshot. They don't measure time saved in a CI pipeline.
- The two Playwright samples cover different windows and mixes of workflows. They have no run IDs in common. They do not isolate dataset size as the sole cause of a change. The prompt follow-ups are exploratory. The questions are structured to enable exact grading, and timing varies with provider load.
- I took inspiration from [Cloudflare's Code Mode](https://blog.cloudflare.com/code-mode/), its [data agent](https://blog.cloudflare.com/our-unified-data-platform/) and [Anthropic's programmatic tool calling](https://www.anthropic.com/research/advanced-tool-use). The implementation here uses a local [MCP server](src/ci/server.ts) and [QuickJS bridge](src/sandbox.ts). The figures are my own.

```sh
# Offline verification, including recomputing SQL answers and replaying JavaScript
pnpm check
node --test tests/study.test.ts
pnpm study:reuse

# Optional browser tests
pnpm exec playwright install chromium
pnpm test

# Fresh model experiments use Claude Code quota. They write into artifacts/.
pnpm study:ci --live
pnpm study:ci --live --focused
pnpm study:ci --live --large
pnpm study:ci --live --naming
pnpm study:browser --live
```

Use `ROUNDS=1` for a shorter run. Each row is saved as it completes. For the CI study, set `QA_RESUME` to a matching study directory to continue after the last completed row. Review any unfinished trace first. No command publishes a new study automatically.
