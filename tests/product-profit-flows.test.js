import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  apply,
  advance,
  execute,
  restore,
} from "../src/engine/index.ts";
import {
  A,
  playerPost,
  earnings,
  openBook,
  post,
} from "../src/engine/accounting.ts";
import { facility, install, retail } from "../src/engine/facilities.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { clearMarkets, receive } from "../src/engine/exchange.ts";
import {
  beginProductProfitWeek,
  finishProductProfitWeek,
} from "../src/engine/productProfitCapture.ts";
import {
  itemTarget,
  contributionProfit,
  appendProfitWeek,
  reconcileProfit,
  newProductProfitBook,
} from "../src/engine/productProfit.ts";
const world20 = () => world("採算フロー", 42, "profit-flow", { companies: 20 });
test("実原材料払出、完成数、卸・店頭の売上と売上原価を実イベントで計測", () => {
  let g = world20();
  for (let i = 0; i < 3; i++) g = apply(g, { type: "hire", id: i });
  const sku = g.items.length;
  g.items.push({
    ...g.items[5],
    name: "自社機",
    own: true,
    category: g.items[5].name,
    qty: 0,
  });
  for (const id of [0, 4]) {
    playerPost(g, A.Inventory, A.Cash, 50);
    receive(g.items[id], 5, 10, 80);
  }
  install(g, facility(g.items[sku]));
  install(g, retail, true);
  g.units = [
    {
      name: "工場",
      role: 1,
      ids: [0],
      task: { role: 1, item: sku, target: 2, label: "製造" },
    },
    {
      name: "店",
      role: 3,
      ids: [1],
      task: { role: 3, name: "店", list: [sku], rate: 100 },
    },
  ];
  // Simulate ledger already open after setup; only actual production and sales
  // are tested here, with zero wages to isolate accounting.
  beginProductProfitWeek(g, g.week, [], "home");
  assert.equal(execute(g, g.units[0].task, 80, [0], 2), "2 個 生産");
  assert.ok(
    transfer(
      companiesForWeek(g, g.week).at(-1),
      companiesForWeek(g, g.week)[0],
      sku,
      1,
      45,
      false,
    ),
  );
  assert.equal(
    transfer(
      companiesForWeek(g, g.week).at(-1),
      companiesForWeek(g, g.week)[0],
      sku,
      100,
      45,
      false,
    ),
    false,
  );
  const companies = companiesForWeek(g, g.week);
  for (const c of companies) if (c.state !== g) c.state.units = [];
  clearMarkets(g, g.week, companies);
  finishProductProfitWeek(g, g.book.delta, g.week);
  const w = g.productProfit.history.weeks.at(-1),
    p = w.flows[itemTarget(sku)];
  assert.equal(p.producedQty, 2);
  assert.equal(p.wholesaleQty, 1);
  assert.equal(p.wholesaleSales, 45);
  assert.equal(p.retailQty, 1);
  assert.ok(p.retailSales > 0);
  assert.equal(p.materialInputCost, 40);
  for (const id of [0, 4]) {
    const f = w.flows[itemTarget(id)];
    assert.equal(f.internalUsedQty, 2);
    assert.equal(f.internalUsedCost, 20);
    assert.equal(w.entries[itemTarget(id)]?.sales ?? 0, 0);
  }
  assert.equal(
    p.wholesaleSales + p.retailSales,
    w.entries[itemTarget(sku)].sales,
  );
  assert.equal(p.wholesaleCost + p.retailCost, w.entries[itemTarget(sku)].cost);
  assert.equal(p.otherSales, undefined);
  assert.equal(w.discrepancies, undefined);
  assert.equal(contributionProfit(w.company), earnings(g.book.delta).operating);
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(g))).productProfit,
    g.productProfit,
  );
});
test("観測外の実売上額は共通未配賦で残し、数量・取引経路を推測しない", () => {
  const g = world20();
  const row = Array(A.Count).fill(0);
  row[A.Sales] = -20;
  row[A.Cost] = 9;
  beginProductProfitWeek(g, g.week, [], "home");
  finishProductProfitWeek(g, row, g.week);
  const w = g.productProfit.history.weeks[0];
  assert.equal(w.common.sales, 20);
  assert.equal(w.common.cost, 9);
  assert.deepEqual(w.flows, {});
  assert.equal(w.discrepancies, undefined);
  const book = newProductProfitBook(53);
  appendProfitWeek(book, reconcileProfit(row, {}, 53));
  appendProfitWeek(book, { ...reconcileProfit(row, {}, 54), flows: {} });
  assert.equal(book.total.coveredWeeks, 2);
  assert.equal(book.total.flowWeeks, 1);
  assert.equal(book.weeks[0].flows, undefined);
});
test("新設の品目移管・SKUの詰め直し・吸収・会社ID増加しても履歴は旧会社に残る", () => {
  let g = world20();
  for (let i = 0; i < 4; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(2000, 0);
  const make = (name) => {
    const t = { role: 0, item: 5, name, focus: 0 };
    while (!t.done) execute(g, t, 80, []);
    return g.items.length - 1;
  };
  const a = make("移管品"),
    b = make("継続品"),
    week = g.week;
  beginProductProfitWeek(g, week, [], "home");
  g.items[a].weekly = { sold: 1, revenue: 15, cost: 5 };
  g.items[b].weekly = { sold: 2, revenue: 50, cost: 20 };
  const row = Array(A.Count).fill(0);
  row[A.Sales] = -65;
  row[A.Cost] = 25;
  finishProductProfitWeek(g, row, week);
  g.week++;
  g.units = [
    {
      name: "工場",
      ids: [1],
      role: 1,
      task: { role: 1, item: a, label: "製造" },
    },
  ];
  // Select the manufacturing unit and one CEO for the new direct subsidiary.
  g = apply(g, {
    type: "groupAction",
    action: "reorganize",
    id: 20,
    draft: {
      kind: "establish",
      source: 20,
      name: "子会社",
      capital: 100,
      mode: "direct",
      selected: ["20:unit:0", "20:person:1", "20:person:0"],
      ceo: 0,
      placement: {},
    },
    allocation: { products: [a] },
  });
  const state = g.productProfit,
    h = state.history.total;
  assert.equal(state.owner, "home");
  assert.equal(g.items[a].name, "継続品");
  assert.equal(h.entries[itemTarget(a)].sales, 50);
  assert.equal(h.entries[itemTarget(b)], undefined);
  assert.equal(h.entries["archived:1"].sales, 15);
  assert.equal(h.flows["archived:1"].otherSoldQty, 1);
  assert.equal(state.archived[1].label, "移管品");
  assert.equal(h.company.sales, 65);
  assert.equal(g.economy.firms[20].business.productProfit, undefined);
  advance(g);
  const sub = g.economy.firms[20].business.productProfit;
  assert.equal(sub.owner, "firm:20");
  assert.equal(sub.history.since, week + 1);
  assert.equal(g.productProfit.owner, "home");
  assert.equal(h.entries["archived:1"].sales, 15);
  const subCompany = structuredClone(sub.history.total.company);
  const subWages = Object.values(sub.history.total.entries).reduce(
    (sum, r) => sum + r.wages,
    0,
  );
  g = apply(g, {
    type: "groupAction",
    action: "reorganize",
    id: 20,
    draft: {
      kind: "absorb",
      source: 20,
      placement: { "20:unit:0": "dissolve" },
      selected: [],
      capital: 0,
      name: "",
      mode: "autonomous",
    },
  });
  const absorbed = g.economy.firms[20].business.productProfit;
  assert.deepEqual(absorbed.history.total.company, subCompany);
  assert.equal(
    Object.keys(absorbed.history.total.entries).some((k) =>
      k.startsWith("item:"),
    ),
    false,
  );
  assert.equal(
    Object.values(absorbed.history.total.entries).reduce(
      (sum, r) => sum + r.wages,
      0,
    ),
    subWages,
  );
  assert.equal(g.productProfit.history.total.entries["archived:1"].sales, 15);
  assert.equal(g.productProfit.history.total.entries[itemTarget(a)].sales, 50);
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(g))).productProfit,
    g.productProfit,
  );
});
