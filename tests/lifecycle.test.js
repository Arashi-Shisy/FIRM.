import { install, facility, retail } from "../src/engine/facilities.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  apply,
  advance,
  restore,
  execute,
  assign,
} from "../src/engine/index.ts";
import { A, playerPost, carrying } from "../src/engine/accounting.ts";
import { receive, clearMarkets } from "../src/engine/exchange.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { recordWeek } from "../src/engine/lifecycle.ts";
function setup() {
  let g = world("製品", 42, undefined, { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  const task = { role: 0, item: 5, name: "初代", focus: -1 };
  execute(g, task, 80, [0]);
  g.week++;
  while (!task.done) execute(g, task, 80, [1]);
  const sku = g.items.length - 1;
  return { g, sku, p: g.items[sku] };
}
function add(g, id, n, cost) {
  playerPost(g, A.Inventory, A.Cash, n * cost);
  receive(g.items[id], n, cost, 80);
}
test("実働した開発者、改良、後継機と旧セーブを復元", () => {
  const { g, sku, p } = setup();
  assert.equal(p.life.events[0].week, 1);
  assert.deepEqual(p.life.events[1].people, [0, 1]);
  const update = { role: 0, item: sku };
  while (!update.done) execute(g, update, 84, [2]);
  assert.equal(p.version, 2);
  assert.deepEqual(p.life.events.at(-1).people, [2]);
  const team = { role: 0, ids: [0] };
  const next = { role: 0, item: 5, name: "二代目", predecessor: sku };
  assert.throws(() => assign(g, team, { ...next, item: 6 }));
  assign(g, team, next);
  while (!team.task.done) execute(g, team.task, 85, [3]);
  const restored = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(restored.items.at(-1).life.predecessor, sku);
  assert.ok(restored.items[sku].life.events.at(-1).text.includes("二代目"));
  delete p.life;
  const old = restore(g).items[sku];
  assert.deepEqual(old.life.events, [{ week: p.launched, text: "発売" }]);
  assert.equal(old.life.rows.length, 0);
});
test("売上・生産・在庫・粗利を仕訳と照合。生産終了から在庫販売・終売まで", () => {
  const { g, sku, p } = setup();
  install(g, facility(p));
  install(g, retail, true);
  add(g, 0, 40, 2);
  add(g, 4, 40, 3);
  g.units = [
    { role: 1, ids: [0], task: { role: 1, item: sku } },
    {
      role: 3,
      ids: [1],
      task: { role: 3, rate: 100, list: [sku, 6], name: "東" },
    },
    {
      role: 3,
      ids: [2],
      task: { role: 3, rate: 100, list: [sku], name: "西" },
    },
  ];
  let a = apply(g, { type: "product", action: "price", item: sku, price: 7 });
  assert.equal(p.life.price, undefined);
  advance(a);
  const product = a.items[sku],
    r = product.life.rows.at(-1);
  assert.ok(r[2] > 0);
  assert.equal(r[1], r[2] + r[5]);
  assert.equal(r[3], r[2] * 7);
  assert.equal(r[4], r[3] - a.book.weeks.at(-1)[A.Cost]);
  assert.equal(r[3], a.history.at(-1).sales);
  assert.equal(product.life.best[2], r[2]);
  const listings = a.economy.markets[5].products;
  assert.ok(
    Math.abs(r[6] - (100 * r[2]) / listings.reduce((n, v) => n + v.sold, 0)) <
      1e-8,
  );
  a = apply(a, { type: "product", action: "stop", item: sku });
  assert.equal(a.units[0].task, null);
  assert.ok(g.units[0].task);
  add(a, sku, 20, 5);
  advance(a);
  assert.equal(a.items[sku].life.rows.at(-1)[1], 0);
  assert.ok(a.items[sku].life.total[2] >= 10);
  assert.ok(a.items[sku].life.events.some((e) => e.text.includes("10 個突破")));
  const old = carrying(a.items[sku]);
  a = apply(a, { type: "product", action: "end", item: sku });
  assert.deepEqual(a.units[1].task.list, [6]);
  assert.equal(a.units[2].task, null);
  assert.throws(() => assign(a, a.units[0], { role: 1, item: sku }));
  assert.equal(carrying(a.items[sku]), old);
  advance(a);
  assert.equal(a.items[sku].weekly.sold, 0);
  assert.equal(restore(a).items[sku].life.events.at(-1).text, "販売終了");
});
test("卸売と小売を重複計上せず、他社の店舗で販売された製品もメーカー別シェアに反映", () => {
  const { g, sku, p } = setup();
  add(g, sku, 10, 5);
  const companies = companiesForWeek(g, g.week);
  for (const c of companies) c.state.units = [];
  const shop = companies[0],
    seller = companies.at(-1);
  assert.ok(transfer(seller, shop, sku, 10, 8, false));
  install(shop.state, retail);
  shop.state.units = [
    {
      role: 3,
      ids: [48],
      task: { role: 3, list: [5], name: "販売店", rate: 100 },
    },
  ];
  clearMarkets(g, g.week, companies);
  recordWeek(g, companies, g.week);
  assert.equal(p.life.total[2], 10);
  assert.equal(p.life.total[3], 80);
  assert.equal(p.life.total[4], 30);
  assert.equal(p.life.best[6], 100);
  assert.equal(p.life.best[7], 1);
  assert.ok(p.life.events.some((e) => e.text.includes("1位")));
  assert.deepEqual(g.economy.markets[5].products[0].ref, {
    company: seller.id,
    sku,
  });
});
