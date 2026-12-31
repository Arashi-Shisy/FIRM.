import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Directory } from "../src/components/Directory.tsx";
import { ChoiceTable } from "../src/components/Comparison.tsx";
import { Page } from "../src/components/navigation.tsx";
const data = [
  { name: "自社商品", own: true, price: 3 },
  { name: "社外商品", own: false, price: 8 },
];
test("一覧の自社絞り込みは保存した列条件・検索と併用し一括リセット操作を表示", () => {
  const html = render(
    h(
      Page,
      {
        page: 3,
        memory: new Map([
          ["list:demo:own", true],
          ["list:demo:query", "商品"],
          ["list:demo:rules", { 価格: { min: "2", max: "9", query: "" } }],
        ]),
      },
      h(Directory, {
        data,
        memoryKey: "demo",
        own: (p) => p.own,
        search: (p) => p.name,
        values: (p) => [p.name, p.price],
        titles: "品目 価格",
        row: (p) => [p.name, p.price],
      }),
    ),
  );
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /絞り込みリセット/);
  assert.match(html, /<td>自社商品<\/td>/);
  assert.doesNotMatch(html, /<td>社外商品<\/td>/);
});
test("比較表の自社絞り込みを追加しても選択した全ての商品IDを保持", () => {
  const html = render(
    h(ChoiceTable, {
      rows: data,
      keyOf: (p) => p.name,
      own: (p) => p.own,
      search: (p) => p.name,
      columns: [{ label: "品目", value: (p) => p.name }],
      label: "取扱商品",
      name: "ids",
      initial: data.map((p) => p.name),
      multiple: true,
      limit: 1,
    }),
  );
  assert.match(html, /自社のみ/);
  assert.match(html, /絞り込みリセット/);
  assert.match(html, /name="ids" value="自社商品"/);
  assert.match(html, /name="ids" value="社外商品"/);
});
