import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { simulationOptions, simulationReport } from "./support/sim-options.js";

test("引数なしの完全検証は全規模・全シード・従来の期間を維持する", () => {
  const world = simulationOptions("world", []);
  assert.equal(world.mode, "full");
  assert.deepEqual(world.companies, [20, 300, 500]);
  assert.deepEqual(world.seeds, [42, 7, 2026]);
  assert.equal(world.weeks, null);
  const strategies = simulationOptions("strategies", []);
  assert.deepEqual(strategies.companies, [20, 500]);
  assert.deepEqual(strategies.seeds, [42, 7, 2026]);
  assert.deepEqual(strategies.markets, [5, 6]);
  assert.deepEqual(strategies.largeMarkets, [18, 128]);
  assert.equal(strategies.weeks, null);
});

test("短期検証は独立し、指定条件は重点モードでのみ有効", () => {
  const world = simulationOptions("world", ["--mode=smoke"]);
  assert.deepEqual(world.companies, [20, 500]);
  assert.deepEqual(world.seeds, [42]);
  assert.equal(world.weeks, 13);
  const strategy = simulationOptions("strategies", ["--mode=smoke"]);
  assert.deepEqual(strategy.companies, [20]);
  assert.deepEqual(strategy.markets, [5]);
  assert.equal(strategy.weeks, 13);
  const focused = simulationOptions("strategies", [
    "--mode=focused",
    "--companies=500",
    "--seed=7",
    "--market=128",
    "--weeks=52",
  ]);
  assert.deepEqual(focused.companies, [500]);
  assert.deepEqual(focused.seeds, [7]);
  assert.deepEqual(focused.largeMarkets, [128]);
  assert.equal(focused.weeks, 52);
});

test("不明な引数、完全検証の条件縮小、未対応条件を拒否する", () => {
  for (const args of [
    ["--seed=42"],
    ["--mode=smoke", "--weeks=1"],
    ["--mode=unknown"],
    ["--mode=focused", "--companies=100"],
    ["--mode=focused", "--weeks=0"],
    ["--mode=focused", "--seed=nan"],
    ["--mode=focused", "--market=5"],
    ["--typo"],
    ["--mode=focused", "--weeks=261"],
  ])
    assert.throws(() => simulationOptions("world", args));
  assert.throws(() =>
    simulationOptions("strategies", ["--mode=focused", "--companies=300"]),
  );
  assert.throws(() =>
    simulationOptions("strategies", [
      "--mode=focused",
      "--companies=500",
      "--market=5",
    ]),
  );
});

test("要約とは別に詳細結果を保存し、短期成功と完全成功を区別する", () => {
  const dir = mkdtempSync(join(tmpdir(), "firm-test-report-"));
  try {
    for (const [mode, status] of [
      ["full", "passed"],
      ["smoke", "scoped-passed"],
    ]) {
      const output = join(dir, mode + ".json");
      const report = simulationReport(
        simulationOptions("world", ["--mode=" + mode, "--output=" + output]),
      );
      report.row({ seed: 42, final: { active: 84 } });
      assert.equal(JSON.parse(readFileSync(output)).status, "running");
      report.finish();
      const result = JSON.parse(readFileSync(output));
      assert.equal(result.status, status);
      assert.deepEqual(result.results, [{ seed: 42, final: { active: 84 } }]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("失敗時は非ゼロ終了し、先行結果・失敗条件・期待値を保持する", () => {
  const dir = mkdtempSync(join(tmpdir(), "firm-test-report-"));
  try {
    const output = join(dir, "failed.json");
    const script = `
      import assert from "node:assert/strict";
      import {simulationReport, simulationOptions} from "./tests/support/sim-options.js";
      const r = simulationReport(simulationOptions("world", ["--output=" + process.argv[1]]));
      r.row({ seed: 42 });
      try { assert.equal(1, 0); } catch (e) { r.fail(e, { seed: 7, week: 50 }); }
    `;
    const child = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", script, output],
      { encoding: "utf8" },
    );
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, /"seed":7/);
    const result = JSON.parse(readFileSync(output));
    assert.equal(result.status, "failed");
    assert.deepEqual(result.results, [{ seed: 42 }]);
    assert.deepEqual(result.failure.context, { seed: 7, week: 50 });
    assert.equal(result.failure.actual, 1);
    assert.equal(result.failure.expected, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
