import test from "node:test";
import assert from "node:assert/strict";
import { world, skill, execute, restore } from "../src/engine/index.ts";
import { facility, install } from "../src/engine/facilities.ts";
import { receive } from "../src/engine/exchange.ts";
import { A, playerPost } from "../src/engine/accounting.ts";
import { productionQualityAbility } from "../src/engine/operations.ts";

function makeCrew(g, members, ability, item) {
  const ids = Array.from({ length: members }, (_, i) => i);
  for (const id of ids) {
    g.people[id].skills[1] = ability;
    g.economy.profiles[id].experience = 0;
    // Isolate the headcount/quality invariant from unfamiliarity.
    g.economy.profiles[id].familiarity = {
      1: { [g.items[item].category ?? g.items[item].name]: 100 },
    };
  }
  const u = {
    role: 1,
    name: "検証班",
    ids,
    task: { role: 1, item, target: 1, label: g.items[item].name },
  };
  g.units = [u];
  install(g, facility(g.items[item]));
  return u;
}

test("同じ個人技能の増員は生産能力を増やすが、素材品質を水増ししない", () => {
  for (const [members, expected] of [
    [1, 60],
    [4, 120],
    [16, 240],
  ]) {
    const g = world("素材品質", 42, "test", { companies: 20 });
    const u = makeCrew(g, members, 60, 1); // Steel has no material inputs.
    const ability = skill(g, u);
    assert.equal(ability, expected);
    assert.equal(execute(g, u.task, ability, u.ids, 1), "1 個 生産");
    assert.equal(g.items[1].quality, 60);
    assert.equal(g.items[1].batch, 60);
  }
  assert.equal(productionQualityAbility(480, 16), 100);
  assert.equal(productionQualityAbility(-20, 1), 0);
});

test("製造品質は材料・設計・個人技能で決まり、人数だけでは変わらない", () => {
  function build(members, ability, materialsQuality) {
    const g = world("スマホ品質", 42, "test", { companies: 20 });
    const item = g.items.length;
    const category = g.items[5].name;
    g.items.push({
      ...g.items[5],
      name: "検証スマホ",
      own: true,
      category,
      q: 100,
      qty: 0,
    });
    for (const [id, quality] of [
      [0, materialsQuality],
      [4, materialsQuality],
    ]) {
      playerPost(g, A.Inventory, A.Cash, 10);
      receive(g.items[id], 1, 10, quality);
    }
    const u = makeCrew(g, members, ability, item);
    assert.equal(execute(g, u.task, skill(g, u), u.ids, 1), "1 個 生産");
    assert.equal(g.items[item].q, 100); // Design is not manufacturing quality.
    assert.equal(g.items[item].batches[0].revision.performance, 100);
    return g.items[item].quality;
  }
  assert.equal(build(1, 60, 80), 83);
  assert.equal(build(4, 60, 80), 83);
  assert.equal(build(16, 60, 80), 83);
  assert.equal(build(1, 90, 80), 89);
  assert.equal(build(1, 60, 100), 92);
});

test("ロードした既存在庫の品質は変更せず、新規生産分だけ新式で加重平均する", () => {
  const g = world("旧在庫品質", 42, "test", { companies: 20 });
  playerPost(g, A.Inventory, A.Cash, 10);
  receive(g.items[1], 1, 10, 240);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(loaded.items[1].quality, 240);
  const u = makeCrew(loaded, 4, 60, 1);
  assert.equal(
    execute(loaded, u.task, skill(loaded, u), u.ids, 1),
    "1 個 生産",
  );
  assert.equal(loaded.items[1].qty, 2);
  assert.equal(loaded.items[1].quality, 150);
});
