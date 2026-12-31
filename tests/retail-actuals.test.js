import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, execute, restore } from "../src/engine/index.ts";
import { A, playerPost } from "../src/engine/accounting.ts";
import { install, retail } from "../src/engine/facilities.ts";
import { clearMarkets, receive } from "../src/engine/exchange.ts";
import { companiesForWeek } from "../src/engine/business.ts";
import { retailReport } from "../src/features/retailReport.ts";

test("同名店舗・複数商品を実際の店舗ユニットと品目別に計上し、週更新・復元で維持する", () => {
  let g = world("実績", 42, "test", { companies: 20 });
  for (let i = 0; i < 4; i++) g = apply(g, { type: "hire", id: i });
  const dev = { role: 0, item: 5, name: "自社機", focus: 0 };
  while (!dev.done) execute(g, dev, 80, [0]);
  const sku = g.items.length - 1;
  g.items[sku].life.price = 13;
  install(g, retail, true);
  for (const id of [sku, 6]) {
    playerPost(g, A.Inventory, A.Cash, 200);
    receive(g.items[id], 40, 5, 80);
  }
  g.units = [
    {
      role: 3,
      name: "東店",
      ids: [0],
      task: { role: 3, name: "同名", list: [sku, 6], rate: 100 },
    },
    {
      role: 3,
      name: "西店",
      ids: [1],
      task: { role: 3, name: "同名", list: [sku], rate: 100 },
    },
    {
      role: 3,
      name: "ゼロ店",
      ids: [2],
      task: { role: 3, name: "在庫なし", list: [7], rate: 100 },
    },
  ];
  const companies = companiesForWeek(g, g.week);
  for (const c of companies) if (c.state !== g) c.state.units = [];
  clearMarkets(g, g.week, companies);
  g.week++;
  const left = retailReport(g, g.units[0], 5, sku, true);
  const right = retailReport(g, g.units[1], 5, sku, true);
  assert.ok(left.selected.qty > 0 && right.selected.qty > 0);
  assert.equal(left.selected.amount, left.selected.qty * 13);
  assert.equal(right.selected.amount, right.selected.qty * 13);
  assert.equal(
    left.selected.qty + right.selected.qty,
    g.items[sku].weekly.sold,
  );
  assert.equal(
    left.selected.amount + right.selected.amount,
    g.items[sku].weekly.revenue,
  );
  assert.ok(left.total.amount > left.selected.amount);
  assert.deepEqual(
    retailReport(g, g.units[0], 5, 5, false).selected,
    left.selected,
  );
  assert.deepEqual(retailReport(g, g.units[2], 7, 7, false).selected, {
    qty: 0,
    amount: 0,
  });
  const restored = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(
    retailReport(restored, restored.units[0], 5, sku, true),
    left,
  );
  const legacy = structuredClone(g);
  delete legacy.units[0].retailSales;
  assert.deepEqual(retailReport(legacy, legacy.units[0], 5, sku, true), {});
  legacy.units[1].task.name = "別店舗";
  // Historical listings named 同名 still cover both stores: the status total
  // guards against attributing the combined amount to a renamed store.
  assert.deepEqual(retailReport(legacy, legacy.units[0], 5, sku, true), {});
  const changed = structuredClone(g.units[0]);
  changed.task.name = "新店舗";
  assert.deepEqual(retailReport(g, changed, 5, sku, true), {});
  clearMarkets(g, g.week, companies);
  assert.deepEqual(retailReport(g, g.units[0], 5, sku, true), {});
});

test("旧セーブは一意の店舗・製品refと全店売上が一致する時だけ復元する", () => {
  const u = {
    role: 3,
    task: { role: 3, name: "店", list: [3, 2] },
    status: "店頭売上 36万円",
  };
  const g = {
    name: "自社",
    week: 5,
    controlledId: 10,
    companies: [],
    items: [
      { name: "素材", mat: true },
      { name: "スマホ" },
      { name: "PC" },
      { name: "自社スマホ", own: true, category: "スマホ" },
    ],
    units: [u],
    economy: {
      markets: [
        {},
        {
          products: [
            {
              maker: "自社 / 店",
              sold: 2,
              price: 13,
              ref: { company: 10, sku: 3 },
            },
          ],
        },
        { products: [{ maker: "自社 / 店", sold: 1, price: 10 }] },
      ],
    },
  };
  assert.deepEqual(retailReport(g, u, 1, 3, true), {
    selected: { qty: 2, amount: 26 },
    total: { qty: 3, amount: 36 },
  });
  assert.deepEqual(retailReport(g, u, 1, 1, false).selected, {
    qty: 2,
    amount: 26,
  });
  u.task.list.push(1);
  assert.equal(retailReport(g, u, 1, 3, true).selected, undefined);
  u.status = "店頭売上 100万円";
  assert.deepEqual(retailReport(g, u, 1, 1, false), {});
});
