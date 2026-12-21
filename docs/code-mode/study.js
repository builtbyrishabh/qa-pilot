const el = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const label = (tag, text, className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};
function link(href, text) {
  const a = label("a", text);
  a.href = href;
  return a;
}
const num = (n) => n.toLocaleString("en-US");
const time = (ms) => (ms / 1000).toFixed(1) + "s";
const duration = (s) =>
  [Math.floor(s / 3600) + "h", Math.floor((s % 3600) / 60) + "m", (s % 60) + "s"]
    .filter((v) => v[0] !== "0")
    .join(" ") || "0s";
const sum = (rows, read) => rows.reduce((s, r) => s + read(r), 0);
const pct = (a, b) => Math.abs(100 * (a / b - 1)).toFixed(1) + "%";
const json = async (file) => {
  const response = await fetch(file + ".json");
  if (!response.ok) throw Error(file + " is unavailable");
  return response.json();
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const strategies = {
  direct: ["Direct MCP", "Model receives filtered rows"],
  code: ["Code Mode", "Model writes a program"],
  focused: ["Guided code", "Asked to return only the answer"],
  report: ["Fixed report", "Prewritten computation"],
};
const bar = (value, max) => {
  const track = label("div", "", "track"),
    fill = label("div", "", "fill");
  fill.style.width = (100 * value) / max + "%";
  track.setAttribute("aria-hidden", "true");
  track.append(fill);
  if (!reduced.matches)
    fill.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
      duration: 420,
      easing: "ease-out",
    });
  return track;
};
let metric = "count";
function ranking(data) {
  const grouped = new Map();
  for (const job of data.jobs) {
    const item = grouped.get(job.name) ?? { name: job.name, count: 0, seconds: 0, examples: [] };
    const seconds = (Date.parse(job.completed) - Date.parse(job.started)) / 1000;
    item.count++;
    item.seconds += seconds;
    item.examples.push({ seconds, run: job.runId, id: job.id });
    grouped.set(item.name, item);
  }
  const byCount = metric === "count";
  const rows = [...grouped.values()].sort(
    (a, b) => b[metric] - a[metric] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  const top = rows[0];
  el("ranking").dataset.order = metric;
  const prev = new Map(all("#jobs li").map((n) => [n.dataset.job, n.getBoundingClientRect().top]));
  el("jobs").replaceChildren();
  for (const row of rows.slice(0, 5)) {
    const item = document.createElement("li");
    item.dataset.job = row.name;
    item.append(
      label("span", row.name),
      label("strong", byCount ? num(row.count) : duration(row.seconds)),
      bar(row[metric], top[metric]),
    );
    el("jobs").append(item);
    if (prev.has(row.name) && !reduced.matches) {
      const change = prev.get(row.name) - item.getBoundingClientRect().top;
      item.animate(
        [{ transform: "translateY(" + change + "px)" }, { transform: "translateY(0)" }],
        { duration: 440, easing: "ease-out" },
      );
    }
  }
  const failed = data.runs.filter((r) => r.conclusion === "failure").length;
  el("sample-info").textContent =
    failed + " failed runs · " + data.jobs.length + " failed jobs · " + grouped.size + " job names";
  el("first").textContent = byCount ? "Most frequent failure" : "Longest total duration";
  el("winner").textContent = top.name;
  el("value").textContent = byCount ? top.count + " failures" : duration(top.seconds);
  el("context").textContent = byCount
    ? "These jobs ran for " +
      duration(top.seconds) +
      " in total. Switch to time to see where the most minutes went."
    : "Across " +
      top.count +
      " failed jobs, this job accounted for " +
      ((100 * top.seconds) / sum(rows, (r) => r.seconds)).toFixed(1) +
      "% of all failed job time.";
  el("links").replaceChildren(
    ...top.examples
      .sort((a, b) => b.seconds - a.seconds || a.run - b.run)
      .slice(0, 2)
      .map((e, i) =>
        link(
          "https://github.com/" + data.repo + "/actions/runs/" + e.run + "/job/" + e.id,
          "Run #" + e.run + " ↗",
        ),
      ),
  );
  el("data-link").href = el("sample").value + ".json";
}
function benchmark(study, large) {
  const kind = el("question").value;
  const rows = study.results.filter((r) => kind === "all" || kind === r.kind);
  const pair = (r) => r.kind + "-" + r.round;
  const missing = new Set(rows.filter((r) => r.tokens === null).map(pair));
  const groups = Object.entries(strategies).map(([key, [title, subtitle]]) => {
    const subset = rows.filter((r) => r.mode === key);
    return {
      key,
      title,
      subtitle,
      count: subset.length,
      tokens: sum(
        subset.filter((r) => !missing.has(pair(r))),
        (r) => r.tokens,
      ),
      ms: sum(subset, (r) => r.usage?.ms ?? r.ms),
      correct: subset.filter((r) => r.correct).length,
    };
  });
  const head = label("div", "", "score");
  head.append(
    ...["Strategy", missing.size ? "Tokens*" : "Tokens", "Time", "Exact"].map((t) =>
      label("span", t),
    ),
  );
  el("scores").replaceChildren(head);
  const max = Math.max(...groups.map((g) => g.tokens));
  for (const g of groups) {
    const row = label("div", "", "score");
    row.dataset.mode = g.key;
    const name = label("div", "");
    name.append(label("strong", g.title), label("small", g.subtitle));
    const amount = label("div", "");
    amount.append(label("b", num(g.tokens)), bar(g.tokens, max || 1));
    row.append(name, amount, label("span", time(g.ms)), label("span", g.correct + "/" + g.count));
    el("scores").append(row);
  }
  const [direct, code] = groups;
  const change = (a, b, unit) =>
    a === b ? "the same " + unit : pct(a, b) + (a < b ? " less " : " more ") + unit;
  const tokenChange =
    code.tokens === direct.tokens
      ? "the same number of tokens"
      : pct(code.tokens, direct.tokens) +
        (code.tokens < direct.tokens ? " fewer" : " more") +
        " tokens";
  el("finding").textContent =
    "Code Mode used " +
    tokenChange +
    " and took " +
    change(code.ms, direct.ms, "time") +
    " compared with direct MCP.";
  el("scope").textContent =
    (large ? 500 : 100) + " runs · totals for " + direct.count + " trials per strategy";
  const coverage = missing.size
    ? "* Token totals cover " +
      (direct.count - missing.size) +
      " matched trials per strategy. If a model timed out, that question and round are excluded from all four token totals. Time and accuracy include every trial, with 90s per timeout. "
    : "";
  el("method").textContent =
    coverage +
    (large
      ? "All four strategies ran in rotating order on a separate 500-run sample."
      : "Guided code was a separate follow-up after I saw the initial results.") +
    " Exact means the entire JSON answer matched, down to every number and the order of the rows. The fixed report already knew how to do the calculation.";
}
function trace(study) {
  const kind = el("trace-task").value;
  const row = study.results.find(
    (r) =>
      r.kind === kind &&
      r.round === Number(el("trace-round").value) &&
      r.mode === el("trace-mode").value,
  );
  el("prompt").textContent = study.questions[kind];
  el("trace-meta").textContent = [
    row.status === "timeout" ? "Timed out" : row.correct ? "Exact match" : "Did not match",
    row.tokens === null ? "Unknown tokens" : num(row.tokens) + " tokens",
    time(row.usage?.ms ?? row.ms),
    row.calls.length + " MCP call" + (row.calls.length === 1 ? "" : "s"),
  ].join(" · ");
  const body = el("trace");
  body.replaceChildren();
  if (row.mode === "focused")
    body.append(label("p", "Added instruction — " + study.focusedInstruction));
  for (const [index, c] of row.calls.entries()) {
    body.append(
      label(
        "strong",
        index +
          1 +
          ". " +
          c.tool +
          " · " +
          (c.error ? "failed" : num(c.chars) + " characters returned"),
      ),
    );
    body.append(label("pre", c.args.source || JSON.stringify(c.args, null, 2)));
    if (c.error) body.append(label("p", c.error));
    else if (c.reads)
      body.append(
        label(
          "p",
          "Read inside the program — " +
            c.reads.map((s) => s.tool + " (" + s.rows + " rows)").join(", "),
        ),
      );
  }
  body.append(
    label("strong", "Model answer"),
    label(
      "pre",
      row.status === "timeout"
        ? "No answer before the 90s limit."
        : JSON.stringify(row.answer, null, 2),
    ),
  );
  if (!row.correct)
    body.append(
      label("strong", "Expected"),
      label("pre", JSON.stringify(study.expected[kind], null, 2)),
    );
}
function naming(study) {
  const group = (mode) => study.results.filter((r) => r.mode === mode);
  const totals = (mode) => {
    const rows = group(mode);
    return {
      calls: sum(rows, (r) => r.calls.length),
      tokens: sum(rows, (r) => r.tokens),
      ms: sum(rows, (r) => r.usage.ms),
      ok: rows.filter((r) => r.correct).length,
    };
  };
  const a = totals("focused"),
    b = totals("scoped");
  el("js-story").textContent =
    "Both versions got all " +
    a.ok +
    " answers right. The prefix cut MCP calls from " +
    a.calls +
    " to " +
    b.calls +
    ", token use by " +
    pct(b.tokens, a.tokens) +
    " and time by " +
    pct(b.ms, a.ms) +
    ".";
  function pick(mode) {
    const rows = group(mode),
      s = totals(mode),
      first = rows[0].calls[0];
    el("first-line").textContent = first.args.source.split("\n")[0];
    el("js-status").textContent = first.error
      ? "ReferenceError · " + first.error
      : "The function and variable now have distinct names.";
    el("dots").replaceChildren(
      ...rows.map((r) =>
        label("span", r.calls[0].error ? "×" : "✓", r.calls[0].error ? "failed" : "worked"),
      ),
    );
    el("first-score").textContent =
      rows.filter((r) => !r.calls[0].error).length + " / " + rows.length + " on the first try";
    el("js-cost").textContent = s.calls + " calls · " + num(s.tokens) + " tokens · " + time(s.ms);
    for (const node of all("[data-api]"))
      node.setAttribute("aria-pressed", String(node.dataset.api === mode));
  }
  for (const node of all("[data-api]")) node.onclick = () => pick(node.dataset.api);
  pick("focused");
}
function replay(rows, example) {
  for (const [key, title] of [
    ["earlier", "Playwright"],
    ["vite", "Vite"],
    ["vscode", "VS Code"],
  ]) {
    const group = rows.filter((r) => r.dataset === key);
    const n = group.filter((r) => r.correct).length;
    const card = label("div", "", "outside" + (n === group.length ? "" : " miss"));
    card.append(
      link(key + ".json", title + " ↗"),
      label("span", key === "earlier" ? "500 other runs" : "100 runs"),
      label("strong", n + " / " + group.length),
    );
    el("transfer").append(card);
  }
  el("edge").textContent =
    "VS Code had zero failed jobs in the sample. Two programs tried to read a job name from an empty result.";
  const trial = example.trials.at(-1);
  el("case-question").textContent = example.question;
  el("case-code").textContent = trial.calls.at(-1).args.source;
  el("case-meta").textContent =
    "Playwright · 500 runs · " +
    num(trial.tokens) +
    " tokens · " +
    time(trial.ms) +
    " · separate CLI example";
  el("case-answer").textContent = JSON.stringify(trial.answer, null, 2);
}
function browser(data) {
  const group = (arm, variant) =>
    data.results.filter(
      (r) =>
        r.arm === arm &&
        r.variant === variant &&
        (variant === "clean" || r.result.task === "remove"),
    );
  const batch = group("batch", "clean"),
    code = group("code", "clean");
  el("browser-result").textContent =
    "On a local test app, compact planning passed " +
    batch.filter((r) => r.correct).length +
    "/9 checks using " +
    num(sum(batch, (r) => r.result.tokens)) +
    " tokens. Generated JavaScript passed " +
    code.filter((r) => r.correct).length +
    "/9 with " +
    num(sum(code, (r) => r.result.tokens)) +
    ". A map of known controls restored all nine passes, until a button changed its name.";
  function update(version) {
    const rows = group("mapped", version).filter((r) => r.result.task === "remove");
    const image = rows[0].result.steps.find((s) => s.step === 2).shot;
    el("full-shot").href = image;
    el("dialog").src = image;
    el("outcome").textContent =
      rows.filter((r) => r.correct).length +
      "/" +
      rows.length +
      " passed · " +
      {
        clean: "“Keep source” was visible.",
        layout: "The dialog buttons switched places.",
        rename: "“Keep source” became “Cancel removal”.",
      }[version];
    for (const button of all("[data-version]"))
      button.setAttribute("aria-pressed", String(button.dataset.version === version));
  }
  for (const b of all("[data-version]")) b.onclick = () => update(b.dataset.version);
  update("clean");
}
async function start() {
  const [earlier, history, large, initial, focused, rows, example, ui, names] = await Promise.all(
    [
      "earlier",
      "history",
      "large",
      "ci",
      "focused",
      "reuse",
      "investigation",
      "browser",
      "naming",
    ].map(json),
  );
  const samples = { earlier, history },
    studies = {
      earlier: large,
      history: { ...focused, results: [...initial.results, ...focused.results] },
    };
  const current = () => studies[el("sample").value];
  const refresh = () => {
    ranking(samples[el("sample").value]);
    benchmark(current(), el("sample").value === "earlier");
    if (el("inspect").open) trace(current());
  };
  for (const b of all("[data-metric]"))
    b.onclick = () => {
      metric = b.dataset.metric;
      for (const n of all("[data-metric]")) n.setAttribute("aria-pressed", String(n === b));
      ranking(samples[el("sample").value]);
    };
  el("trace-task").append(...[...el("question").options].slice(1).map((o) => o.cloneNode(true)));
  for (const [key, [name]] of Object.entries(strategies))
    el("trace-mode").append(new Option(name, key));
  el("trace-mode").value = "code";
  for (const id of ["trace-task", "trace-mode", "trace-round"])
    el(id).onchange = () => trace(current());
  el("inspect").ontoggle = () => {
    if (el("inspect").open) trace(current());
  };
  el("question").onchange = () => {
    if (el("question").value !== "all") el("trace-task").value = el("question").value;
    benchmark(current(), el("sample").value === "earlier");
    if (el("inspect").open) trace(current());
  };
  el("sample").onchange = () => {
    el("trace-round").replaceChildren(
      ...Array.from(
        { length: current().rounds },
        (_, i) => new Option("Round " + (i + 1), String(i + 1)),
      ),
    );
    refresh();
  };
  naming(names);
  browser(ui);
  replay(rows, example);
  el("study").hidden = false;
  el("loading").hidden = true;
  el("sample").onchange();
  if (location.hash) el(location.hash.slice(1))?.scrollIntoView();
}
start().catch((error) => {
  el("loading").hidden = false;
  el("loading").textContent =
    "Could not read the saved study. Open it using GitHub Pages or pnpm results. " + error.message;
});
