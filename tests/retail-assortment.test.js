import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore } from "../src/engine/index.ts";
import { A, playerPost, carrying } from "../src/engine/accounting.ts";
import { install, retail } from "../src/engine/facilities.ts";
import { clearMarkets, receive } from "../src/engine/exchange.ts";
import { companiesForWeek } from "../src/engine/business.ts";
import { addLots } from "../src/engine/lifecycle.ts";
import { supplierProducts } from "../src/engine/productTrade.ts";
import { shiftHome } from "../src/engine/startups.ts";
import { encode, decode } from "../src/storage/cloud.ts";

const initial = world("品揃え", 42, "retail-assortment", { companies: 20 });
const item = 5;
const a = supplierProducts(initial, 11, item)[0].ref;
const b = supplierProducts(initial, 12, item)[0].ref;
const sku = (ref) => ({ kind: "product", ref });
const maker = (ref) => ({ kind: "maker", company: ref.company });
const task = (name, filters) => ({
  role: 3,
  name,
  label: name,
  list: [item],
  rate: 100,
  ...(filters ? { selections: { [item]: filters } } : {}),
});
function setup() {
  let g = restore(initial);
  for (let i = 0; i < 4; i++) {
    g = apply(g, { type: "hire", id: i });
    g.people[i].skills[3] = 100;
    install(g, retail, true);
  }
  return g;
}
function stock(g, ref, qty, version) {
  playerPost(g, A.Inventory, A.Cash, qty * 5);
  receive(g.items[item], qty, 5, 70);
  addLots(g.items[item], [
    {
      ...ref,
      qty,
      revision: { version, quality: 70, performance: 60, referencePrice: 10 },
    },
  ]);
}
test("選択店舗・品目全体店舗で実在庫を共有し、別メーカーを代替せず版別販売する", () => {
  const g = setup();
  // Put unrelated maker B first to catch category-offset mistakes.
  stock(g, b, 15, 1);
  stock(g, a, 2, 1);
  stock(g, a, 3, 2);
  g.units = [
    { role: 3, ids: [0], name: "A", task: task("A", [maker(a), sku(a)]) },
    { role: 3, ids: [1], name: "A2", task: task("A2", [sku(a)]) },
    { role: 3, ids: [2], name: "B", task: task("B", [sku(b)]) },
    { role: 3, ids: [3], name: "全体", task: task("全体") },
  ];
  const all = companiesForWeek(g, g.week);
  for (const c of all) if (c.state !== g) c.state.units = [];
  clearMarkets(g, g.week, all);
  const rows = g.economy.markets[item].products.filter((r) =>
    r.maker.startsWith(g.name + " / "),
  );
  const offered = (name) =>
    rows.filter((r) => r.maker === g.name + " / " + name);
  assert.deepEqual(
    offered("A").map((r) => [r.ref.company, r.version, r.supply]),
    [
      [a.company, 1, 2],
      [a.company, 2, 3],
    ],
  );
  assert.equal(offered("A2").length, 0);
  assert.ok(offered("B").every((r) => r.ref.company === b.company));
  assert.ok(offered("全体").every((r) => r.ref.company === b.company));
  assert.equal(
    rows.reduce((n, r) => n + r.supply, 0),
    20,
  );
  const total = rows.reduce((n, r) => n + r.sold, 0);
  assert.ok(total > 0);
  assert.equal(g.items[item].qty, 20 - total);
  assert.equal(
    g.items[item].qty,
    g.items[item].origins.reduce((n, r) => n + r.qty, 0),
  );
  assert.equal(
    g.book.balance[A.Inventory],
    g.items.reduce((n, i) => n + carrying(i), 0),
  );
  assert.equal(
    g.book.balance.reduce((n, i) => n + i, 0),
    0,
  );
  for (const u of g.units)
    assert.equal(
      u.retailSales.items[item].qty,
      offered(u.name).reduce((n, r) => n + r.sold, 0),
    );
});
test("複数の製品指定を保存・復元し、不正な品揃えを拒否する", async () => {
  let g = setup();
  g = apply(g, { type: "team", role: 3, name: "店舗", ids: [0] });
  const good = task("店", [sku(a), sku(b)]);
  for (const bad of [
    task("店", [sku(a), sku(a)]),
    task("店", [{ kind: "category" }]),
    { ...good, selections: { [item + 1]: [sku(a)] } },
    task("店", [{ kind: "product", ref: { company: a.company, sku: 0 } }]),
  ])
    assert.throws(() => apply(g, { type: "assign", index: 0, task: bad }));
  g = apply(g, { type: "assign", index: 0, task: good });
  good.selections[item].pop();
  assert.equal(g.units[0].task.selections[item].length, 2);
  const loaded = await decode({ state: await encode(g), revision: 0 });
  assert.deepEqual(loaded.units[0].task.selections, g.units[0].task.selections);
  const home = g.companies.length;
  g.units[0].task.selections[item].push({ kind: "maker", company: home });
  shiftHome(g, 1);
  assert.equal(g.units[0].task.selections[item].at(-1).company, home + 1);
});
