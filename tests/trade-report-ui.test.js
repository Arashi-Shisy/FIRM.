import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { weeklyNews, staffSnapshot } from "../src/engine/news.ts";
import { world, advance } from "../src/engine/index.ts";
import {
  tradeLineReport,
  tradeCounterparties,
} from "../src/features/tradeReport.ts";
import { briefing } from "../src/features/briefing.ts";
import { state } from "../src/features/Overview.tsx";
import {
  ProductDetails,
  InventoryDetails,
} from "../src/features/ProductDetails.tsx";
import { Supply } from "../src/features/Supply.tsx";
import {
  inventoryMetrics,
  SupplyInventoryMetrics,
} from "../src/features/SupplyInventoryMetrics.tsx";
import { productionPlan } from "../src/engine/planning.ts";
import { Page } from "../src/components/navigation.tsx";
import { SessionContext } from "../src/components/ui.tsx";

const task = (item, buy = true) => ({
  role: buy ? 6 : 2,
  item,
  buy,
  company: 0,
  count: 10,
  label: "品目" + item,
});
test("複数品目の管理pt・実績・不足理由は共有枠から分離し、未使用品目は0pt", () => {
  const u = {
    role: 6,
    name: "調達",
    ids: [0],
    managed: 4,
    usage: { 0: 4 },
    task: { ...task(0), more: [task(1)] },
    status: "仕入 10個",
    trades: [
      { item: 0, company: 0, count: 10, amount: 40 },
      {
        item: 1,
        company: 0,
        count: 0,
        amount: 0,
        reason: "先方の取引管理能力不足",
      },
    ],
  };
  const a = tradeLineReport(u, u.task),
    b = tradeLineReport(u, u.task.more[0]);
  assert.equal(a.qty, 10);
  assert.equal(a.points, 4);
  assert.equal(a.issue, false);
  assert.equal(b.qty, 0);
  assert.equal(b.points, 0);
  assert.equal(b.issue, true);
  assert.match(b.status, /仕入 0個/);
  assert.equal(state(u), 2);
  u.trades.pop();
  assert.equal(tradeLineReport(u, u.task.more[0]).status, "前週取引記録なし");
  u.trades.push(
    { item: 1, company: 0, count: 4, amount: 12, reason: "供給不足" },
    { item: 1, company: 1, count: 3, amount: 9 },
  );
  assert.equal(
    tradeLineReport(u, u.task.more[0]).issue,
    false,
    "補完で成立した注文を不足と断定しない",
  );
  u.trades.push({
    item: 1,
    company: 0,
    count: 3,
    amount: 9,
    contract: true,
    reason: "未履行",
  });
  assert.equal(
    tradeLineReport(u, u.task.more[0]).issue,
    true,
    "補完しても契約未履行は残す",
  );
});
test("取引先は一社一行、契約・スポットを合算し、実績なしと0件を区別", () => {
  const t = { ...task(0), backups: [1, 2] };
  const u = {
    task: { ...t, more: [task(1)] },
    trades: [
      { item: 0, company: 0, count: 4, amount: 20, contract: true },
      { item: 0, company: 0, count: 3, amount: 18 },
      { item: 0, company: 1, count: 0, amount: 0, reason: "供給不足" },
      { item: 0, company: 1, count: 0, amount: 0, reason: "供給不足" },
      { item: 0, company: 3, count: 2, amount: 12 },
      { item: 1, company: 0, count: 99, amount: 99 },
    ],
  };
  const rows = tradeCounterparties(u, t);
  assert.deepEqual(
    rows.map((r) => [r.company, r.label, r.recorded, r.qty, r.amount]),
    [
      [0, "主力", true, 7, 38],
      [1, "補完1", true, 0, 0],
      [2, "補完2", false, 0, 0],
      [3, "前週のみ", true, 2, 12],
    ],
  );
  assert.deepEqual([rows[0].contractQty, rows[0].spotQty], [4, 3]);
  assert.deepEqual(rows[1].reasons, ["供給不足"]);
  assert.equal(
    rows.reduce((n, r) => n + r.qty, 0),
    tradeLineReport(u, t).qty,
  );
});
test("凪は複数品目のうち2品目目の取引問題を知らせる", () => {
  const g = world("報告", 42, "test", { companies: 20 });
  g.units = [
    {
      role: 6,
      name: "調達",
      ids: [0],
      task: { ...task(0), more: [task(1)] },
      status: "仕入 10個",
      managed: 2,
      usage: { 0: 2 },
      trades: [
        { item: 0, company: 0, count: 10, amount: 20 },
        {
          item: 1,
          company: 0,
          count: 0,
          amount: 0,
          reason: "先方の取引管理能力不足",
        },
      ],
    },
  ];
  const r = briefing(g).find((x) => x.label === "調達");
  assert.ok(r);
  assert.ok(r.text.includes(g.items[1].name));
  assert.match(r.text, /先方の取引管理能力不足/);
  assert.doesNotMatch(r.text, /前週10個/);
});
test("製品詳細には自社製品の外部店舗での販売・副担当品目の実ユニットを表示", () => {
  const g = world("メーカー", 42, "test", { companies: 20 });
  const cat = g.items.findIndex((p) => !p.mat && !p.own),
    sku = g.items.length;
  g.items.push({
    ...g.items[cat],
    own: true,
    category: g.items[cat].name,
    name: "凪 LYNX",
    qty: 0,
  });
  const sample = g.economy.markets[cat].products[0] ?? {
    price: 20,
    performance: 60,
    reliability: 60,
    brand: 40,
    awareness: 30,
    age: 1,
    supply: 10,
    bySegment: [0, 0, 0, 0],
  };
  const row = (maker, company, sold) => ({
    ...sample,
    name: "凪 LYNX",
    maker,
    ref: { company, sku },
    sold,
  });
  g.economy.markets[cat].products = [
    row("メーカー / 直営", g.companies.length, 2),
    row("他社量販店 / 本店", g.companies.length, 8),
    row("別メーカー / 本店", 0, 10),
  ];
  g.units = [
    {
      role: 2,
      name: "営業チーム",
      ids: [0],
      task: { ...task(cat, false), more: [task(sku, false)] },
      status: "売却 2個",
      trades: [{ item: sku, company: 0, count: 8, amount: 80 }],
      usage: { [sku]: 2 },
      managed: 2,
    },
  ];
  const markup = render(
    h(
      SessionContext.Provider,
      { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
      h(
        Page,
        { page: 3, memory: new Map() },
        h(ProductDetails, { id: sku, close: () => {} }),
      ),
    ),
  );
  assert.match(markup, /市場・販路/);
  assert.match(markup, /担当/);
  const section = (name) =>
    render(
      h(
        SessionContext.Provider,
        { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
        h(
          Page,
          { page: 3, memory: new Map() },
          h(InventoryDetails, { id: sku, section: name }),
        ),
      ),
    );
  const market = section("market");
  assert.match(market, /全販路実績/);
  assert.match(market, /他社量販店/);
  assert.doesNotMatch(market, /別メーカー \/ 本店/);
  assert.match(market, /50\.0%/);
  const units = section("units");
  assert.match(units, /営業チーム/);
  assert.match(units, /法人向け卸売 8個/);
  const chain = render(
    h(
      SessionContext.Provider,
      { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
      h(
        Page,
        { page: 0, memory: new Map() },
        h(Supply, { selection: [cat, sku], set: () => {} }),
      ),
    ),
  );
  assert.match(chain, /品目2pt/);
  assert.match(chain, /法人向け卸売 8個/);
});

test("第2品目の市況ニュースも関連市場として扱う", () => {
  const g = world("ニュース", 42, "test", { companies: 20 });
  advance(g);
  g.news = [];
  g.units = [
    { role: 6, name: "調達", ids: [0], task: { ...task(0), more: [task(1)] } },
  ];
  for (const m of g.economy.markets)
    if (m) {
      m.deferred = 0;
      m.history = [m.average, m.average];
      m.quantities = [
        [0, m.demand, m.supply],
        [1, m.demand, m.supply],
      ];
    }
  const target = g.economy.markets[1];
  target.history = [100, 150];
  target.average = 150;
  weeklyNews(g, staffSnapshot(g));
  const article = g.news.find((a) => a.key === "market:1");
  assert.ok(article);
  assert.ok(article.relations.includes("関連市場"));
});

test("サプライチェーン在庫KPIは実在庫・計画入庫・生産目標と安全在庫を区別", () => {
  const g = world("在庫", 42, "test", { companies: 20 });
  const id = g.items.findIndex((p) => !p.mat && !p.own);
  const sku = g.items.length;
  g.items[id].qty = 14;
  g.items.push({
    ...g.items[id],
    own: true,
    name: "製品A",
    category: g.items[id].name,
    qty: 5,
  });
  const make = (stock, item = sku) => ({
    role: 1,
    ids: [],
    name: "生産",
    task: { role: 1, item, stock, label: "生産" },
  });
  g.units = [make(12), make(12), make(undefined, id)];
  const plan = productionPlan(g);
  plan.capacity.set(id, 6);
  plan.planned.set(sku, 5);
  plan.buys.set(id, 4);
  plan.orders.set(id, 26);
  plan.safety.set(id, 36);
  assert.deepEqual(inventoryMetrics(g, plan, id), {
    stock: 19,
    production: 5,
    procurement: 30,
    productionTarget: 24,
    safetyTarget: 36,
  });
  assert.deepEqual(inventoryMetrics(g, plan, sku), {
    stock: 5,
    production: 5,
    procurement: 0,
    productionTarget: 12,
    safetyTarget: undefined,
  });
  assert.match(
    render(h(SupplyInventoryMetrics, { g, plan, id })),
    /実在庫（個）.*19.*生産\/調達予定（個）.*35.*生産 5.*調達 30.*在庫目標（個）.*生産 24.*安全 36/,
  );
  assert.match(
    render(h(SupplyInventoryMetrics, { g, plan, id: 0 })),
    /在庫目標（個）.*未設定/,
  );
  plan.safety.set(0, 0);
  assert.match(
    render(h(SupplyInventoryMetrics, { g, plan, id: 0 })),
    /在庫目標（個）.*<b>0<\/b>.*安全在庫/,
  );
});
