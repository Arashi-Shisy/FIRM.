import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { offers } from "../src/engine/partners.ts";
import {
  supplierProducts,
  selectableProducts,
} from "../src/engine/productTrade.ts";
import { satisfiesSelection } from "../src/engine/productSelection.ts";
import { shiftHome } from "../src/engine/startups.ts";
import { encode, decode } from "../src/storage/cloud.ts";
import { receive } from "../src/engine/exchange.ts";
import { addLots } from "../src/engine/lifecycle.ts";
import { A, carrying, playerPost } from "../src/engine/accounting.ts";

const initial = world("指定取引", 42, "sku-trade", { companies: 20 });
const item = 5,
  seller = 11,
  other = 12;
const ref = supplierProducts(initial, seller, item)[0].ref;
const selection = { kind: "product", ref };
function desk() {
  let g = restore(initial);
  g = apply(g, { type: "hire", id: 0, job: 6, salary: 9 });
  g.people[0].skills[6] = 90;
  return apply(g, { type: "team", role: 6, name: "調達", ids: [0] });
}
function assign(g, company, backups = [], terms, select = selection) {
  return apply(g, {
    type: "assign",
    index: 0,
    task: {
      role: 6,
      label: "指定仕入",
      company,
      backups,
      item,
      buy: true,
      count: 3,
      selection: select,
    },
    ...(terms ? { terms } : {}),
  });
}
function assertStock(g, n) {
  assert.equal(g.items[item].qty, n);
  assert.ok(
    g.items[item].origins.every(
      (o) => o.company === ref.company && o.sku === ref.sku,
    ),
  );
  assert.equal(
    g.items[item].origins.reduce((n, o) => n + o.qty, 0),
    n,
  );
  assert.equal(
    g.book.balance.reduce((a, b) => a + b, 0),
    0,
  );
  assert.equal(
    g.book.balance[A.Inventory],
    g.items.reduce((n, p) => n + carrying(p), 0),
  );
}

test("同じローカルSKUの別メーカーを区別し、主力不足でも指定製品だけを補完先から仕入れる", async () => {
  const g0 = desk();
  const q = offers(g0, item, true, 90, 3, 20, selection);
  assert.ok(q.find((o) => o.company === seller).capacity > 0);
  assert.equal(q.find((o) => o.company === other).capacity, 0);
  assert.equal(q.find((o) => o.company === other).accepted, false);
  assert.ok(
    selectableProducts(g0, item, true).some(
      (o) => o.key === "p:" + ref.company + ":" + ref.sku,
    ),
  );
  assert.ok(
    supplierProducts(g0, other, item).some(
      (r) => r.ref.sku === ref.sku && r.ref.company !== ref.company,
    ),
  );
  let g = assign(g0, other, [seller]);
  const roundtrip = await decode({
    state: await encode(g),
    revision: g.rev ?? 0,
  });
  assert.deepEqual(roundtrip.units[0].task.selection, selection);
  advance(g);
  advance(roundtrip);
  assert.deepEqual(g.units[0].trades, roundtrip.units[0].trades);
  assert.deepEqual(g.items[item].origins, roundtrip.items[item].origins);
  assert.equal(g.units[0].trades[0].reason, "指定製品の供給なし");
  assertStock(g, 3);
  const trade = g.economy.trades.find(
    (t) => t.to === g.name && t.products?.length,
  );
  assert.deepEqual(trade.products, [{ ref, qty: 3 }]);
});

test("継続契約は指定製品・売り手在庫キーを保存し、約定とスポットを同じ商品で履行", () => {
  let g = desk();
  const q = offers(g, item, true, 90, 3, 20, selection).find(
    (o) => o.company === seller,
  );
  const terms = { price: q.price, term: 13, count: 2 };
  const before = structuredClone(g);
  assert.throws(() => assign(g, other, [], terms), /生産・卸売部門/);
  assert.deepEqual(g, before);
  g = assign(g, seller, [], terms);
  const d = g.economy.contracts.at(-1);
  assert.deepEqual(d.selection, selection);
  assert.equal(d.sku, ref.sku);
  assert.deepEqual(restore(g).economy.contracts.at(-1).selection, selection);
  d.status = "pending";
  advance(g);
  assertStock(g, 3);
  assert.equal(g.units[0].trades.find((t) => t.contract).count, 2);
  assert.equal(g.units[0].trades.find((t) => !t.contract).count, 1);
  assert.equal(d.last, 2);
  assert.ok(
    g.economy.trades
      .filter((t) => t.to === g.name && t.products)
      .every((t) =>
        t.products.every(
          (p) => p.ref.company === ref.company && p.ref.sku === ref.sku,
        ),
      ),
  );
});

