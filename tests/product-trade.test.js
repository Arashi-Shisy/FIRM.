import test from "node:test";
import assert from "node:assert/strict";
import { seedWorld, world } from "../src/engine/catalog.ts";
import {
  supplierProducts,
  selectedStock,
  selectedQuantity,
} from "../src/engine/productTrade.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { A, carrying, playerPost, withdraw } from "../src/engine/accounting.ts";
import { receive } from "../src/engine/exchange.ts";
import { addLots } from "../src/engine/lifecycle.ts";
import {
  retailCoefficients,
  retailCoefficient,
  retailCapacity,
  allocateRetail,
} from "../src/engine/retailCoefficients.ts";

const base = { name: "スマートフォン", q: 60, price: 20 };
const revision = (version, quality, referencePrice) => ({
  version,
  quality,
  performance: quality,
  referencePrice,
});
const lot = (company, sku, qty, ver, q) => ({
  company,
  sku,
  qty,
  revision: revision(ver, q, 20),
});
const mixed = () => ({
  ...base,
  qty: 10,
  book: 100,
  quality: 70,
  origins: [
    lot(0, 100, 2, 1, 60),
    lot(1, 100, 3, 1, 80),
    lot(0, 100, 2, 2, 90),
    lot(0, 101, 1, 1, 70),
  ],
});
const target = { kind: "product", ref: { company: 0, sku: 100 } };

test("品目・製造元・製品指定は原産SKUを区別し、旧版FIFOと不明在庫を保持", () => {
  const x = mixed(),
    before = structuredClone(x);
  assert.equal(selectedQuantity(x), 10);
  assert.equal(selectedQuantity(x, { kind: "maker", company: 0 }), 5);
  assert.equal(selectedQuantity(x, target), 4);
  assert.equal(selectedQuantity(x, { kind: "maker", company: 2 }), 0);
  assert.deepEqual(
    selectedStock(x, target).map((s) => [s.qty, s.revision.version]),
    [
      [2, 1],
      [2, 2],
    ],
  );
  assert.deepEqual(x, before);
  const own = { ...base, own: true, category: base.name, qty: 3 };
  assert.equal(selectedQuantity(own, target, { company: 0, sku: 100 }), 3);
  assert.equal(selectedQuantity(own, target, { company: 1, sku: 100 }), 0);
});

test("製品別の供給元表示は商社と製造元を区別、重複ユニット・未発表・他品目を除外", () => {
  const g = world("製品比較", 42, "supplier-products", { companies: 20 });
  const id = g.items.findIndex((x) => x.name === base.name);
  const maker = g.economy.firms[0].business,
    other = g.economy.firms[1].business;
  maker.inventory[100] = {
    ...base,
    name: "LYNX",
    own: true,
    category: base.name,
    life: { salesEnd: 1 },
  };
  maker.inventory[101] = {
    ...base,
    name: "LYNX 2",
    own: true,
    category: base.name,
    launched: 1,
  };
  other.inventory[100] = {
    ...base,
    name: "別メーカー100",
    own: true,
    category: base.name,
    launched: 1,
  };
  const trader = g.economy.firms[2].business;
  trader.inventory[id] = mixed();
  trader.inventory[200] = {
    ...base,
    name: "秘密製品",
    own: true,
    category: base.name,
    qty: 7,
    life: { launch: {} },
  };
  trader.inventory[201] = {
    ...base,
    name: "新商品",
    own: true,
    category: base.name,
    qty: 0,
    launched: 1,
  };
  const route = (item) => ({
    role: 2,
    name: "営業",
    ids: [0],
    task: { role: 2, item, buy: false, count: 10, company: 1 },
  });
  trader.units = [route(id), route(id), route(200), route(201)];
  const before = structuredClone(g);
  const rows = supplierProducts(g, 2, id);
  assert.equal(
    rows.reduce((n, r) => n + r.qty, 0),
    10,
  );
  assert.equal(rows.find((r) => r.name === "LYNX").qty, 4);
  assert.equal(rows.find((r) => r.name === "LYNX").maker, g.companies[0].name);
  assert.equal(rows.find((r) => r.name === "別メーカー100").qty, 3);
  assert.equal(rows.find((r) => r.name === "新商品").qty, 0);
  assert.equal(rows.find((r) => !r.ref).qty, 2);
  assert.ok(!rows.some((r) => r.name === "秘密製品"));
  assert.deepEqual(g, before);
  // Even a malformed source reference to an unpublished model is not exposed.
  maker.inventory[101].life = { launch: {} };
  delete maker.inventory[101].launched;
  const hidden = supplierProducts(g, 2, id);
  assert.ok(!hidden.some((r) => r.name === "LYNX 2"));
  assert.equal(
    hidden.filter((r) => !r.ref).reduce((n, r) => n + r.qty, 0),
    3,
  );
});

