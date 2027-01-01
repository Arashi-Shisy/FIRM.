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

test("NPCの選考に職歴から推定する品目経験を用い、隠れた成長度や真の習熟値を参照しない", async () => {
  const { observedProductAbility, companyUnitCategories } =
    await import("../src/engine/workSpecialization.ts");
  const g = restore(base);
  const [a, b] = g.economy.profiles;
  g.people[0].skills[1] = 100;
  g.people[1].skills[1] = 90;
  a.priorCareer = [
    { from: -104, to: -1, role: 1, category: "洗濯洗剤", effectiveWeeks: 104 },
  ];
  b.priorCareer = [
    {
      from: -104,
      to: -1,
      role: 1,
      category: "スマートフォン",
      effectiveWeeks: 104,
    },
  ];
  a.productExperience = {};
  b.productExperience = {};
  assert.ok(
    observedProductAbility(g, 1, 1, ["スマートフォン"]) >
      observedProductAbility(g, 0, 1, ["スマートフォン"]),
  );
  const before = observedProductAbility(g, 1, 1, ["スマートフォン"]);
  b.familiarity = { 1: { スマートフォン: 0 } };
  b.growth = 5;
  b.sense = 5;
  assert.equal(observedProductAbility(g, 1, 1, ["スマートフォン"]), before);
  assert.ok(
    observedProductAbility(g, 1, 1, ["タブレット"]) >
      observedProductAbility(g, 1, 1, ["洗濯洗剤"]),
  );
  const u = {
    role: 1,
    ids: [],
    name: "欠員",
    vacancy: { role: 1, item: 5, label: "生産" },
  };
  assert.deepEqual(companyUnitCategories(g, 0, u), ["スマートフォン"]);
});

test("NPC再配置で高い基礎能力の未経験者より専門経験のある候補を選べる", async () => {
  const { companiesForWeek } = await import("../src/engine/business.ts");
  const { redeploy } = await import("../src/engine/workforce.ts");
  const g = restore(base);
  const company = 0;
  const { business } = g.economy.firms[company];
  const [a, b] = business.units.flatMap((u) => u.ids).slice(0, 2);
  g.people[a].skills[1] = 100;
  g.people[b].skills[1] = 90;
  for (const id of [a, b]) {
    const p = g.economy.profiles[id];
    p.job = 1;
    p.productExperience = {};
    p.priorCareer = [
      {
        from: -104,
        to: -1,
        role: 1,
        category: id === a ? "洗濯洗剤" : "スマートフォン",
        effectiveWeeks: 104,
      },
    ];
  }
  const u = {
    role: 1,
    ids: [],
    name: "スマホ工場",
    vacancy: { role: 1, item: 5, label: "生産" },
  };
  business.units = [u];
  const c = companiesForWeek(g, g.week)[company];
  redeploy(c, [a, b]);
  assert.deepEqual(u.ids, [b]);
  assert.equal(u.task.item, 5);
});
