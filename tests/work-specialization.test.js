import test from "node:test";
import assert from "node:assert/strict";
import { world, restore, skill, apply } from "../src/engine/index.ts";
import { tradePoints } from "../src/engine/types.ts";
import { unitCategories } from "../src/engine/workSpecialization.ts";
import { productionQualityAbility } from "../src/engine/operations.ts";
import { productionPlan } from "../src/engine/planning.ts";
import { tradeViews } from "../src/engine/portfolio.ts";
const base = world("専門性", 42, "career-b2", { companies: 20 });
const idOf = (g, name) => g.items.findIndex((p) => p.name === name);
test("実効能力は職種×品目、同じ技能のスマホ経験はPCに部分転用・洗剤には転用しない", () => {
  const g = restore(base);
  for (let i = 0; i < 4; i++) {
    g.people[i].skills[1] = 100;
    const p = g.economy.profiles[i];
    p.experience = 0;
    p.familiarity = { 1: { スマートフォン: 100 } };
  }
  const u = {
    role: 1,
    ids: [0],
    name: "班",
    task: { role: 1, item: idOf(g, "スマートフォン") },
  };
  const cases = [
    ["スマートフォン", 100],
    ["タブレット", 94],
    ["ノートPC", 85],
    ["TV", 75],
    ["洗濯洗剤", 70],
  ];
  for (const [item, expected] of cases)
    assert.equal(skill(g, u, idOf(g, item)), expected);
  const multi = { ...u, ids: [0, 1, 2, 3] };
  assert.equal(skill(g, multi), 200);
  assert.equal(
    productionQualityAbility(skill(g, multi), multi.ids.length),
    100,
  );
  assert.equal(
    skill(g, { ...u, role: 4, task: { role: 4 } }),
    g.people[0].skills[4],
  );
});
test("複数取引品目・店舗は共有能力を加算せず、見積では対象品目能力を使う", () => {
  const g = restore(base),
    p = g.economy.profiles[0];
  p.experience = 0;
  g.people[0].skills[2] = 100;
  g.people[0].skills[3] = 100;
  p.familiarity = { 2: { スマートフォン: 100 }, 3: { スマートフォン: 100 } };
  const phone = idOf(g, "スマートフォン"),
    detergent = idOf(g, "洗濯洗剤");
  const task = {
    role: 2,
    item: phone,
    count: 16,
    buy: false,
    company: 0,
    more: [{ role: 2, item: detergent, count: 16, buy: false, company: 1 }],
  };
  const u = { role: 2, ids: [0], name: "営業", task };
  const views = tradeViews([u]);
  assert.equal(skill(g, u), 85);
  assert.equal(tradePoints(skill(g, u)), 7);
  assert.equal(skill(g, u, phone), 100);
  assert.equal(skill(g, views[1], detergent), 70);
  const own = g.items.length;
  g.items.push({
    ...g.items[phone],
    own: true,
    category: "スマートフォン",
    name: "凪 LYNX",
  });
  const shop = {
    role: 3,
    ids: [0],
    name: "店舗",
    task: { role: 3, list: [phone, own, detergent], name: "店", rate: 125 },
  };
  assert.deepEqual(unitCategories(g, shop), ["スマートフォン", "洗濯洗剤"]);
  assert.equal(skill(g, shop), 85);
});
test("旧データの現配属は習熟度を捏造せず従来通り、別品目の新規配属は経験を反映", () => {
  let g = restore(base);
  g = apply(g, { type: "hire", id: 0, job: 1, salary: 9 });
  g = apply(g, { type: "team", role: 1, name: "班", ids: [0] });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 1, item: 1, label: "鋼材" },
    install: "small",
  });
  g.people[0].skills[1] = 100;
  const p = g.economy.profiles[0];
  p.experience = 0;
  for (const k of [
    "priorCareer",
    "familiarity",
    "productExperience",
    "legacyCareer",
    "legacyNeutral",
  ])
    delete p[k];
  p.assignments = [];
  const loaded = restore(g);
  const lp = loaded.economy.profiles[0];
  assert.deepEqual(lp.familiarity, {});
  assert.deepEqual(lp.legacyNeutral, { 1: ["鋼材"] });
  assert.equal(skill(loaded, loaded.units[0]), 100);
  assert.equal(
    skill(loaded, loaded.units[0], idOf(loaded, "スマートフォン")),
    70,
  );
  assert.deepEqual(
    restore(loaded).economy.profiles[0].legacyNeutral,
    lp.legacyNeutral,
  );
});
