import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  seedWorld,
  apply,
  advance,
  restore,
} from "../src/engine/index.ts";
import {
  seedPriorCareer,
  beginCareerWork,
  recordProductWork,
  finishCareerWork,
} from "../src/engine/careerExperience.ts";
import { productCategory } from "../src/engine/productAffinity.ts";
import { offers } from "../src/engine/partners.ts";
import { encode, decode } from "../src/storage/cloud.ts";

const initial = world("経験", 42, "career-b1", { companies: 20 });
const categories = new Set(initial.items.map(productCategory));
test("生成された求職者・社員は年齢と整合する職種・品目経験を持ち、乱数と過去功績を改変しない", () => {
  const g = restore(initial);
  let market = 0,
    employed = 0;
  for (const [id, p] of g.economy.profiles.entries()) {
    assert.ok(Array.isArray(p.priorCareer), id);
    assert.ok(p.familiarity && p.productExperience, id);
    assert.equal(p.legacyCareer, undefined);
    const history = p.priorCareer;
    for (const [i, row] of history.entries()) {
      assert.ok(row.from >= g.week - (p.age - 18) * 52);
      assert.ok(row.from <= row.to && row.to < g.week);
      assert.ok(
        row.effectiveWeeks > 0 && row.effectiveWeeks <= row.to - row.from + 1,
      );
      if (i) assert.ok(history[i - 1].to < row.from);
      if (row.category) {
        assert.ok(categories.has(row.category));
        assert.ok(p.familiarity[row.role][row.category] > 0);
      }
      assert.equal("company" in row, false);
    }
    if (p.age >= 30 && history.some((r) => r.category)) {
      if (p.employer == null) market++;
      else employed++;
    }
  }
  assert.ok(market > 0);
  assert.ok(employed > 0);
  const before = g.seed;
  const second = seedWorld("経験", 42, "career-b1", { companies: 20 });
  assert.equal(second.seed, before);
  assert.deepEqual(
    second.economy.profiles.map((p) => p.priorCareer),
    g.economy.profiles.map((p) => p.priorCareer),
  );
});

test("新卒は経験ゼロ。旧セーブは実際の担当記録だけ移行し、架空の職歴を作らない", () => {
  const g = restore(initial);
  const p = g.economy.profiles[0];
  delete p.familiarity;
  delete p.priorCareer;
  delete p.productExperience;
  p.assignments = [
    {
      from: 1,
      to: 13,
      company: 0,
      place: "生産",
      job: "生産 / 鋼材 生産",
      active: 10,
    },
    {
      from: 14,
      to: 26,
      company: 0,
      place: "開発",
      job: "開発 / 未発表製品",
      active: 9,
    },
  ];
  const old = restore(g);
  const migrated = old.economy.profiles[0];
  assert.equal(migrated.legacyCareer, true);
  assert.equal(migrated.priorCareer, undefined);
  assert.equal(migrated.productExperience[1].鋼材, 10);
  assert.ok(
    Math.abs(migrated.familiarity[1].鋼材 - 100 * (1 - 0.98 ** 10)) < 1e-9,
  );
  assert.equal(migrated.familiarity[0], undefined);
  assert.deepEqual(restore(old).economy.profiles[0], migrated);
  const grad = g.economy.profiles[1];
  delete grad.familiarity;
  delete grad.priorCareer;
  delete grad.productExperience;
  grad.graduation = 2026;
  grad.age = 22;
  seedPriorCareer(g, 1);
  assert.deepEqual(grad.priorCareer, []);
  assert.deepEqual(grad.familiarity, {});
});

test("複数品目・職種の実績を1人週に按分し、勤務外と関連経験を直接経験として追加しない", () => {
  const g = restore(initial);
  const p = g.economy.profiles[0];
  p.familiarity = {};
  p.productExperience = {};
  p.diligence = 60;
  p.growth = 60;
  beginCareerWork(g);
  recordProductWork(g, [0], 2, g.items[5], 2);
  recordProductWork(g, [0], 2, g.items[6], 1);
  recordProductWork(g, [0], 1, g.items[1], 1);
  recordProductWork(g, [0], 4, g.items[2], 100);
  finishCareerWork(g);
  assert.deepEqual(p.productExperience, {
    1: { 鋼材: 0.25 },
    2: { スマートフォン: 0.5, ノートPC: 0.25 },
  });
  assert.ok(p.familiarity[2].スマートフォン > p.familiarity[2].ノートPC);
  assert.equal(p.familiarity[2].タブレット, undefined);
  const snapshot = structuredClone(p);
  finishCareerWork(g);
  recordProductWork(g, [0], 1, g.items[1], 1);
  assert.deepEqual(p, snapshot);
});

