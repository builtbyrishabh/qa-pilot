const $ = (s) => document.querySelector(s);
const number = (n) => n.toLocaleString("en-US");
const sec = (ms) => (ms / 1000).toFixed(2) + "s";
const saving = (a, b) => ((1 - b / a) * 100).toFixed(1) + "%";
const titles = {
  mcp: "Full MCP snapshots",
  compact: "Compact snapshots",
  "full-batch": "Full snapshots + batching",
  batch: "Compact + batching",
  replay: "Checked replay",
};
const study = await fetch("./results.json")
  .then((r) => r.json())
  .catch(() => {
    $("#lead").textContent =
      "Serve this folder over HTTP to view the evidence. See README for instructions.";
    throw Error("Cannot load results");
  });
const { meta, measured: m, tasks, data, catches, mutations } = study;
const select = (task, mode, round) =>
  data.find(
    (row) =>
      row.version === "clean" &&
      row.result.task === task &&
      row.result.mode === mode &&
      row.round === round,
  )?.result;
$("#lead").textContent =
  "Planning several actions together with a smaller view of the page used " +
  saving(m.mcp.tokens, m.batch.tokens) +
  " fewer tokens and " +
  saving(m.mcp.ms, m.batch.ms) +
  " less time across " +
  m.batch.trials +
  " clean runs. Replay used no model calls.";
for (let n = 1; n <= meta.rounds; n++) $("#round").add(new Option("Round " + n, n));
const panes = [...document.querySelectorAll("article")];
let runs = [],
  pos = 0,
  playing = false,
  previous = 0,
  duration = 0;
function halt() {
  playing = false;
  $("#play").textContent = pos === duration ? "↻ Replay" : "▶ Play";
}
function choose() {
  runs = ["mcp", $("#mode").value].map((mode) =>
    select($("#task").value, mode, Number($("#round").value)),
  );
  if (runs.some((r) => !r)) return;
  duration = Math.max(...runs.map((r) => r.ms));
  $("#clock").max = duration;
  panes.forEach((pane, i) => {
    const r = runs[i];
    pane.innerHTML =
      '<div class="pane-title"><h3></h3><span class="state"></span></div><a class="frame" target="_blank"><img alt="Recorded page state"></a><div class="stats"><div><b>0</b>tokens</div><div><b>0</b>model calls</div><div><b>0</b>elapsed</div></div><div class="stepbar"></div><p class="status"></p>';
    pane.querySelector("h3").textContent = titles[r.mode];
    for (const s of r.steps) {
      const b = document.createElement("button");
      b.title = s.step ? tasks[r.task].steps[s.step - 1].do : "Starting state";
      b.setAttribute("aria-label", b.title + " at " + sec(s.ms));
      b.onclick = () => {
        render(s.ms);
        halt();
      };
      pane.querySelector(".stepbar").append(b);
      const image = new Image();
      image.src = s.shot;
    }
  });
  render(duration);
  halt();
}
function render(t) {
  pos = Math.max(0, Math.min(duration, t));
  $("#clock").value = pos;
  $("#time").textContent = sec(pos) + " / " + sec(duration);
  panes.forEach((pane, i) => {
    const r = runs[i],
      done = r.steps.filter((s) => s.ms <= pos);
    const s = done.at(-1) ?? r.steps[0];
    const frame = pane.querySelector(".frame"),
      img = frame.querySelector("img");
    if (img.getAttribute("src") !== s.shot) {
      img.src = s.shot;
      frame.href = s.shot;
      img.style.transform =
        r.task === "remove" && [2, 4].includes(s.step) ? "translateY(-14%)" : "";
    }
    const used = r.usage.slice(0, done.filter((s) => s.decision).length);
    const values = [
      number(used.reduce((sum, u) => sum + u.input + u.write + u.read + u.output, 0)),
      used.length,
      sec(Math.min(r.ms, pos)),
    ];
    pane.querySelectorAll("b").forEach((b, i) => (b.textContent = values[i]));
    pane.querySelector(".state").textContent =
      pos >= r.ms ? (r.passed ? "✓ Passed" : "Failed") : pos === 0 ? "Ready" : "Running";
    pane
      .querySelectorAll(".stepbar button")
      .forEach((b, j) => b.classList.toggle("done", j < done.length));
    pane.querySelector(".status").textContent =
      s.issue ??
      (s.step
        ? s.step + " / " + tasks[r.task].steps.length + " · " + tasks[r.task].steps[s.step - 1].do
        : "Opening the library");
  });
}
function tick(now) {
  if (!playing) return;
  render(pos + (now - previous) * Number($("#speed").value));
  previous = now;
  if (pos === duration) halt();
  else requestAnimationFrame(tick);
}
$("#play").onclick = () => {
  if (playing) return halt();
  if (pos === duration) render(0);
  playing = true;
  previous = performance.now();
  $("#play").textContent = "Ⅱ Pause";
  requestAnimationFrame(tick);
};
$("#clock").oninput = (e) => {
  render(+e.target.value);
  halt();
};
$("#focus").onclick = () => {
  const on = document.body.classList.toggle("focus");
  $("#focus").textContent = on ? "Exit focus" : "Focus view";
  window.scrollTo(0, 0);
};
for (const id of ["#round", "#mode", "#task"]) $(id).onchange = choose;
choose();
$("#lab").hidden = false;
$("#scope").textContent =
  "Totals for " +
  meta.rounds +
  " rounds each of removal, filtering and preview. Every strategy used the same acceptance checks.";
