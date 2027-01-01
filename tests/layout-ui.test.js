import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { world } from "../src/engine/index.ts";
import { Supply } from "../src/features/Supply.tsx";
import { Units } from "../src/features/Units.tsx";
import { CostComparison } from "../src/features/TradeAssets.tsx";
import { productTip } from "../src/features/advice.ts";
import { Page } from "../src/components/navigation.tsx";
import { SessionContext } from "../src/components/ui.tsx";
import { materials } from "../src/engine/catalog.ts";
const g = world("画面改修", 42, "fixed", { companies: 20 });
const category = g.items.findIndex((p) => !p.mat && !p.own);
const sku = g.items.length;
g.items.push({
  ...g.items[category],
  category: g.items[category].name,
  name: "独自機",
  own: true,
  qty: 17,
  weekly: { made: 9, sold: 5, revenue: 50 },
});
const raw = materials(g.items[category])[0].id;
g.units = [
  {
    name: "非常に長い名前の生産ユニット",
    role: 1,
    ids: [0],
    task: { role: 1, item: sku, label: "独自機 生産" },
    status: "9 個 生産",
  },
  {
    name: "調達チーム",
    role: 6,
    ids: [1],
    task: {
      role: 6,
      buy: true,
      item: raw,
      company: 0,
      count: 20,
      label: "調達",
      more: [
        {
          role: 6,
          buy: true,
          item: category,
          company: 0,
          count: 10,
          label: "完成品調達",
        },
      ],
    },
    managed: 2,
    usage: { [raw]: 2 },
    trades: [{ item: raw, company: 0, count: 10, amount: 30 }],
    status: "仕入10個",
  },
];
const screen = (Component, props, page = 7, memory = new Map()) =>
  render(
    h(
      SessionContext.Provider,
      { value: { g, go: () => {}, dispatch: () => {}, open: () => {} } },
      h(Page, { page, memory }, h(Component, props)),
    ),
  );
test("工程一覧で自社品と仕入品の在庫を区別し、詳細を展開でき、直接操作を残す", () => {
  const before = JSON.stringify(g);
  const html = screen(Supply, { selection: [category, -1], set: () => {} });
  assert.match(html, /class="chainWorkspace"/);
  assert.equal((html.match(/class="stage chainStage"/g) ?? []).length, 3);
  assert.match(html, /自社製品在庫（個）<\/small><b>17<\/b>/);
  assert.match(html, /仕入完成品在庫（個）<\/small><b>0<\/b>/);
  assert.match(html, /前週生産／販売（個）<\/small><b>9 \/ 5<\/b>/);
  assert.match(html, /内製／外製比較/);
  assert.match(html, new RegExp('data-item="' + raw + '"'));
  assert.match(html, /品目2pt/);
  assert.match(
    productTip(g, category),
    /自社製品在庫は17個、仕入完成品在庫は0個/,
  );
  assert.equal(JSON.stringify(g), before);
});
test("組織カードの名称・能力・担当・状態・操作を独立した行にし、長い氏名を保持", () => {
  const html = screen(Units, {}, 2);
  for (const c of [
    "stationTop",
    "stationName",
    "stationStats",
    "missionLabel",
    "stationSignalText",
    "stationOps",
    "stationPortfolio",
  ])
    assert.match(html, new RegExp(c));
  assert.match(html, /title="非常に長い名前の生産ユニット"/);
  assert.match(html, /品目別実績（2品目）/);
  assert.match(html, /編成/);
});
test("原価比較は共有調達枠、他品目の確保量と給与配賦を表示する", () => {
  const before = JSON.stringify(g);
  const html = screen(CostComparison, { id: raw, compact: true });
  assert.match(html, /管理枠/);
  assert.match(html, /他品目/);
  assert.match(html, /給与配賦/);
  assert.match(html, /総コスト（万円\/個）/);
  assert.equal(JSON.stringify(g), before);
});

test("工程ノードの開閉を保持し、折り畳んでも実際の在庫・担当・不足を表示する", () => {
  const before = JSON.stringify(g);
  const props = { selection: [category, -1], set: () => {} };
  const closed = screen(Supply, props);
  assert.match(closed, /class="chainConnections"/);
  assert.match(
    closed,
    /data-chain-node="material-\d+" data-chain-kind="material" data-chain-tone="(?:risk|normal)" data-expanded="false"/,
  );
  assert.match(
    closed,
    /data-chain-node="wholesale" data-chain-kind="channel" data-chain-tone="idle" data-expanded="false"/,
  );
  assert.match(
    closed,
    /data-chain-node="publicity" data-chain-kind="support" data-chain-tone="support"/,
  );
  assert.match(closed, /調達チーム/);
  assert.match(closed, /全社計画必要/);
  const expanded = screen(
    Supply,
    props,
    7,
    new Map([
      [
        "chainExpanded",
        {
          [`${category}:product`]: true,
          [`${category}:material-${raw}`]: true,
        },
      ],
    ]),
  );
  assert.match(
    expanded,
    /data-chain-node="product" data-chain-kind="product" data-chain-tone="normal" data-expanded="true"/,
  );
  assert.match(
    expanded,
    new RegExp(`data-chain-node="material-${raw}"[^>]+data-expanded="true"`),
  );
  assert.equal(JSON.stringify(g), before);
});

import { AdviceBody } from "../src/features/Guide.tsx";
test("凪の推奨値を独立表示し、根拠をその後に表示する", () => {
  const html = render(
    h(AdviceBody, {
      text: "週30個・在庫60個を推奨します。\n前週販売は25個。\n取引は確約ではありません。",
    }),
  );
  assert.match(
    html,
    /class="adviceDecision">週30個・在庫60個を推奨します。<\/p>/,
  );
  assert.ok(html.indexOf("adviceDecision") < html.indexOf("adviceReasons"));
  assert.match(html, /根拠・補足/);
  assert.match(html, /取引は確約ではありません/);
  const plain = render(
    h(AdviceBody, { text: "品目を選んでください。" }),
  );
  assert.doesNotMatch(plain, /adviceReasons/);
});
