import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  execute,
  apply,
  advance,
  restore,
  assign,
} from "../src/engine/index.ts";
import { A, playerPost, carrying } from "../src/engine/accounting.ts";
import { receive, clearMarkets } from "../src/engine/exchange.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { install, facility, retail } from "../src/engine/facilities.ts";
import {
  preparing,
  saleable,
  visibleCatalogue,
  productState,
  recordWeek,
} from "../src/engine/lifecycle.ts";
import { publicize } from "../src/engine/publicity.ts";
import { propose } from "../src/engine/contracts.ts";
import { materials } from "../src/engine/catalog.ts";
function setup() {
  let g = world("発表テスト", 42, undefined, { companies: 20 });
  for (let i = 0; i < 3; i++) g = apply(g, { type: "hire", id: i });
  return g;
}
function make(g, name, prepareLaunch, predecessor) {
  const t = { role: 0, item: 5, name, prepareLaunch, predecessor };
  for (let i = 0; i < 20 && !t.done; i++) {
    execute(g, t, 90, [0]);
    if (!t.done) g.week++;
  }
  assert.equal(t.done, true);
  return g.items.length - 1;
}
function stock(g, id, n, cost) {
  playerPost(g, A.Inventory, A.Cash, n * cost);
  receive(g.items[id], n, cost, 80);
}
test("発売準備は在庫保有・割当のみ。発表、広告、発売と公開ニュースの順序を保つ", () => {
  let g = setup(),
    sku = make(g, "凪テスト", true),
    p = g.items[sku];
  assert.equal(productState(p), "発売準備中");
  assert.equal(p.launched, undefined);
  assert.equal(preparing(p), true);
  assert.equal(p.life.launch.completed, g.week);
  assert.equal(
    g.economy.profiles[0].career.some((s) => s.includes("凪テスト")),
    false,
  );
  assert.ok(visibleCatalogue(g, g.companies.length).some((r) => r.sku === sku));
  assert.ok(
    !visibleCatalogue({ ...g, controlledId: 0 }, g.companies.length).some(
      (r) => r.sku === sku,
    ),
  );
  const ad = {
    role: 5,
    mode: 0,
    item: sku,
    budget: 5,
    duration: 2,
    elapsed: 0,
  };
  const cash = g.cash;
  assert.equal(publicize(g, ad, 90), "発表前・広告不可");
  assert.equal(g.cash, cash);
  install(g, facility(p), true);
  install(g, retail, true);
  stock(g, sku, 12, 5);
  const book = carrying(p);
  const all = companiesForWeek(g, g.week);
  const seller = all.at(-1),
    buyer = all[0];
  assert.equal(transfer(seller, buyer, sku, 3, 10, false), false);
  assert.equal(p.qty, 12);
  assert.equal(carrying(p), book);
  assert.throws(
    () =>
      propose(
        g,
        {
          role: 2,
          ids: [1],
          task: { role: 2, buy: false, item: sku, company: 0, count: 2 },
        },
        { price: 10, term: 13 },
      ),
    /発売前/,
  );
  g.units = [
    {
      role: 3,
      ids: [1],
      task: { role: 3, rate: 100, list: [sku], name: "店舗" },
    },
  ];
  clearMarkets(g, g.week, companiesForWeek(g, g.week));
  assert.equal(p.qty, 12);
  recordWeek(g, companiesForWeek(g, g.week), g.week);
  assert.equal(p.life.rows.at(-1)[6], null);
  assert.equal(p.life.total[2], 0);
  const before = g;
  g = apply(g, { type: "product", action: "announce", item: sku });
  p = g.items[sku];
  assert.equal(productState(p), "発表済み");
  assert.equal(p.launched, undefined);
  assert.equal(before.items[sku].life.launch.announced, undefined);
  assert.equal(
    before.economy.profiles[0].career.some((s) => s.includes("凪テスト")),
    false,
  );
  assert.equal(
    g.economy.profiles[0].career.filter((s) => s.includes("凪テスト")).length,
    1,
  );
  assert.ok(
    visibleCatalogue({ ...g, controlledId: 0 }, g.companies.length).some(
      (r) => r.sku === sku,
    ),
  );
  assert.ok(
    g.news.some(
      (n) => n.title.includes("凪テストを発表") && n.internal == null,
    ),
  );
  assert.throws(() =>
    apply(g, { type: "product", action: "announce", item: sku }),
  );
  assert.notEqual(publicize(g, ad, 90), "終了済み");
  g = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(productState(g.items[sku]), "発表済み");
  assert.equal(saleable(g.items[sku]), false);
  const v = carrying(g.items[sku]);
  g = apply(g, { type: "product", action: "launch", item: sku });
  p = g.items[sku];
  assert.equal(p.launched, g.week);
  assert.equal(saleable(p), true);
  assert.equal(carrying(p), v);
  assert.equal(
    g.economy.profiles[0].career.filter((s) => s.includes("凪テスト")).length,
    1,
  );
  assert.ok(g.news.some((n) => n.title.includes("凪テストを発売")));
  assert.throws(() =>
    apply(g, { type: "product", action: "launch", item: sku }),
  );
  const live = companiesForWeek(g, g.week);
  assert.equal(transfer(live.at(-1), live[0], sku, 1, 10, false), true);
});
test("任意発表なしの発売と後継製品。既存即発売と不明発売週を保持", () => {
  let g = setup();
  const parent = make(g, "先代", false);
  assert.equal(saleable(g.items[parent]), true);
  const next = make(g, "後継", true, parent);
  assert.equal(
    g.items[parent].life.events.some((e) => e.text.includes("後継製品")),
    false,
  );
  assert.equal(g.items[next].life.predecessor, parent);
  const snapshot = g;
  g = apply(g, { type: "product", action: "launch", item: next });
  assert.equal(g.items[next].life.launch.announced, undefined);
  assert.equal(g.items[next].launched, g.week);
  assert.ok(
    g.items[parent].life.events.some((e) =>
      e.text.includes("後継製品「後継」発売"),
    ),
  );
  assert.equal(
    snapshot.items[parent].life.events.some((e) => e.text.includes("後継製品")),
    false,
  );
  assert.equal(
    g.news.some((n) => n.title.includes("後継を発表")),
    false,
  );
  delete g.items[parent].launched;
  assert.equal(saleable(restore(g).items[parent]), true);
});