for (const [key, v] of Object.entries(m)) {
  const tr = $("tbody").insertRow();
  for (const cell of [
    titles[key],
    v.calls,
    number(v.tokens),
    sec(v.ms),
    v.passed + " / " + v.trials,
  ])
    tr.insertCell().textContent = cell;
  tr.style.setProperty("--width", (v.tokens / m.mcp.tokens) * 100 + "%");
}
$("#insight").textContent =
  "Compact snapshots alone saved " +
  saving(m.mcp.tokens, m.compact.tokens) +
  " of tokens. The number of model requests stayed at " +
  m.compact.calls +
  ". Batching with compact snapshots brought it to " +
  m.batch.calls +
  ". Replay requires a previously verified recipe.";
$("#totals").hidden = false;
const labels = {
  "cancel-deletes": "Cancel deletes the lesson",
  noop: "Confirm does nothing",
  collateral: "A second lesson disappears",
  volatile: "Removal is lost on reload",
  missing: "Confirm button disappears",
  "leaky-filter": "Other creators leak into results",
  "wrong-count": "Preview count is incorrect",
};
$("#score").textContent =
  "Seeded faults caught at the expected step with the expected assertion. Full snapshots " +
  catches.mcp +
  "/7, compact batches " +
  catches.batch +
  "/7, replay " +
  catches.replay +
  "/7.";
for (const fault of mutations) {
  const rows = data.filter((x) => x.version === fault.version);
  if (!rows.length) continue;
  const b = document.createElement("button");
  b.textContent = labels[fault.version];
  const count = document.createElement("span");
  count.textContent = rows.filter((x) => x.correct).length + " / " + rows.length;
  b.append(count);
  b.onclick = () => {
    $("#cases")
      .querySelectorAll("button")
      .forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    const run = (rows.find((x) => x.result.mode === "replay") ?? rows[0]).result;
    const last = run.steps.at(-1);
    $("#evidence").href = last.shot;
    $("#evidence img").src = last.shot;
    $("#why").textContent =
      titles[run.mode] + " · Step " + last.step + " · " + (run.issue ?? "Unexpected pass");
  };
  $("#cases").append(b);
}
$("#cases button")?.click();
const fix = data.find((x) => x.version === "rename" && x.result.mode === "repair")?.result;
if (fix)
  $("#repair").textContent =
    "One harmless copy change broke the original replay. A targeted repair " +
    (fix.passed ? "passed" : "failed") +
    " with " +
    number(fix.tokens) +
    " tokens. The original checks stayed fixed.";
$("#faults").hidden = false;
$("#reveal").oninput = (e) => $(".wipe").style.setProperty("--reveal", e.target.value + "%");