function hire(g, role, id) {
  g = apply(g, { type: "hire", id, job: role, salary: 9 });
  g.economy.profiles[id].familiarity = {};
  g.economy.profiles[id].productExperience = {};
  g.economy.profiles[id].growth = 60;
  g.economy.profiles[id].diligence = 60;
  return apply(g, { type: "team", role, name: "班" + id, ids: [id] });
}
test("実生産で習熟し、在庫充足・休止は習熟しない。ロード後も同じ翌週結果", async () => {
  let g = hire(restore(initial), 1, 0);
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 1, item: 1, label: "鋼材", target: 1, stock: 1 },
    install: "small",
  });
  const before = g.seed;
  const loaded = await decode({ state: await encode(g), revision: 1 });
  assert.equal(loaded.seed, before);
  advance(g);
  advance(loaded);
  assert.deepEqual(
    loaded.economy.profiles[0].familiarity,
    g.economy.profiles[0].familiarity,
  );
  assert.equal(g.economy.profiles[0].productExperience[1].鋼材, 1);
  const known = g.economy.profiles[0].familiarity[1].鋼材;
  advance(g);
  assert.equal(g.economy.profiles[0].familiarity[1].鋼材, known);
  assert.equal(g.economy.profiles[0].productExperience[1].鋼材, 1);
});

test("実取引は双方の役割・品目の経験になり、不成立はならない", () => {
  let g = hire(restore(initial), 6, 0);
  const q = offers(g, 0, true, 90, 2).find(
    (o) => o.accepted && o.capacity >= 2,
  );
  assert.ok(q);
  g = apply(g, {
    type: "assign",
    index: 0,
    task: {
      role: 6,
      item: 0,
      label: "仕入",
      company: q.company,
      count: 2,
      buy: true,
      credit: true,
    },
  });
  advance(g);
  assert.ok(g.units[0].trades.some((t) => t.count > 0));
  assert.equal(g.economy.profiles[0].productExperience[6].電子部品, 1);
  const peer = g.economy.firms[q.company].business;
  assert.ok(
    peer.units
      .filter((u) => u.role === 2)
      .flatMap((u) => u.ids)
      .some((id) => g.economy.profiles[id].productExperience[2]?.電子部品 > 0),
  );
  let h = hire(restore(initial), 6, 0);
  h = apply(h, {
    type: "assign",
    index: 0,
    task: {
      role: 6,
      item: 0,
      label: "仕入",
      company: q.company,
      count: 2,
      buy: true,
      priceLimit: 1,
    },
  });
  advance(h);
  assert.deepEqual(h.economy.profiles[0].productExperience, {});
});

test("実開発と実広告・店舗販売のカテゴリー経験を保存する", () => {
  let g = hire(restore(initial), 0, 0);
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 0, item: 5, label: "研究", name: "事例" },
  });
  advance(g);
  assert.ok(g.units[0].task.progress > 0);
  assert.equal(g.economy.profiles[0].productExperience[0].スマートフォン, 1);
  let h = hire(restore(initial), 5, 0);
  h = apply(h, {
    type: "assign",
    index: 0,
    task: { role: 5, mode: 0, item: 5, label: "広告", budget: 5, duration: 1 },
  });
  advance(h);
  assert.equal(h.economy.profiles[0].productExperience[5].スマートフォン, 1);
  advance(h);
  assert.equal(h.economy.profiles[0].productExperience[5].スマートフォン, 1);
  // Every staffed NPC store with actual sales has the category experience.
  const actualStores = g.economy.firms
    .flatMap((f) => f.business.units)
    .filter(
      (u) =>
        u.role === 3 &&
        u.ids.length &&
        Object.values(u.retailSales?.items ?? {}).some((r) => r.qty > 0),
    );
  assert.ok(actualStores.length);
  for (const u of actualStores)
    for (const id of u.ids) {
      const record = g.economy.profiles[id].productExperience[3];
      assert.ok(record);
      assert.ok(
        Math.abs(Object.values(record).reduce((n, x) => n + x, 0) - 1) < 1e-9,
      );
    }
});
