import test from "node:test";
import assert from "node:assert/strict";
import {
  recordSectorIndex,
  reweightSectorIndex,
} from "../src/engine/sectorIndex.ts";
import { indexPosition, recordStockIndex } from "../src/engine/stockIndex.ts";
const pub = (field, week = 13) => [
  {
    first: week - 12,
    last: week,
    published: week,
    sales: 100,
    lines: [{ category: field, field, wholesaleOwn: 100 }],
  },
];
const stock = (field, price = 100, qty = 1) => ({
  listed: true,
  price,
  issued: qty,
  treasury: 0,
  publicSegments: pub(field),
});
function game(fields) {
  const firms = fields.map(() => ({ book: {}, business: {} }));
  return {
    week: 13,
    companies: fields.map((name) => ({ name })),
    book: {},
    economy: {
      firms,
      exchange: [
        ...fields.map((x) => stock(x)),
        { listed: false, price: 100, issued: 1, treasury: 0 },
      ],
    },
  };
}
const points = (g, f = "家電") => g.economy.sectorIndex.sectors[f].points;
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
function change(g, id, update, split = false) {
  g.week = g.economy.sectorIndex.lastWeek + 1;
  const before = indexPosition(g, id);
  Object.assign(g.economy.exchange[id], update);
  reweightSectorIndex(g, id, before, split);
}

test("前週末構成の実価格変動、分割・増資/買戻の除数中立と翌週の分類変更/新規採用", () => {
  const g = game(["家電", "家電", "家電", "化学"]);
  recordStockIndex(g, 13);
  const broad = JSON.stringify(g.economy.stockIndex);
  recordSectorIndex(g, 13);
  assert.equal(points(g).at(-1).value, 100);
  assert.equal(g.economy.sectorIndex.sectors.化学, undefined);
  // Genuine price change precedes an issue; issue itself must not move index.
  g.economy.exchange[0].price = 120;
  change(g, 0, { issued: 2 });
  change(g, 2, { price: 50, issued: 2 }, true);
  g.economy.exchange[1].price = 110;
  // Published reclassification and new adoption only after this week's return.
  g.economy.exchange[2].publicSegments = pub("化学", 14);
  g.economy.exchange[3].publicSegments = pub("家電", 14);
  recordSectorIndex(g, 14);
  approx(points(g).at(-1).value, 450 / (3 * (440 / 320)));
  assert.deepEqual(Object.values(g.economy.sectorIndex.adopted).sort(), [
    "化学",
    "家電",
    "家電",
    "家電",
  ]);
  // Neutral new constituents: unchanged quotes in next observation means same level.
  const value = points(g).at(-1).value;
  recordSectorIndex(g, 15);
  approx(points(g).at(-1).value, value);
  change(g, 0, { treasury: 1 });
  recordSectorIndex(g, 16);
  approx(points(g).at(-1).value, value);
  assert.equal(JSON.stringify(g.economy.stockIndex), broad);
});

test("自然倒産はゼロを一度反映して停止、復帰別系列。自主廃業/吸収は中立", () => {
  const g = game(["家電", "家電", "家電", "化学"]);
  recordSectorIndex(g, 13);
  g.economy.firms[0].book.failed = 14;
  recordSectorIndex(g, 14);
  approx(points(g).at(-1).value, 200 / 3);
  assert.equal(points(g).at(-1).terminal, true);
  assert.equal(g.economy.sectorIndex.sectors.家電.divisor, undefined);
  recordSectorIndex(g, 15);
  assert.equal(points(g).length, 2);
  g.economy.exchange[3].publicSegments = pub("家電", 16);
  recordSectorIndex(g, 16);
  assert.equal(points(g).at(-1).series, 2);
  assert.equal(points(g).at(-1).value, 100);
  const h = game(["家電", "家電", "家電", "家電"]);
  recordSectorIndex(h, 13);
  h.week = 14;
  const before = indexPosition(h, 0);
  h.economy.firms[0].book = { failed: 14, closed: true };
  h.economy.exchange[0].listed = false;
  h.economy.exchange[0].treasury = 1;
  reweightSectorIndex(h, 0, before);
  recordSectorIndex(h, 14);
  approx(points(h).at(-1).value, 100);
  h.week = 15;
  const old = indexPosition(h, 1);
  h.economy.firms[1].business.absorbed = { by: 2, week: 15 };
  h.economy.firms[1].book.failed = 15;
  h.economy.exchange[1].listed = false;
  h.economy.exchange[1].treasury = 1;
  reweightSectorIndex(h, 1, old);
  recordSectorIndex(h, 15);
  assert.equal(points(h).length, 2);
  assert.equal(h.economy.sectorIndex.sectors.家電.divisor, undefined);
});

