import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, execute } from "../src/engine/index.ts";
import {
  announcementSnapshot,
  launchInterest,
  launchChoiceBonus,
  launchCategory,
  issuerLaunchSignal,
} from "../src/engine/launchPlanning.ts";
import { publicize } from "../src/engine/publicity.ts";
import { allocate } from "../src/engine/exchange.ts";
import { matchStocks, bookOf } from "../src/engine/stocks.ts";
import { publicStockSignal } from "../src/engine/investors.ts";
import {
  emptyOutlook,
  recordPublicQuarter,
} from "../src/engine/stockOutlook.ts";

test("発表の強弱は製品カテゴリ、企業知名度、性能、価格で変化し、非公開財務と在庫に依存しない", () => {
  const g = world("期待度", 42, undefined, { companies: 20 });
  const p = {
    name: "スマホ",
    category: "スマートフォン",
    own: true,
    q: 90,
    price: 20,
  };
  const high = { ...g, brand: 95, publicity: { fame: 95 } };
  const low = { ...g, brand: 5, publicity: { fame: 5 } };
  assert.ok(
    announcementSnapshot(high, p).attention >
      announcementSnapshot(low, p).attention,
  );
  assert.ok(
    announcementSnapshot(high, p).attention >
      announcementSnapshot(high, { ...p, q: 20, price: 100 }).attention,
  );
  assert.ok(
    launchCategory(p).sensitivity >
      launchCategory({ ...p, mat: true }).sensitivity,
  );
  assert.ok(
    launchCategory(p).sensitivity >
      launchCategory({ ...p, category: "コスメ" }).sensitivity,
  );
  assert.deepEqual(
    announcementSnapshot(high, p),
    announcementSnapshot(
      { ...high, cash: 1 },
      { ...p, qty: 90000, cost: 99999 },
    ),
  );
});

test("期待度は公表後のみ、費用を払った広告で増え、延期・経過で減衰し、需要や在庫を追加しない", () => {
  let g = world("広告", 42, undefined, { companies: 20 });
  const p = {
    ...g.items[5],
    name: "広告製品",
    category: g.items[5].name,
    own: true,
    ad: 0,
    qty: 0,
    life: { launch: { completed: g.week } },
  };
  const sku = g.items.push(p) - 1;
  const campaign = { role: 5, mode: 0, item: sku, budget: 10, duration: 2 };
  assert.equal(launchInterest(p, g.week), 0);
  assert.equal(publicize(g, campaign, 90), "発表前・広告不可");
  Object.assign(p.life.launch, {
    announced: g.week,
    ...announcementSnapshot(g, p),
  });
  const base = launchInterest(p, g.week);
  const cash = g.cash;
  publicize(g, campaign, 90);
  assert.ok(launchInterest(p, g.week) > base);
  assert.equal(g.cash, cash - 10);
  assert.equal(launchChoiceBonus(p, g.week), 0);
  p.launched = g.week + 1;
  const initial = launchChoiceBonus(p, g.week + 1);
  assert.ok(initial > 0 && initial <= 0.08);
  assert.ok(launchChoiceBonus(p, g.week + 2) < initial);
  p.life.launch.delays = 1;
  assert.ok(launchChoiceBonus(p, g.week + 1) < initial);
  assert.equal(launchChoiceBonus(p, g.week + 7), 0);
  const row = {
    name: "商品",
    maker: "店",
    price: 10,
    performance: 70,
    reliability: 80,
    brand: 50,
    awareness: 40,
    age: 1,
    supply: 5000,
    sold: 0,
    bySegment: [0, 0, 0, 0],
  };
  const market = {
    average: 10,
    tech: 70,
    preference: [0.25, 0.25, 0.25, 0.25],
    elasticity: 1,
  };
  const a = [structuredClone(row), structuredClone(row)];
  const b = structuredClone(a);
  b[0].launchBonus = 0.08;
  allocate(a, 1000, market, 10);
  allocate(b, 1000, market, 10);
  assert.ok(b[0].sold > a[0].sold);
  assert.equal(
    b.reduce((n, x) => n + x.sold, 0),
    1000,
  );
});

test("上場企業の公表された期待だけが翌週の投資家予想・注文シグナルを変える。延期で弱まり、決算は捏造しない", () => {
  const g = world("株式期待", 42, undefined, { companies: 20 });
  const id = g.companies.length,
    x = g.economy.exchange[id];
  g.week = 15;
  x.listed = true;
  x.report = { week: 13, sales: 1000, annual: 400, equity: 1000, growth: 0 };
  x.outlook = recordPublicQuarter(
    emptyOutlook(),
    {
      first: 1,
      last: 13,
      published: 13,
      result: { sales: 1000, operating: 150, net: 100 },
    },
    { seed: 42, issuer: -1, analysts: 3, founded: 1 },
  );
  const p = {
    ...g.items[5],
    name: "発表",
    category: g.items[5].name,
    own: true,
    qty: 0,
    life: {
      launch: {
        completed: 14,
        announced: 15,
        attention: 0.85,
        materiality: 1,
        scheduled: 17,
      },
    },
  };
  g.items.push(p);
  const quiet = structuredClone(g);
  delete quiet.items.at(-1).life.launch.announced;
  const prior = structuredClone(x.report);
  const privateState = structuredClone(g);
  privateState.items.at(-1).qty = 100000;
  privateState.cash = 1;
  matchStocks(quiet, 15);
  matchStocks(g, 15);
  matchStocks(privateState, 15);
  assert.equal(quiet.economy.exchange[id].releaseAttention, undefined);
  assert.ok(x.releaseAttention.value > 0);
  assert.deepEqual(
    x.releaseAttention,
    privateState.economy.exchange[id].releaseAttention,
  );
  assert.deepEqual(x.outlook, privateState.economy.exchange[id].outlook);
  assert.deepEqual(x.report, prior);
  const signal = publicStockSignal(x, 15);
  const neutral = publicStockSignal(quiet.economy.exchange[id], 15);
  assert.ok(signal.growth > neutral.growth || signal.news > neutral.news);
  const first = x.releaseAttention.value;
  p.life.launch.delays = 1;
  p.life.launch.delayedAt = 16;
  p.life.launch.scheduled = 22;
  matchStocks(g, 16);
  assert.ok(x.releaseAttention.value < first);
  assert.ok(x.releaseAttention.change < 0);
  assert.ok(issuerLaunchSignal([p], 30) === 0);
});
