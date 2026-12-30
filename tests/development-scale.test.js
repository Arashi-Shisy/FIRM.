import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore, skill } from "../src/engine/index.ts";
import {
  forecast,
  design,
  designAbility,
  maxPerformance,
} from "../src/engine/design.ts";
import { execute } from "../src/engine/operations.ts";

const project = {
  role: 0,
  label: "開発",
  item: 5,
  name: "新モデル",
  effort: 1,
  goal: 150,
};
const world20 = () => world("開発規模", 42, "test", { companies: 20 });

test("同じ専門能力の増員は速度を上げるが、完成性能・効率は増員だけで上昇しない", () => {
  const g = world20();
  const small = forecast(g, project, 80, 1);
  const large = forecast(g, project, 240, 9);
  assert.equal(small.qualityAbility, large.qualityAbility);
  assert.equal(small.q, large.q);
  assert.equal(small.efficiency, large.efficiency);
  assert.ok(large.pace > small.pace && large.weeks < small.weeks);
  const expert = forecast(g, project, 100, 1);
  assert.ok(expert.q > small.q);
  assert.equal(designAbility(1000, 4), 100);
});

test("新製品と改良の上限を200点に統一し、既存の上限超え製品を下げない", () => {
  const g = world20();
  g.technology = { categories: { [g.items[5].name]: 100 }, fields: {} };
  const spec = forecast(
    g,
    { ...project, goal: 200, focus: 5, investment: 100, effort: 2 },
    1000,
    4,
  );
  assert.equal(spec.q, maxPerformance);
  assert.ok(spec.efficiency <= 1.65);
  assert.ok(design(g.items[5], 1000, 5, 2).q <= maxPerformance);
  let sku = g.items.length;
  g.items.push({
    ...g.items[5],
    name: "既存品",
    category: g.items[5].name,
    own: true,
    q: 190,
    version: 1,
    efficiency: 1,
  });
  const improve = {
    role: 0,
    label: "改良",
    item: sku,
    goal: 200,
    effort: 2,
    investment: 100,
    focus: 5,
  };
  const upgraded = forecast(g, improve, 300, 9);
  assert.ok(upgraded.q >= 190 && upgraded.q <= maxPerformance);
  g.items[sku].q = 260;
  assert.equal(forecast(g, improve, 300, 9).q, 260);
});

test("途中の増員や旧セーブで品質の過去分を水増ししない", () => {
  const g = world20();
  const t = { ...project, progress: 50, abilityWork: 50 * 60 };
  const small = forecast(g, t, 80, 1);
  const large = forecast(g, t, 240, 9);
  assert.equal(small.q, large.q);
  assert.equal(small.efficiency, large.efficiency);
  assert.equal(small.abilityWork, 3000 + 80 * small.step);
  assert.equal(large.abilityWork, 3000 + 80 * large.step);
  const old = { ...t, abilityWork: 30000 };
  const normalized = forecast(g, old, 240, 9);
  assert.equal(normalized.abilityWork, 5000 + 80 * normalized.step);
  assert.ok(normalized.q <= maxPerformance);
});

test("実際の担当人数を使った開発結果は同条件の予測どおり。保存・再開で一致する", () => {
  let g = world20();
  for (let id = 0; id < 3; id++) {
    g = apply(g, { type: "hire", id });
    g.people[id].skills[0] = 80;
  }
  g = apply(g, { type: "team", name: "開発チーム", role: 0, ids: [0, 1, 2] });
  g = apply(g, { type: "assign", index: 0, task: project });
  const u = g.units[0];
  const spec = forecast(g, u.task, skill(g, u), u.ids.length);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  // Direct execution keeps the staff, budget and technology fixed until completion.
  while (!u.task.done) execute(g, u.task, skill(g, u), u.ids);
  const lu = loaded.units[0];
  while (!lu.task.done) execute(loaded, lu.task, skill(loaded, lu), lu.ids);
  assert.equal(g.items.at(-1).q, spec.q);
  assert.equal(g.items.at(-1).efficiency, spec.efficiency);
  assert.deepEqual(loaded.items.at(-1), g.items.at(-1));
  // And a real weekly turn records the normalized quality work.
  const weekly = world20();
  weekly.people[0].hired = true;
  weekly.units = [{ role: 0, name: "開発", ids: [0], task: { ...project } }];
  advance(weekly);
  assert.ok(
    weekly.units[0].task.abilityWork <= 100 * weekly.units[0].task.progress,
  );
});
