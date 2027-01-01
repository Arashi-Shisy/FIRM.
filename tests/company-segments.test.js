import { field } from "../src/engine/catalog.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  apply,
  advance,
  restore,
  execute,
} from "../src/engine/index.ts";
import {
  A,
  openBook,
  post,
  playerPost,
  closeBook,
  earnings,
} from "../src/engine/accounting.ts";
import {
  manufacturerOf,
  recordSegmentSale,
  recordSegmentActivity,
  publicSegmentQuarter,
  classifySegments,
  companySegmentLabel,
  segmentSales,
} from "../src/engine/companySegments.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { clearMarkets, receive } from "../src/engine/exchange.ts";
import { install, facility, retail } from "../src/engine/facilities.ts";
import {
  stockSlices,
  transferredOrigins,
} from "../src/engine/inventoryLots.ts";
import { addLots, start } from "../src/engine/lifecycle.ts";
import { publishQuarter } from "../src/engine/disclosure.ts";

const create = () => world("企業分析", 42, "segments", { companies: 20 });
function setup() {
  const g = create();
  g.book = openBook(1000, 0);
  g.week = 1;
  return g;
}
const part = (qty, manufacturer) => ({
  qty,
  manufacturer,
  quality: 80,
  kind: "batch",
});
const sale = (g, id, qty, price, channel, maker = "home") => {
  recordSegmentSale(g, id, qty, price, channel, "home", [part(qty, maker)]);
  post(g.book, A.Cash, A.Sales, qty * price);
};
function seal(g) {
  while (g.week <= 13) {
    closeBook(g.book, g.week);
    g.week++;
  }
  return g.book.quarters.at(-1);
}

