import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import {
  itemGroups,
  ItemSelect,
  ItemOptions,
} from "../src/components/ItemSelect.tsx";
import { Directory } from "../src/components/Directory.tsx";
import { ChoiceTable } from "../src/components/Comparison.tsx";
import { Page } from "../src/components/navigation.tsx";
import { SessionContext } from "../src/components/ui.tsx";
import { Supply } from "../src/features/Supply.tsx";
import { ProductMarkets } from "../src/features/ProductMarkets.tsx";
import { Screens } from "../src/features/Screens.tsx";
import { world } from "../src/engine/index.ts";
import { field } from "../src/engine/catalog.ts";

const items = [
  { name: "鋼材", mat: true, price: 4, q: 60 },
  { name: "スマートフォン", price: 15, q: 60 },
  { name: "合金", mat: true, price: 4, q: 60 },
  { name: "ノートPC", price: 18, q: 60 },
  { name: "モーター", mat: true, component: true, price: 8, q: 60 },
  { name: "独自機", own: true, category: "スマートフォン", price: 15, q: 60 },
];
const options = items.map((p, i) => (i === 2 ? null : p.name));

test("大カテゴリで既存の品目IDをグループ化し、除外品目と自社製品の分類を維持", () => {
  assert.deepEqual(
    itemGroups(items, options).map(([k, rows]) => [k, rows.map((r) => r.id)]),
    [
      ["情報機器", [1, 3, 5]],
      ["部品", [4]],
      ["素材", [0]],
    ],
  );
  const html = render(
    h(ItemSelect, {
      items,
      options,
      name: "item",
      label: "品目",
      value: 5,
      onChange: () => {},
    }),
  );
  assert.match(html, /name="itemField"/);
  assert.match(html, /すべての大カテゴリ/);
  assert.match(html, /<optgroup label="情報機器">/);
  assert.match(html, /<option value="5" selected="">独自機/);
  assert.doesNotMatch(html, /合金/);
  const own = render(
    h(
      "select",
      { defaultValue: -1 },
      h("option", { value: -1 }, "カテゴリ全体"),
      h(ItemOptions, {
        items,
        options: items.map((p) => (p.own ? p.name : null)),
      }),
    ),
  );
  assert.match(own, /<option value="-1" selected="">カテゴリ全体/);
  assert.match(own, /<optgroup label="情報機器"><option value="5">独自機/);
});

test("一覧のカテゴリ絞り込みと検索条件を併用し、小売比較表の選択IDを保持", () => {
  const table = render(
    h(
      Page,
      {
        page: 3,
        memory: new Map([
          ["list:demo:group", "情報機器"],
          ["list:demo:query", "PC"],
        ]),
      },
      h(Directory, {
        data: items,
        memoryKey: "demo",
        groupBy: field,
        titles: "品目",
        search: (p) => p.name,
        row: (p) => [p.name],
      }),
    ),
  );
  assert.match(table, /情報機器（3）/);
  assert.match(table, /<td>ノートPC<\/td>/);
  for (const name of ["スマートフォン", "鋼材", "モーター"])
    assert.doesNotMatch(table, new RegExp("<td>" + name));
  const rows = items.map((p, i) => ({ ...p, i }));
  const chosen = render(
    h(ChoiceTable, {
      rows,
      groupBy: field,
      keyOf: (p) => p.i,
      search: (p) => p.name,
      columns: [{ label: "品目", value: (p) => p.name }],
      label: "取扱商品",
      name: "ids",
      multiple: true,
      initial: [5, 0],
      limit: 2,
    }),
  );
  assert.match(chosen, /取扱商品の大カテゴリ/);
  assert.match(chosen, /name="ids" value="0"/);
  assert.match(chosen, /name="ids" value="5"/);
});

test("サプライチェーンと市場・在庫の実画面で大カテゴリの選択肢を描画", () => {
  const g = world("階層UI", 42, "test", { companies: 20 });
  const snapshot = JSON.stringify(g);
  const screen = (component, props, memory = new Map()) =>
    render(
      h(
        SessionContext.Provider,
        { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
        h(Page, { page: 0, memory }, h(component, props)),
      ),
    );
  const id = g.items.findIndex((p) => !p.mat && !p.own);
  const supply = screen(Supply, { selection: [id, -1], set: () => {} });
  assert.match(supply, /name="chainCategoryField"/);
  assert.match(supply, /<optgroup label="情報機器">/);
  assert.doesNotMatch(supply, /<optgroup label="素材">/);
  const market = screen(ProductMarkets, { initial: id });
  assert.match(market, /name="marketField"/);
  assert.match(market, /<optgroup label="素材">/);
  const partners = screen(Screens, { page: 4 }, new Map([["pane", 1]]));
  assert.match(partners, /name="partnerItemField"/);
  const inventory = screen(Screens, { page: 3 });
  assert.match(inventory, /品目の大カテゴリ/);
  assert.equal(JSON.stringify(g), snapshot);
});