test("発売前の週送りで実生産・在庫計上、発売後に店舗販売開始（保存復元）", () => {
  let g = setup(),
    sku = make(g, "準備ライン", true);
  const p = g.items[sku];
  install(g, facility(p), true);
  install(g, retail, true);
  for (const m of materials(p)) stock(g, m.id, 80, 2);
  g.units = [
    {
      role: 1,
      ids: [0],
      task: { role: 1, item: sku, target: 6, stock: 20, label: "生産" },
    },
    {
      role: 3,
      ids: [1],
      task: { role: 3, rate: 100, list: [sku], name: "店舗", label: "店舗" },
    },
  ];
  advance(g);
  const qty = g.items[sku].qty;
  assert.ok(qty > 0);
  assert.equal(g.items[sku].weekly.sold, 0);
  assert.equal(g.items[sku].life.rows.at(-1)[5], qty);
  assert.equal(g.items[sku].life.rows.at(-1)[6], null);
  assert.ok(g.items[sku].life.events.some((e) => e.text === "初生産"));
  g = restore(JSON.parse(JSON.stringify(g)));
  g = apply(g, { type: "product", action: "launch", item: sku });
  advance(g);
  assert.ok(g.items[sku].weekly.sold > 0);
  assert.ok(g.items[sku].life.events.some((e) => e.text === "初販売"));
});

test("非公開予約、発表後の予定更新・延期・取消、週送りによる販売解禁と保存復元", () => {
  let g = setup(),
    sku = make(g, "予約製品", true);
  const schedule = (week) => ({
    type: "product",
    action: "schedule",
    item: sku,
    week,
  });
  const first = g.week;
  for (const week of [first, first + 53, first + 1.5])
    assert.throws(() => apply(g, schedule(week)), /52週/);
  const before = g;
  g = apply(g, schedule(first + 2));
  assert.equal(before.items[sku].life.launch.scheduled, undefined);
  assert.ok(!g.news.some((n) => n.title.includes("予約製品")));
  assert.equal(g.items[sku].life.events.at(-1).private, true);
  assert.equal(g.items[sku].life.launch.scheduled, first + 2);
  g = apply(g, { type: "product", action: "announce", item: sku });
  assert.ok(
    g.news.some(
      (n) =>
        n.title.includes("予約製品を発表") &&
        n.body.includes("第" + (first + 2) + "週"),
    ),
  );
  const attention = g.items[sku].life.launch.attention;
  g = apply(g, schedule(first + 3));
  assert.equal(g.items[sku].life.launch.delays, 1);
  assert.equal(g.items[sku].life.launch.attention, attention);
  assert.ok(g.news.some((n) => n.title.includes("発売予定を公表・更新")));
  g = apply(g, schedule());
  assert.equal(g.items[sku].life.launch.scheduled, undefined);
  assert.equal(g.items[sku].life.launch.delays, 2);
  g = apply(g, schedule(first + 1));
  assert.equal(g.items[sku].life.launch.delays, 2);
  install(g, facility(g.items[sku]), true);
  install(g, retail, true);
  stock(g, sku, 12, 5);
  g.units = [
    {
      role: 3,
      ids: [1],
      task: {
        role: 3,
        rate: 100,
        list: [sku],
        name: "予約店舗",
        label: "店舗",
      },
    },
  ];
  const opening = g.items[sku].qty;
  advance(g);
  assert.equal(g.items[sku].qty, opening);
  assert.equal(g.items[sku].launched, undefined);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(loaded);
  assert.deepEqual(
    JSON.parse(JSON.stringify(g)),
    JSON.parse(JSON.stringify(loaded)),
  );
  assert.equal(g.items[sku].launched, first + 1);
  assert.ok(g.items[sku].weekly.sold > 0);
  assert.equal(g.items[sku].life.launch.scheduled, undefined);
  assert.equal(
    g.items[sku].life.events.filter((e) => e.text === "発売").length,
    1,
  );
  assert.ok(
    g.news.some(
      (n) => n.title.includes("予約製品を発売") && n.week === first + 1,
    ),
  );
  assert.equal(
    g.economy.profiles[0].career.filter((s) => s.includes("予約製品")).length,
    1,
  );
});

test("未発表の予約発売では発表効果なし・担当者の経歴は実発売の一度だけ", () => {
  let g = setup(),
    sku = make(g, "無発表予約", true);
  const week = g.week + 1;
  g = apply(g, { type: "product", action: "schedule", item: sku, week });
  advance(g);
  assert.ok(
    !g.economy.profiles[0].career.some((s) => s.includes("無発表予約")),
  );
  advance(g);
  assert.equal(g.items[sku].launched, week);
  assert.equal(g.items[sku].life.launch.announced, undefined);
  assert.equal(
    g.economy.profiles[0].career.filter((s) => s.includes("無発表予約")).length,
    1,
  );
  assert.ok(g.news.some((n) => n.title.includes("無発表予約を発売")));
});