test("指定製品の在庫不足は決済前に拒否し、商社から指定した原産ロットだけをFIFOで移す", () => {
  const g = world("製品指定", 42, "selected-transfer", { companies: 20 });
  const id = g.items.findIndex((x) => x.name === base.name);
  const all = companiesForWeek(g, g.week),
    seller = all[0],
    buyer = all[1];
  for (const c of [seller, buyer]) {
    const p = (c.state.items[id] = structuredClone(c.state.items[id])),
      n = p.qty ?? 0;
    if (n) playerPost(c.state, A.Disposal, A.Inventory, withdraw(p, n));
  }
  const x = seller.state.items[id];
  playerPost(seller.state, A.Inventory, A.Cash, 100);
  receive(x, 10, 10, 70);
  addLots(x, mixed().origins);
  const before = structuredClone([
    seller.state.items[id],
    seller.state.book,
    buyer.state.items[id],
    buyer.state.book,
  ]);
  assert.equal(
    transfer(seller, buyer, id, 5, 15, false, undefined, undefined, target),
    false,
  );
  assert.deepEqual(
    [
      seller.state.items[id],
      seller.state.book,
      buyer.state.items[id],
      buyer.state.book,
    ],
    before,
  );
  assert.ok(
    transfer(seller, buyer, id, 3, 15, false, undefined, undefined, target),
  );
  assert.equal(x.qty, 7);
  assert.equal(carrying(x), 70);
  assert.equal(selectedQuantity(x, target), 1);
  const y = buyer.state.items[id];
  assert.equal(y.qty, 3);
  assert.deepEqual(
    y.origins.map((s) => [s.company, s.sku, s.qty, s.revision.version]),
    [
      [0, 100, 2, 1],
      [0, 100, 1, 2],
    ],
  );
  assert.equal(carrying(y), 45);
  for (const c of [seller, buyer]) {
    assert.equal(
      c.state.book.balance.reduce((a, b) => a + b, 0),
      0,
    );
    assert.equal(
      c.state.book.balance[A.Inventory],
      c.state.items.reduce((n, p) => n + carrying(p), 0),
    );
  }
});

test("小売専用係数は全標準消費財を網羅し、生産と独立した共通販売枠を守る", () => {
  const g = seedWorld("係数", 42, "retail-coeff", {
    companies: 300,
    categories: 100,
  });
  const finished = g.items.filter((p) => !p.mat && !p.own);
  assert.equal(finished.length, 100);
  assert.ok(finished.every((p) => Object.hasOwn(retailCoefficients, p.name)));
  const soap = { name: "洗濯洗剤" },
    car = { name: "セダン" },
    phone = { name: "LYNX", category: "スマートフォン" };
  assert.equal(retailCapacity(8, soap), 48);
  assert.equal(retailCapacity(8, car), 4);
  assert.equal(retailCapacity(8, phone), 8);
  assert.equal(retailCoefficient({ name: "未知" }), 1);
  const lines = [
    { key: "car", item: car },
    { key: "soap", item: soap },
  ];
  const mixed = allocateRetail(8, lines);
  assert.equal(mixed.units.get("car"), 2);
  assert.equal(mixed.units.get("soap"), 24);
  assert.equal(mixed.usedPoints, 8);
  const limited = allocateRetail(8, [
    { key: "car", item: car, available: 1 },
    { key: "soap", item: soap, available: 5 },
  ]);
  assert.equal(limited.units.get("car"), 1);
  assert.equal(limited.units.get("soap"), 5);
  assert.ok(limited.usedPoints <= 8);
  assert.deepEqual(allocateRetail(8, [lines[0], lines[0], lines[1]]), mixed);
  assert.equal(
    allocateRetail(1, [{ key: "car", item: car }]).units.get("car"),
    0,
  );
  const twoModels = allocateRetail(8, [
    { key: "lynx", item: phone },
    { key: "car", item: car },
    { key: "other-phone", item: { ...phone, name: "別機種" } },
  ]);
  assert.equal(
    twoModels.units.get("lynx") + twoModels.units.get("other-phone"),
    4,
  );
  assert.equal(twoModels.units.get("car"), 2);
});
