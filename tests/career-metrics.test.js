import test from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import {
  recordProductionMetric,
  recordRetailMetric,
} from "../src/engine/careerMetrics.ts";
import { isCareerAchievement } from "../src/engine/careerMilestones.ts";
const initial = world("功績計測", 42, "metrics", { companies: 20 });
const rows = (g, id = 0) =>
  g.economy.profiles[id].career.filter(isCareerAchievement);
test("実際の製造ロット品質は同じ製品・版・担当者の隣接13週で数量加重比較", () => {
  const g = restore(initial),
    u = {
      name: "第1ライン",
      role: 1,
      ids: [0],
      task: { role: 1, item: 0, label: "素材" },
    };
  for (let w = 1; w <= 26; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, w <= 13 ? 50 : 56);
  }
  assert.match(rows(g).at(-1), /50.0→56.0/);
  assert.equal(rows(g, 1).length, 0);
  for (let w = 27; w <= 39; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, 57);
  }
  assert.equal(rows(g).length, 1);
});
test("品質の比較期間は担当変更・版変更・操業空白をまたがない", () => {
  const g = restore(initial),
    u = {
      name: "生産",
      role: 1,
      ids: [0],
      task: { role: 1, item: 0, label: "素材" },
    };
  for (let w = 1; w <= 13; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, 50);
  }
  u.ids = [1];
  for (let w = 14; w <= 26; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, 70);
  }
  assert.equal(rows(g, 1).length, 0);
  g.items[0].version = 2;
  for (let w = 27; w <= 39; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, 80);
  }
  assert.equal(rows(g, 1).length, 0);
  for (let w = 41; w <= 53; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, 90);
  }
  assert.equal(rows(g, 1).length, 0);
});
test("店舗の実売数量と売上金額が共に成長した時だけ、現在の担当者へ記録", () => {
  const g = restore(initial),
    u = {
      name: "小売",
      role: 3,
      ids: [0],
      task: { role: 3, name: "店舗A", list: [1], rate: 100, label: "店舗" },
    };
  for (let w = 1; w <= 26; w++) {
    g.week = w;
    u.retailSales = {
      week: w,
      store: "店舗A",
      items: { 1: { qty: w <= 13 ? 10 : 12, amount: w <= 13 ? 100 : 130 } },
    };
    recordRetailMetric(g, u, w);
    recordRetailMetric(g, u, w);
  }
  assert.match(rows(g).at(-1), /1300→1690万円、実売130→156個/);
  assert.equal(rows(g).length, 1);
});
test("旧セーブに比較基準を作らず、未発表製品の品質功績を漏らさない", () => {
  const g = restore(initial),
    u = {
      name: "生産",
      role: 1,
      ids: [0],
      task: { role: 1, item: 0, label: "製品" },
    };
  g.items[0].own = true;
  g.items[0].life = { launch: { completed: 1 } };
  for (let w = 1; w <= 26; w++) {
    g.week = w;
    recordProductionMetric(g, u, 10, w <= 13 ? 40 : 60);
  }
  assert.equal(rows(g).length, 0);
  assert.equal(u.milestoneMetric, undefined);
});
