import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tokens } from "../src/model.ts";
import { mutations } from "../src/cases.ts";
import type { Run } from "../src/run.ts";

test("published evidence balances and every screenshot resolves", () => {
  const {
    data,
    measured,
    catches,
  }: {
    data: { result: Run; correct: boolean; version: string; round: number }[];
    measured: Record<
      string,
      { tokens: number; ms: number; passed: number; calls: number; trials: number }
    >;
    catches: Record<string, number>;
  } = JSON.parse(readFileSync("docs/results.json", "utf8"));
  const frames = new Set<string>();
  for (const { result: r } of data) {
    assert.equal(
      r.tokens,
      r.usage.reduce((total, u) => total + tokens(u), 0),
    );
    assert.equal(r.usage.length, r.steps.filter((s) => s.decision).length);
    assert.equal(r.steps.at(-1)!.ms <= r.ms, true);
    for (const step of r.steps) frames.add(step.shot);
  }
  for (const shot of frames) {
    assert.match(shot, /^frames\/[a-f0-9]{20}\.png$/);
    const hash = createHash("sha256")
      .update(readFileSync("docs/" + shot))
      .digest("hex");
    assert.equal(shot, "frames/" + hash.slice(0, 20) + ".png");
  }
  const clean = data.filter((d) => d.version === "clean");
  for (const [mode, total] of Object.entries(measured)) {
    const group = clean.filter((d) => d.result.mode === mode).map((d) => d.result);
    assert.deepEqual(total, {
      trials: group.length,
      passed: group.filter((r) => r.passed).length,
      tokens: group.reduce((v, r) => v + r.tokens, 0),
      ms: group.reduce((v, r) => v + r.ms, 0),
      calls: group.reduce((v, r) => v + r.usage.length, 0),
    });
  }
  for (const [mode, count] of Object.entries(catches)) {
    const detected = mutations.filter((fault) => {
      const r = data.find((x) => x.version === fault.version && x.result.mode === mode)?.result;
      assert.ok(r);
      return !r.passed && r.issue === fault.error && r.steps.at(-1)?.step === fault.step;
    });
    assert.equal(detected.length, count);
  }
  const mix = clean.filter((x) => x.result.mode === (x.round === 1 ? "batch" : "replay"));
  assert.equal(mix.length, 9);
  assert.equal(
    mix.reduce((t, d) => t + d.result.tokens, 0),
    5846,
  );
  assert.equal(
    mix.reduce((t, d) => t + d.result.ms, 0),
    17836,
  );
});
