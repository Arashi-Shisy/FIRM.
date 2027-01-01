import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  execute,
  apply,
  restore,
  advance,
} from "../src/engine/index.ts";
import { A, playerPost, carrying, withdraw } from "../src/engine/accounting.ts";
import { receive, clearMarkets } from "../src/engine/exchange.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { install, retail, facility } from "../src/engine/facilities.ts";
import { addLots, byProduct, recordWeek } from "../src/engine/lifecycle.ts";
import {
  stockSlices,
  sliceRange,
  sliceQuality,
  inventoryVersions,
  shelfOffers,
} from "../src/engine/inventoryLots.ts";

function setup() {
  let g = world("版別在庫", 42, "version-test", { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  const dev = { role: 0, item: 5, name: "凪 LYNX", focus: -1 };
  for (let i = 0; i < 20 && !dev.done; i++) execute(g, dev, 80, [0]);
  assert.ok(dev.done);
  return { g, sku: g.items.length - 1, p: g.items.at(-1) };
}
function add(g, sku, n, cost, quality) {
  playerPost(g, A.Inventory, A.Cash, n * cost);
  receive(g.items[sku], n, cost, quality);
}
function improve(g, sku) {
  const t = { role: 0, item: sku };
  for (let i = 0; i < 20 && !t.done; i++) execute(g, t, 90, [1]);
  assert.ok(t.done);
}
function clearStock(c, id) {
  const p = c.state.items[id],
    n = p.qty ?? 0;
  if (n) playerPost(c.state, A.Disposal, A.Inventory, withdraw(p, n));
}
function balanced(state) {
  assert.equal(
    state.book.balance.reduce((n, x) => n + x, 0),
    0,
  );
  assert.equal(
    state.book.balance[A.Inventory],
    state.items.reduce((n, p) => n + carrying(p), 0),
  );
}

test("実改良後もv1の設計・品質を保ち、実製造v2と別々に在庫し、移動平均簿価を維持", () => {
  const { g, sku, p } = setup();
  install(g, facility(p), true);
  // Actual production consumes known material lots.
  for (const { id, count } of p.inputs ?? [
    { id: 0, count: 1 },
    { id: 4, count: 1 },
  ])
    add(g, id, count * 40, 2, 70);
  const t = { role: 1, item: sku, target: 4, stock: 40 };
  const v1 = p.q;
  const first = execute(g, t, 80, [], 4);
  assert.match(first, /4 個 生産/);
  assert.equal(p.batches[0].revision.version, 1);
  const q1 = p.batches[0].revision.quality,
    oldValue = carrying(p);
  improve(g, sku);
  assert.equal(p.version, 2);
  assert.equal(p.batches[0].revision.performance, v1);
  assert.equal(p.batches[0].revision.quality, q1);
  assert.equal(carrying(p), oldValue);
  // Simulate independent next production week for the facility.
  for (const e of g.book.equipment) if (e[2]) e[2].used = 0;
  const second = execute(g, t, 90, [], 4);
  assert.match(second, /4 個 生産/);
  assert.deepEqual(
    inventoryVersions(p).map((r) => [r.version, r.qty]),
    [
      [1, 4],
      [2, 4],
    ],
  );
  assert.equal(p.batches[1].revision.performance, p.q);
  const saved = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(saved.items[sku].batches, p.batches);
  const cost = carrying(p);
  const taken = sliceRange(stockSlices(p), 5);
  assert.deepEqual(
    taken.map((s) => [s.revision.version, s.qty]),
    [
      [1, 4],
      [2, 1],
    ],
  );
  const expense = withdraw(p, 5);
  playerPost(g, A.Disposal, A.Inventory, expense);
  assert.equal(expense, Math.round((cost * 5) / 8));
  assert.equal(p.qty, 3);
  assert.equal(p.batches.length, 1);
  assert.equal(p.batches[0].revision.version, 2);
  assert.equal(p.quality, p.batches[0].revision.quality);
  balanced(g);
});

test("メーカー→卸売→小売へ版、設計性能、実品質、原産参照を保存し、メーカー終売後も販売できる", () => {
  let { g, sku, p } = setup();
  add(g, sku, 4, 5, 65);
  const first = { ...p.batches[0].revision };
  improve(g, sku);
  add(g, sku, 6, 10, 92);
  const second = { ...p.batches[1].revision };
  const all = companiesForWeek(g, g.week);
  for (const c of all) c.state.units = [];
  const maker = all.at(-1),
    trader = all[0],
    shop = all[1];
  clearStock(trader, 5);
  clearStock(shop, 5);
  const before = carrying(p);
  assert.ok(transfer(maker, trader, sku, 5, 15, false));
  const inventory = trader.state.items[5];
  assert.deepEqual(
    inventory.origins.map((l) => [l.qty, l.revision]),
    [
      [4, first],
      [1, second],
    ],
  );
  assert.equal(carrying(p), before - Math.round((before * 5) / 10));
  assert.equal(p.quality, 92);
  assert.ok(transfer(trader, shop, 5, 5, 16, false));
  const shelf = shop.state.items[5];
  assert.deepEqual(
    shelf.origins.map((l) => [l.qty, l.revision, l.company, l.sku]),
    [
      [4, first, maker.id, sku],
      [1, second, maker.id, sku],
    ],
  );
  assert.equal(inventory.qty, 0);
  assert.equal(inventory.origins.length, 0);
  // Real sales of withdrawn goods remain the retailer's property.
  p.life.salesEnd = g.week;
  install(shop.state, retail, true);
  shop.state.units = [
    {
      role: 3,
      ids: [48],
      task: { role: 3, list: [5], name: "店舗", rate: 100 },
    },
  ];
  const shelfCost = carrying(shelf),
    qty = shelf.qty;
  clearMarkets(g, g.week, all);
  const rows = g.economy.markets[5].products.filter(
    (x) => x.ref?.company === maker.id && x.ref.sku === sku,
  );
  assert.deepEqual(
    rows.map((x) => [x.version, x.performance, x.reliability, x.supply]),
    [
      [1, first.performance, 65, 4],
      [2, second.performance, 92, 1],
    ],
  );
  const sold = rows.reduce((n, r) => n + r.sold, 0);
  assert.ok(sold > 0);
  assert.equal(shelf.qty, qty - sold);
  assert.equal(carrying(shelf), shelfCost - shelf.weekly.cost);
  assert.equal(byProduct(rows).length, 1);
  assert.ok(byProduct(rows)[0].versionMixed);
  assert.equal(byProduct(rows)[0].sold, sold);
  balanced(maker.state);
  balanced(trader.state);
  balanced(shop.state);
});

test("旧セーブには版を捏造しない。旧ロット、既知版、同版の複数製造ロットを区別しつつ店舗の重みは増やさない", () => {
  const { g, sku, p } = setup();
  add(g, sku, 6, 5, 61);
  delete p.batches; // legacy file
  const old = restore(JSON.parse(JSON.stringify(g)));
  improve(old, sku);
  const x = old.items[sku];
  assert.equal(x.batches[0].revision.version, undefined);
  assert.equal(x.batches[0].revision.performance, undefined);
  assert.equal(x.batches[0].revision.quality, 61);
  add(old, sku, 1, 9, 80);
  add(old, sku, 2, 9, 90);
  assert.deepEqual(
    inventoryVersions(x).map((r) => [r.version, r.qty]),
    [
      [undefined, 6],
      [2, 3],
    ],
  );
  const offers = shelfOffers(
    stockSlices(x, { company: old.companies.length, sku }),
  );
  assert.equal(offers.length, 2);
  assert.equal(offers[0].revision.version, undefined);
  assert.equal(offers[1].qty, 3);
  assert.ok(Math.abs(offers[1].quality - (80 + 2 * 90) / 3) < 1e-9);
});

test("複数店舗へ同一ロットを分配しても版別の数量を二重消化せず原価を保持", () => {
  const { g, sku, p } = setup();
  add(g, sku, 8, 5, 70);
  improve(g, sku);
  add(g, sku, 8, 10, 90);
  install(g, retail, true);
  install(g, retail, true);
  g.units = [1, 2].map((id) => ({
    role: 3,
    ids: [id],
    task: { role: 3, list: [sku], rate: 100, name: "店舗" + id },
  }));
  const all = companiesForWeek(g, g.week);
  for (const c of all.slice(0, -1)) c.state.units = [];
  const original = inventoryVersions(p);
  const before = carrying(p);
  clearMarkets(g, g.week, all);
  const offered = g.economy.markets[5].products.filter(
    (r) => r.ref?.sku === sku && r.ref.company === g.companies.length,
  );
  for (const row of original) {
    const sales = offered
      .filter((r) => r.version === row.version)
      .reduce((n, r) => n + r.sold, 0);
    assert.equal(
      inventoryVersions(p).find((r) => r.version === row.version)?.qty ?? 0,
      row.qty - sales,
    );
  }
  assert.equal(
    p.qty,
    p.batches.reduce((n, r) => n + r.qty, 0),
  );
  assert.equal(carrying(p), before - (p.weekly?.cost ?? 0));
  balanced(g);
});

test("旧原産ロットと新規の既知版を混ぜても旧品質の推計値は更新されず、不足時は帳簿を変更しない", () => {
  const g = world("旧原産", 42, "legacy-origin", { companies: 20 });
  const sku = 5,
    p = g.items[sku];
  add(g, sku, 3, 10, 70);
  p.origins = [{ company: 0, sku: 100, qty: 3 }];
  add(g, sku, 2, 20, 95);
  addLots(p, [
    {
      company: 0,
      sku: 100,
      qty: 2,
      revision: {
        version: 2,
        performance: 92,
        quality: 95,
        referencePrice: 20,
      },
    },
  ]);
  assert.equal(p.origins[0].revision.version, undefined);
  assert.equal(p.origins[0].revision.quality, 70);
  const expected = p.origins[0];
  const cost = withdraw(p, 3);
  playerPost(g, A.Disposal, A.Inventory, cost);
  assert.equal(cost, 42);
  assert.equal(p.qty, 2);
  assert.equal(p.quality, 95);
  assert.equal(p.origins[0].revision.version, 2);
  const before = structuredClone(p);
  assert.throws(
    () =>
      withdraw(p, 1, undefined, undefined, {
        qty: 1,
        quality: 70,
        kind: "origin",
        original: expected,
      }),
    /不足/,
  );
  assert.deepEqual(p, before);
  balanced(g);
});