test("品目と異なるSKUは割当拒否。指定製品を含まない相手の注文を受けない", () => {
  const g = desk();
  const another = offers(g, 6, true)[0].company;
  const foreign = supplierProducts(g, another, 6)[0].ref;
  assert.throws(
    () => assign(g, seller, [], undefined, { kind: "product", ref: foreign }),
    /品目に一致/,
  );
  assert.equal(
    satisfiesSelection(selection, { kind: "maker", company: seller }),
    false,
  );
  assert.equal(satisfiesSelection(selection, undefined), false);
  assert.equal(
    satisfiesSelection({ kind: "maker", company: seller }, selection),
    true,
  );
  assert.equal(
    satisfiesSelection(selection, {
      kind: "product",
      ref: { company: other, sku: ref.sku },
    }),
    false,
  );
  assert.equal(satisfiesSelection(selection, selection), true);
});

test("企業新設で本社IDが移動しても担当と契約の製品参照・取引実績が追従", () => {
  const g = desk(),
    home = g.companies.length;
  const selection = { kind: "product", ref: { company: home, sku: 100 } };
  g.units[0].task = {
    role: 6,
    item,
    buy: true,
    count: 3,
    company: seller,
    selection: structuredClone(selection),
  };
  const npc = g.economy.firms[0].business.units[0];
  npc.vacancy = {
    role: 2,
    item,
    buy: false,
    count: 3,
    company: seller,
    selection: { kind: "maker", company: home },
  };
  g.economy.contracts.push({
    id: 1000,
    owner: home,
    buyer: home,
    seller,
    selection: structuredClone(selection),
  });
  g.economy.trades.push({
    week: g.week,
    from: g.name,
    to: "先方",
    item,
    qty: 1,
    products: [{ ref: { company: home, sku: 100 }, qty: 1 }],
  });
  shiftHome(g, 2);
  assert.equal(g.units[0].task.selection.ref.company, home + 2);
  assert.equal(npc.vacancy.selection.company, home + 2);
  assert.equal(g.economy.contracts.at(-1).selection.ref.company, home + 2);
  assert.equal(g.economy.trades.at(-1).products[0].ref.company, home + 2);
});

test("卸売指定は別メーカーの在庫と簿価を残し、実際に売れた製品だけを記録する", () => {
  let g = restore(initial);
  const otherRef = supplierProducts(g, other, item)[0].ref;
  for (const r of [ref, otherRef]) {
    playerPost(g, A.Inventory, A.Cash, 30);
    receive(g.items[item], 3, 10, 80);
    addLots(g.items[item], [
      {
        ...r,
        qty: 3,
        revision: { quality: 80, version: 1, referencePrice: 18 },
      },
    ]);
  }
  const buyer = offers(g, item, false, 90, 2, 20, selection).find(
    (o) => o.accepted && o.capacity >= 2,
  ).company;
  g = apply(g, { type: "hire", id: 0, job: 2, salary: 9 });
  g.people[0].skills[2] = 90;
  g = apply(g, { type: "team", role: 2, name: "営業", ids: [0] });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: {
      role: 2,
      label: "指定卸売",
      company: buyer,
      item,
      buy: false,
      count: 2,
      selection,
    },
  });
  advance(g);
  assert.equal(g.units[0].trades[0].count, 2);
  assert.deepEqual(
    g.items[item].origins.map((o) => [o.company, o.qty]),
    [
      [ref.company, 1],
      [otherRef.company, 3],
    ],
  );
  assert.equal(g.items[item].weekly.cost, 20);
  // Normal weekly inventory valuation can reduce the remaining 40万円.
  assert.equal(
    carrying(g.items[item]),
    Math.round(g.items[item].qty * g.items[item].value),
  );
  assert.equal(
    g.book.balance[A.Inventory],
    g.items.reduce((n, p) => n + carrying(p), 0),
  );
  const sold = g.economy.trades.find(
    (t) => t.from === g.name && t.products?.length,
  );
  assert.deepEqual(sold.products, [{ ref, qty: 2 }]);
  assert.equal(
    g.book.balance.reduce((a, b) => a + b, 0),
    0,
  );
});
