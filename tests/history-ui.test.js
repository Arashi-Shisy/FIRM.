import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { world, advance } from "../src/engine/index.ts";
import { SessionContext } from "../src/components/ui.tsx";
import { Page } from "../src/components/navigation.tsx";
import { Periods } from "../src/components/Periods.tsx";
import { Overview } from "../src/features/Overview.tsx";
import { Financials } from "../src/features/Financials.tsx";
import { ProductMarkets } from "../src/features/ProductMarkets.tsx";
import { Candles } from "../src/features/Stocks.tsx";
import { World } from "../src/features/World.tsx";
import { Investments } from "../src/features/Investments.tsx";

test("履歴を持つ各主要画面で共通期間選択を描画し、未記録期の操作を無効化する", () => {
  const g = world("履歴UI", 42, "test", { companies: 20 });
  for (let i = 0; i < 16; i++) advance(g);
  function render(component, props = {}, memory = new Map()) {
    return renderToStaticMarkup(
      h(
        SessionContext.Provider,
        { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
        h(Page, { page: 0, memory }, h(component, props)),
      ),
    );
  }
  for (const markup of [
    render(Overview),
    render(Financials),
    render(ProductMarkets),
    render(Candles, { x: g.economy.exchange[0] }),
    render(
      World,
      {},
      new Map([
        ["pane", 3],
        ["part", 1],
        ["company", 0],
      ]),
    ),
    render(Investments, {}, new Map([["investmentTab", 2]])),
  ]) {
    assert.match(markup, /表示期間/);
    assert.match(markup, /5年/);
    assert.match(markup, /10年/);
    assert.match(markup, /履歴の移動/);
    assert.match(markup, /前の期間/);
    assert.match(markup, /次の期間/);
  }
  const controls = renderToStaticMarkup(
    h(Periods, {
      value: 52,
      onChange: () => {},
      first: 1,
      last: 20,
      onEnd: () => {},
      grain: "週次",
    }),
  );
  assert.match(controls, /disabled="">前の期間/);
  assert.match(controls, /disabled="">次の期間/);
});