test("不明・複合・公表未来・旧セーブは採用せず、home表示ID変動も同一法人として扱う", () => {
  const g = game(["家電", "家電", "不明", "複合"]);
  g.economy.exchange[2].publicSegments = pub("家電", 54);
  g.economy.exchange[4] = stock("家電");
  recordSectorIndex(g, 53);
  assert.equal(points(g).length, 1);
  assert.equal(points(g)[0].week, 53);
  assert.equal(g.economy.sectorIndex.adopted.home, "家電");
  assert.equal(g.economy.sectorIndex.adopted["firm:2"], undefined);
  assert.equal(g.economy.sectorIndex.adopted["firm:3"], undefined);
  const home = g.economy.exchange.at(-1);
  g.companies.push({ name: "新設" });
  g.economy.firms.push({ book: {}, business: {} });
  g.economy.exchange[4] = stock("不明");
  g.economy.exchange.push(home);
  recordSectorIndex(g, 54);
  approx(points(g).at(-1).value, 100);
  assert.equal(g.economy.sectorIndex.adopted.home, "家電");
  assert.equal(g.economy.sectorIndex.adopted["firm:4"], undefined);
  assert.equal(g.economy.sectorIndex.adopted["firm:2"], "家電");
  const old = structuredClone(g);
  recordSectorIndex(g, 54);
  assert.deepEqual(g.economy.sectorIndex, old.economy.sectorIndex);
  const clone = {
    ...g,
    economy: { ...g.economy, exchange: g.economy.exchange.slice() },
  };
  clone.economy.exchange[0] = { ...clone.economy.exchange[0] };
  change(clone, 0, { issued: 2 });
  assert.deepEqual(g.economy.sectorIndex, old.economy.sectorIndex);
  assert.notDeepEqual(clone.economy.sectorIndex, g.economy.sectorIndex);
  recordSectorIndex(g, 56);
  assert.equal(points(g).at(-1).series, 2);
  assert.equal(points(g).at(-1).value, 100);
  assert.ok(!points(g).some((p) => p.week === 55));
});

// Exercise the actual public command path; the pure arithmetic test above
// covers the same event at multiple quote/capital compositions.
test("実IPO・増資・買戻・消却・分割・併合で旧構成の除数のみを変更し、復元可能", async () => {
  const { world, apply, advance, restore } =
    await import("../src/engine/index.ts");
  const { A, post, openBook } = await import("../src/engine/accounting.ts");
  const { recordSegmentSale } =
    await import("../src/engine/companySegments.ts");
  const { field } = await import("../src/engine/catalog.ts");
  const { ipoReference } = await import("../src/engine/stocks.ts");
  let g = world("業界指数IPO", 7, "sector-ipo", { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  post(g.book, A.Cash, A.Sales, 500);
  recordSegmentSale(g, 5, 10, 50, "wholesale", "home", [
    { qty: 10, quality: 80, kind: "batch", manufacturer: "home" },
  ]);
  for (let i = 0; i < 13; i++) advance(g);
  const home = g.companies.length,
    industry = field(g.items[5]);
  const companies = g.economy.exchange
    .map((x, i) => ({ x, i }))
    .filter(
      ({ x, i }) =>
        i !== home && x.listed && g.economy.firms[i].book.failed == null,
    )
    .slice(0, 3);
  assert.equal(companies.length, 3);
  for (const { x } of companies) x.publicSegments = pub(industry, 13);
  delete g.economy.sectorIndex;
  recordSectorIndex(g, 13);
  const before = structuredClone(g.economy.sectorIndex);
  const ipoPrice = Math.max(1, Math.round(ipoReference(g) * 0.95));
  g = apply(g, { type: "ipo", price: ipoPrice, qty: 6 });
  assert.deepEqual(g.economy.sectorIndex, before);
  assert.equal(g.economy.sectorIndex.adopted.home, undefined);
  recordSectorIndex(g, 14);
  assert.equal(g.economy.sectorIndex.adopted.home, industry);
  g.week = 15;
  const cap = (g) =>
    Object.entries(g.economy.sectorIndex.adopted)
      .filter(([, s]) => s === industry)
      .reduce((v, [k]) => {
        const p = indexPosition(
          g,
          k === "home" ? g.companies.length : Number(k.slice(5)),
        );
        return v + (p.listed ? p.qty * p.price : 0);
      }, 0);
  const level = (g) => cap(g) / g.economy.sectorIndex.sectors[industry].divisor;
  for (const command of [
    { type: "issue", price: Math.max(1, Math.round(ipoPrice * 0.95)), qty: 4 },
    { type: "buyback", qty: 2 },
    { type: "cancel", qty: 2 },
  ]) {
    const d = g.economy.sectorIndex.sectors[industry].divisor,
      base = cap(g),
      old = indexPosition(g, home),
      state = structuredClone(g.economy.sectorIndex),
      next = apply(g, command);
    const quote = indexPosition(next, home).price;
    approx(level(next), (base + old.qty * (quote - old.price)) / d);
    assert.deepEqual(g.economy.sectorIndex, state);
    g = next;
  }
  for (const type of ["split", "merge"]) {
    const prior = level(g);
    g = apply(g, { type, qty: 2 });
    approx(level(g), prior);
  }
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(loaded);
  advance(g);
  assert.deepEqual(loaded.economy.sectorIndex, g.economy.sectorIndex);
});
