import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { selectRoute, Page } from "../src/components/navigation.tsx";
import { marketFor, ownMarketIds } from "../src/features/marketNavigation.ts";
import { ProductDetails } from "../src/features/ProductDetails.tsx";
import { ProductMarkets } from "../src/features/ProductMarkets.tsx";
import { SessionContext } from "../src/components/ui.tsx";
import { world } from "../src/engine/index.ts";

test("製品SKUと複数品目の営業・調達・生産・店舗を市場カテゴリへ対応付ける", () => {
  const items = [
    { name: "鋼材", mat: true },
    { name: "スマートフォン" },
    { name: "凪 LYNX", own: true, category: "スマートフォン" },
    { name: "TV" },
    { name: "ノートPC" },
    { name: "コスメ" },
  ];
  assert.equal(marketFor(items, items[2]), 1);
  assert.equal(
    marketFor(items, { name: "他社製品", own: true, category: "TV" }),
    3,
  );
  assert.equal(marketFor(items, items[0]), 0);
  assert.equal(
    marketFor(items, { name: "不明", own: true, category: "存在しない品目" }),
    -1,
  );
  const units = [
    { task: { role: 1, item: 2 } },
    { task: { role: 6, item: 0, more: [{ role: 6, item: 3 }] } },
    { task: { role: 2, item: 4 } },
    { task: { role: 3, list: [5, 2] } },
    { task: { role: 0, item: 2 } },
  ];
  assert.deepEqual([...ownMarketIds({ items, units })], [1, 0, 3, 4, 5]);
});

test("市場ショートカットは市場分析を指定し、他社製品のリンクを自社絞り込みから解放する", () => {
  const pages = new Map([
    [
      4,
      new Map([
        ["pane", 1],
        ["marketScope", "own"],
        ["marketItem", 5],
        ["scroll", 600],
      ]),
    ],
  ]);
  const route = selectRoute(pages, "productMarket", 8);
  assert.equal(route.page, 4);
  assert.equal(route.shortcut, true);
  assert.equal(route.contract, undefined);
  assert.equal(route.memory.get("pane"), 0);
  assert.equal(route.memory.get("marketItem"), 8);
  assert.equal(route.memory.get("marketScope"), "all");
  assert.equal(route.memory.has("scroll"), false);
  assert.equal(selectRoute(pages, "contracts", 17).contract, 17);
  assert.equal(selectRoute(pages, "market").page, 8);
});

test("製品詳細の市場遷移、取扱市場のみの初期表示と全市場の明示遷移", () => {
  const g = world("市場UI", 42, "test", { companies: 20 });
  const material = g.items.findIndex((p) => p.mat);
  const category = g.items.findIndex((p) => !p.mat);
  const screen = (component, props, memory = new Map()) =>
    render(
      h(
        SessionContext.Provider,
        { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
        h(Page, { page: 4, memory }, h(component, props)),
      ),
    );
  g.units = [
    {
      name: "内製",
      role: 1,
      ids: [],
      task: { role: 1, item: material, label: "素材生産" },
    },
  ];
  const initial = screen(ProductMarkets, { advising: true });
  assert.match(initial, /自社取扱市場（1）/);
  assert.match(initial, new RegExp('value="' + material + '" selected=""'));
  assert.doesNotMatch(initial, /競合・シェア/);
  const direct = screen(
    ProductMarkets,
    { advising: true },
    selectRoute(new Map(), "productMarket", category).memory,
  );
  assert.match(direct, new RegExp('value="' + category + '" selected=""'));
  assert.match(direct, /競合・シェア/);
  assert.match(
    screen(ProductDetails, { id: category, close: () => {} }),
    /の市場分析へ/,
  );
});
