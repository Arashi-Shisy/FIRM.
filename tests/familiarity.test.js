import test from "node:test";
import assert from "node:assert/strict";
import { seedWorld } from "../src/engine/catalog.ts";
import {
  categorizedProduct,
  productAffinity,
  productCategory,
} from "../src/engine/productAffinity.ts";
import {
  effectiveFamiliarity,
  learnFamiliarity,
  specializedAbility,
} from "../src/engine/familiarity.ts";

test("標準世界150品目すべてに技術・販路の関連カテゴリがある", () => {
  const g = seedWorld("習熟度", 42, "affinity", { companies: 500 });
  const names = g.items.map(productCategory);
  assert.equal(names.length, 150);
  assert.equal(new Set(names).size, 150);
  for (const a of names) {
    assert.ok(categorizedProduct(a), a);
    for (const b of names) {
      for (const role of [0, 1, 2, 3, 5, 6]) {
        const affinity = productAffinity(role, a, b);
        assert.ok(affinity >= 0 && affinity <= 100);
        assert.equal(affinity, productAffinity(role, b, a));
        assert.equal(affinity === 100, a === b);
      }
      assert.equal(productAffinity(4, a, b), 0);
    }
  }
});

test("スマホの生産経験はタブレットやPCに活き、洗剤には転用しない", () => {
  const experience = { 1: { スマートフォン: 100 } };
  for (const [name, affinity, skill] of [
    ["スマートフォン", 100, 100],
    ["タブレット", 80, 94],
    ["ノートPC", 50, 85],
    ["TV", 15, 74.5],
    ["洗濯洗剤", 0, 70],
  ]) {
    assert.equal(effectiveFamiliarity(experience, 1, name), affinity);
    assert.ok(
      Math.abs(specializedAbility(100, experience, 1, name) - skill) < 1e-9,
    );
  }
  assert.equal(productAffinity(1, "コンパクトカー", "洗濯洗剤"), 0);
  assert.ok(productAffinity(1, "コンパクトカー", "SUV") >= 80);
  // Distribution shares channels even when manufacturing differs.
  assert.equal(productAffinity(1, "スマートフォン", "ノートPC"), 50);
  assert.equal(productAffinity(2, "スマートフォン", "ノートPC"), 85);
  assert.equal(productAffinity(3, "洗濯洗剤", "コスメ"), 70);
  assert.equal(productAffinity(1, "洗濯洗剤", "コスメ"), 20);
});

test("品目の製品名や版が違ってもカテゴリ習熟度を共有し、品目のない業務は基礎能力のまま", () => {
  const record = { 1: { スマートフォン: 100 }, 4: { スマートフォン: 100 } };
  assert.equal(
    productCategory({ name: "凪 LYNX 2", category: "スマートフォン" }),
    "スマートフォン",
  );
  assert.equal(specializedAbility(90, record, 1, "スマートフォン"), 90);
  assert.equal(specializedAbility(90, record, 1, undefined), 90);
  assert.equal(specializedAbility(90, record, 4, "スマートフォン"), 90);
  assert.ok(
    Math.abs(specializedAbility(90, record, 0, "スマートフォン") - 63) < 1e-9,
  );
  assert.equal(productAffinity(1, "未知の品目", "スマートフォン"), 0);
});

test("関連経験は最も近い一分野のみ、直接経験の残余に補助し、連鎖・上限超過なし", () => {
  const experience = {
    1: { スマートフォン: 100, ノートPC: 100, タブレット: 20 },
  };
  assert.equal(effectiveFamiliarity(experience, 1, "タブレット"), 84);
  assert.equal(
    effectiveFamiliarity({ 1: { スマートフォン: 100 } }, 1, "プリンター"),
    20,
  );
  const before = structuredClone(experience);
  effectiveFamiliarity(experience, 1, "タブレット");
  assert.deepEqual(experience, before);
  assert.equal(
    effectiveFamiliarity({ 1: { スマートフォン: 999 } }, 1, "スマートフォン"),
    100,
  );
  assert.equal(
    effectiveFamiliarity({ 1: { スマートフォン: NaN } }, 1, "スマートフォン"),
    0,
  );
});

test("標準週2%の経験、分数稼働、休止、職種独立、直接経験のみ永続化", () => {
  let f;
  for (let week = 1; week <= 156; week++) {
    f = learnFamiliarity(f, 1, "スマートフォン", 1);
    if (week === 13) assert.equal(Math.round(f[1].スマートフォン), 23);
    if (week === 52) assert.equal(Math.round(f[1].スマートフォン), 65);
    if (week === 104) assert.equal(Math.round(f[1].スマートフォン), 88);
    if (week === 156) assert.equal(Math.round(f[1].スマートフォン), 96);
  }
  const before = structuredClone(f);
  const viaHalf = learnFamiliarity(
    learnFamiliarity(f, 1, "タブレット", 0.5),
    1,
    "タブレット",
    0.5,
  );
  const viaFull = learnFamiliarity(f, 1, "タブレット", 1);
  assert.ok(Math.abs(viaHalf[1].タブレット - viaFull[1].タブレット) < 1e-9);
  assert.deepEqual(f, before);
  assert.equal(f[1].タブレット, undefined);
  assert.equal(learnFamiliarity(f, 1, "洗濯洗剤", 0), f);
  assert.equal(learnFamiliarity(f, 4, "スマートフォン", 1), f);
  assert.equal(learnFamiliarity(f, 1, "洗濯洗剤", NaN), f);
  assert.ok(
    Math.abs(
      learnFamiliarity(f, 0, "スマートフォン", 1)[0].スマートフォン - 2,
    ) < 1e-9,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(f)), f);
});
