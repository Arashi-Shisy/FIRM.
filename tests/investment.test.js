import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  apply,
  execute,
  restore,
  world,
} from "../src/engine/index.ts";
import { A } from "../src/engine/accounting.ts";
import { expertise, forecast, difficulty } from "../src/engine/design.ts";
import { awareness, publicize, releases } from "../src/engine/publicity.ts";
function setup(role = 0) {
  let g = world("試作", 42, "fixed", { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  return apply(g, { type: "team", name: "企画班", role, ids: [0] });
}
test("工数と投資、担当交代、関連技術、製品沿革を保存する", () => {
  const g = setup();
  const t = { label: "研究", role: 0, item: 5, name: "一号" };
  const first = forecast(g, t, 65);
  assert.equal(first.kind, "未経験分野");
  assert.ok(difficulty(g.items[12]) < difficulty(g.items[21]));
  assert.ok(forecast(g, { ...t, investment: 30 }, 65).weeks < first.weeks);
  assert.ok(forecast(g, { ...t, goal: 140 }, 65).weeks > first.weeks);
  const state = apply(g, { type: "assign", index: 0, task: t });
  advance(state);
  const old = state.units[0].task;
  const edited = apply(state, {
    type: "editTask",
    index: 0,
    task: { ...t, investment: 24, focus: -3 },
  });
  const loaded = restore(JSON.parse(JSON.stringify(edited)));
  const current = loaded.units[0].task;
  assert.equal(current.progress, old.progress);
  assert.equal(current.project.cost, 12);
  const plan = forecast(loaded, current, 80);
  for (let i = 0; i < plan.weeks; i++) execute(loaded, current, 80, [1]);
  assert.ok(current.done);
  const x = loaded.items.at(-1);
  assert.equal(x.q, plan.q);
  assert.equal(x.efficiency, plan.efficiency);
  assert.deepEqual(current.contributors, [0, 1]);
  assert.equal(current.project.cost, 12 + plan.weeks * 24);
  assert.ok(
    loaded.economy.profiles[0].career
      .at(-1)
      .includes(current.project.cost + "万円"),
  );
  assert.match(loaded.economy.profiles[1].career.at(-1), /一号/);
  assert.ok(expertise(loaded, g.items[5]) > expertise(loaded, g.items[6]));
  assert.ok(expertise(loaded, g.items[6]) > expertise(loaded, g.items[12]));
  const next = forecast(
    loaded,
    { ...t, predecessor: loaded.items.length - 1 },
    65,
  );
  assert.ok(
    next.required < first.required &&
      next.q > first.q &&
      next.efficiency > first.efficiency,
  );
  const legacy = structuredClone(loaded);
  delete legacy.technology;
  assert.deepEqual(restore(legacy).technology, loaded.technology);
});
test("製品広告は予算と競争で差が出て、終了後は減衰し在庫なしで売上を生まない", () => {
  const g = setup(5);
  const ad = {
    role: 5,
    mode: 0,
    item: 5,
    label: "告知",
    budget: 8,
    duration: 2,
  };
  const other = restore(g);
  const high = restore(g);
  publicize(other, { ...ad }, 80, 100);
  publicize(high, { ...ad }, 80);
  assert.ok(awareness(other.items[5]) < awareness(high.items[5]));
  const run = apply(g, { type: "assign", index: 0, task: ad });
  advance(run);
  const resumed = restore(run);
  advance(resumed);
  const peak = resumed.items[5].ad;
  assert.equal(resumed.units[0].task.spent, 16);
  assert.equal(resumed.history.at(-1).sales, 0);
  assert.equal(resumed.publicity.campaigns.length, 1);
  assert.equal(resumed.publicity.campaigns[0].spent, 16);
  advance(resumed);
  assert.ok(peak > resumed.items[5].ad);
  assert.equal(resumed.book.weeks.at(-1)[A.Ads], 0);
  assert.equal(resumed.brand, 0);
});
test("企業広告は知名度だけを伸ばし、IRは実際の投資を一度だけ発信する", () => {
  let g = setup(5);
  const initial = awareness(g.items[5]);
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 5, mode: 1, label: "広報", duration: 1 },
  });
  advance(g);
  assert.ok(g.publicity.fame > 0);
  assert.equal(g.brand, 0);
  assert.equal(awareness(g.items[5]), initial);
  g = apply(g, { type: "invest" });
  const event = releases(g).find((x) => x.key === "plant2");
  assert.ok(event);
  const ir = { role: 5, mode: 2, label: "決算", message: event.key };
  g = apply(g, { type: "editTask", index: 0, task: ir });
  advance(g);
  assert.equal(g.book.weeks.at(-1)[A.Ads], 5);
  assert.ok(g.news.some((n) => n.body.includes("設備投資 260万円")));
  assert.equal(g.stock, 100);
  assert.equal(releases(g).length, 0);
  g = apply(restore(g), { type: "editTask", index: 0, task: ir });
  advance(g);
  assert.equal(g.book.weeks.at(-1)[A.Ads], 0);
});

test("決算のIRは期末まで発信できず、発表できる対象から古い決算が外れる", () => {
  const g = setup(5);
  for (let i = 0; i < 12; i++) advance(g);
  assert.equal(releases(g).length, 0);
  advance(g);
  const result = releases(g).find((r) => r.key === "q13");
  assert.ok(result.impact < 0);
  for (let i = 0; i < 13; i++) advance(g);
  assert.equal(
    releases(g).some((r) => r.key === "q13"),
    false,
  );
  assert.ok(releases(g).some((r) => r.key === "q26"));
});
