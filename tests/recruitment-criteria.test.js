import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore } from "../src/engine/index.ts";
import { recruitment } from "../src/engine/recruitment.ts";
import {
  cvFamiliarity,
  matchesExperience,
  experiencePreference,
  applicantQueueCapacity,
  recruitmentCategories,
} from "../src/engine/recruitmentCriteria.ts";
test("即戦力条件は直接・関連する公開経歴のみ、35実働週が標準", () => {
  const g = world("求人", 42, "criteria", { companies: 20 });
  const p = g.economy.profiles[0];
  const key = "スマートフォン",
    related = "タブレット";
  p.priorCareer = [];
  p.productExperience = { 1: { [key]: 34 } };
  p.familiarity = { 1: { [key]: 100 } };
  const required = { category: key, experience: "required" };
  assert.equal(matchesExperience(g, 0, 1, required), false);
  p.productExperience[1][key] = 35;
  p.familiarity = { 1: { [key]: 0 } };
  assert.equal(matchesExperience(g, 0, 1, required), true);
  assert.ok(cvFamiliarity(g, 0, 1, key) > 50);
  assert.equal(
    matchesExperience(g, 0, 1, { category: related, experience: "required" }),
    false,
  );
  p.productExperience[1][key] = 104;
  assert.equal(
    matchesExperience(g, 0, 1, { category: related, experience: "required" }),
    true,
  );
  assert.equal(
    matchesExperience(g, 0, 1, { category: "洗剤", experience: "required" }),
    false,
  );
  assert.ok(
    experiencePreference(g, 0, 1, { category: key, experience: "preferred" }) >
      0,
  );
  assert.equal(
    matchesExperience(g, 0, 1, { category: "洗剤", experience: "preferred" }),
    true,
  );
  p.productExperience = {};
  p.legacyCareer = true;
  assert.equal(cvFamiliarity(g, 0, 1, key), undefined);
  assert.equal(matchesExperience(g, 0, 1, required), false);
  assert.equal(
    matchesExperience(g, 0, 1, { category: key, experience: "any" }),
    true,
  );
  assert.equal(applicantQueueCapacity(0), 4);
  assert.equal(applicantQueueCapacity(100), 20);
  assert.deepEqual(recruitmentCategories(g, 4), []);
});
test("求人条件を操作で保存・復元し、不正な品目や新卒への条件は拒否", () => {
  let g = world("求人", 42, "criteria", { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", role: 4, name: "採用", ids: [0] });
  const category = recruitmentCategories(g, 1)[0];
  const criteria = { category, experience: "required" };
  assert.throws(() =>
    recruitment(g, 0, 1, 1, 12, undefined, undefined, {
      category: "存在しない品目",
      experience: "required",
    }),
  );
  assert.throws(() =>
    recruitment(g, 1, 1, 1, 12, undefined, undefined, criteria),
  );
  g = apply(g, {
    type: "assign",
    index: 0,
    task: recruitment(g, 0, 1, 99, 12, undefined, undefined, criteria),
  });
  assert.deepEqual(g.units[0].task.campaign.criteria, criteria);
  assert.equal(g.units[0].task.campaign.goal, 1);
  assert.equal(g.units[0].task.campaign.openEnded, true);
  const r = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(
    r.units[0].task.campaign,
    JSON.parse(JSON.stringify(g.units[0].task.campaign)),
  );
});

test("実際の中途募集で必須条件を満たす求職者にだけ応募が届く", async () => {
  const { recruitingRound, seeking } =
    await import("../src/engine/recruitment.ts");
  let g = world("求人", 42, "criteria", { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", role: 4, name: "採用", ids: [0] });
  const category = recruitmentCategories(g, 1)[0];
  const ids = g.people.flatMap((_, i) => (seeking(g, i) ? [i] : []));
  const qualified = ids.slice(0, 3);
  for (const i of ids) {
    const p = g.economy.profiles[i];
    p.priorCareer = [];
    p.productExperience = qualified.includes(i)
      ? { 1: { [category]: 52 } }
      : {};
    p.legacyCareer = false;
    p.preference = 1;
  }
  g = apply(g, {
    type: "assign",
    index: 0,
    task: recruitment(g, 0, 1, 100, 30, undefined, undefined, {
      category,
      experience: "required",
    }),
  });
  const c = g.units[0].task.campaign;
  c.weeks = 2;
  c.ability = 100;
  recruitingRound(g);
  assert.ok(c.offers.length > 0);
  assert.ok(c.offers.every((i) => qualified.includes(i)));
});