test("13実測週・0売上週も観測、元帳一致のみ正式公表、旧saveと欠測は不明", () => {
  const g = setup();
  sale(g, 5, 6, 10, "wholesale");
  sale(g, 6, 4, 10, "retail", "firm:0");
  recordSegmentActivity(g, 5, "produced", 1);
  recordSegmentActivity(g, 5, "consumed", 1);
  recordSegmentActivity(g, 10, "produced", 1);
  // No actual sale in this consumer category: it is not published.
  const row = seal(g);
  const p = publicSegmentQuarter(g.book, 1, 13, 100, 14);
  assert.ok(p);
  assert.equal(
    p.lines.reduce((s, x) => s + segmentSales(x), 0),
    100,
  );
  assert.equal(classifySegments(p).business, "メーカー");
  assert.deepEqual(classifySegments(p).upstream, [g.items[5].name]);
  assert.equal(g.book.segments.sealed.weeks, 13);
  assert.equal(g.book.segments.current, undefined);
  const home = g.companies.length;
  g.economy.exchange[home].listed = false;
  publishQuarter(g, home, row, 14, true);
  assert.equal(g.economy.exchange[home].publicSegments, undefined);
  g.economy.exchange[home].listed = true;
  publishQuarter(g, home, row, 14, true);
  assert.equal(g.economy.exchange[home].publicSegments.length, 1);
  publishQuarter(g, home, row, 14, true);
  assert.equal(g.economy.exchange[home].publicSegments.length, 1);
  assert.equal(companySegmentLabel(g, home).business, "メーカー");
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(g))).book.segments,
    g.book.segments,
  );
  for (const mode of ["missing", "unmatched", "zero", "legacy"]) {
    const h = setup();
    if (mode === "missing") h.week = 2;
    if (mode === "unmatched") post(h.book, A.Cash, A.Sales, 10);
    if (mode === "missing") sale(h, 5, 1, 10, "retail");
    seal(h);
    if (mode === "legacy") delete h.book.segments;
    assert.equal(
      publicSegmentQuarter(
        h.book,
        1,
        13,
        earnings(h.book.quarters.at(-1)).sales,
        14,
      ),
      undefined,
      mode,
    );
  }
});
test("公表実売上の60%境界、匿名・混合・垂直統合と業界の独立判定", () => {
  const p = (a, b, c = 0) => ({
    first: 1,
    last: 13,
    published: 13,
    sales: a + b + c,
    lines: [
      { category: "A", field: "家電", retailOwn: a },
      { category: "B", field: "化学", wholesalePurchased: b },
      { category: "C", field: "不明", retailUnknown: c },
    ],
  });
  assert.deepEqual(classifySegments(p(60, 40)), {
    industry: "家電",
    business: "垂直統合",
    upstream: [],
  });
  assert.equal(classifySegments(p(59, 41)).business, "複合");
  assert.equal(classifySegments(p(50, 20, 30)).business, "不明");
  assert.equal(classifySegments(p(60, 0, 40)).business, "垂直統合");
  assert.equal(classifySegments(undefined).industry, "不明");
});
test("実製造ロットの法的由来はSKU再編・home ID変化で上書きされない、同一ロット混合は不明", () => {
  const g = setup(),
    p = {
      ...g.items[5],
      own: true,
      category: g.items[5].name,
      name: "製品",
      qty: 0,
    };
  receive(p, 2, 10, 80, "home");
  const slices = stockSlices(p, { company: 20, sku: 100 });
  assert.equal(slices[0].manufacturer, "home");
  const lots = transferredOrigins(slices);
  const purchased = { ...g.items[5], qty: 2 };
  addLots(purchased, lots);
  purchased.origins[0].company = 21;
  purchased.origins[0].sku = 101;
  assert.equal(stockSlices(purchased)[0].manufacturer, "home");
  assert.equal(manufacturerOf(21, 21), "home");
  assert.equal(manufacturerOf(20, 21), "firm:20");
  // Identical revision combines without changing FIFO; conflicting observed maker becomes unknown.
  receive(p, 2, 10, 80, "firm:1");
  assert.equal(p.batches.length, 1);
  assert.equal(stockSlices(p)[0].manufacturer, undefined);
  const anonymous = { ...g.items[0], qty: 2 };
  assert.equal(stockSlices(anonymous)[0].manufacturer, undefined);
});
test("実生産・卸取引・店頭売上を一度だけ、購買側は売上として記録しない", () => {
  let g = create();
  for (let i = 0; i < 3; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0);
  g.week = 1;
  const sku = g.items.length;
  g.items.push({
    ...g.items[5],
    name: "自社製品",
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
  assert.equal(
    execute(g, g.units[0].task, 80, [0], 2, undefined, undefined, "home"),
    "2 個 生産",
  );
  let all = companiesForWeek(g, g.week);
  const buyer = all[0],
    seller = all.at(-1),
    prior = buyer.state.book.segments?.current?.pending ?? 0;
  assert.ok(transfer(seller, buyer, sku, 1, 45, false));
  assert.equal(buyer.state.book.segments?.current?.pending ?? 0, prior);
  assert.equal(transfer(seller, buyer, sku, 100, 45, false), false);
  all = companiesForWeek(g, g.week);
  for (const c of all) if (c.state !== g) c.state.units = [];
  clearMarkets(g, g.week, all);
  const line = g.book.segments.current.lines["category:" + g.items[5].name];
  assert.equal(line.wholesaleOwn, 45);
  assert.ok(line.retailOwn > 0);
  assert.equal(line.produced, true);
  assert.equal(
    g.book.segments.current.lines["category:" + g.items[0].name].consumed,
    true,
  );
  assert.equal(g.book.segments.current.pending, earnings(g.book.delta).sales);
  seal(g);
  assert.ok(
    publicSegmentQuarter(g.book, 1, 13, g.book.segments.sealed.sales, 14),
  );
});
test("非上場は自社であっても発表前の製品を公開業界ラベルに使わない", () => {
  const g = setup(),
    home = g.companies.length;
  g.economy.exchange[home].listed = false;
  const old = companySegmentLabel(g, home);
  const p = {
    ...g.items[5],
    own: true,
    name: "未発表",
    category: g.items[5].name,
    life: { ...start(1), launch: { completed: 1, planned: 20 } },
  };
  g.items.push(p);
  assert.deepEqual(companySegmentLabel(g, home), old);
  p.life.launch.announced = 2;
  assert.equal(companySegmentLabel(g, home).industry, field(g.items[5]));
  assert.equal(companySegmentLabel(g, home).source, "暫定");
});

test("実際のIPO操作は完了・一致四半期のみ添付し、公開前へ遡らない", () => {
  let g = world("IPO採算", 7, "segment-ipo", { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  sale(g, 5, 10, 50, "wholesale");
  for (let i = 0; i < 13; i++) advance(g);
  const home = g.companies.length;
  assert.equal(g.economy.exchange[home].publicSegments, undefined);
  const listed = apply(g, { type: "ipo", qty: 6 });
  const r = listed.economy.exchange[home].publicSegments[0];
  assert.equal(r.sales, 500);
  assert.equal(r.last, 13);
  assert.equal(r.published, 14);
  const legacy = structuredClone(g);
  delete legacy.book.segments;
  assert.equal(
    apply(legacy, { type: "ipo", qty: 6 }).economy.exchange[home]
      .publicSegments,
    undefined,
  );
});
