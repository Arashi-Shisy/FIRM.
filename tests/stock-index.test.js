import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { world, advance, restore, apply } from "../src/engine/index.ts";
import {
  indexCapital,
  indexPosition,
  prepareStockIndex,
  recordStockIndex,
  reweightStockIndex,
} from "../src/engine/stockIndex.ts";
import { outstanding, ipoReference } from "../src/engine/stocks.ts";
import { A, openBook, post } from "../src/engine/accounting.ts";
import { StockIndexChart } from "../src/features/StockIndex.tsx";
import { SessionContext } from "../src/components/ui.tsx";
import { Page } from "../src/components/navigation.tsx";
const level = (g) => indexCapital(g).cap / g.economy.stockIndex.divisor;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
test("創業時100、時価総額加重の株価変動、倒産損失の一度だけ反映", () => {
  const g = world("指数", 42, "fixed", { companies: 20 });
  const index = g.economy.stockIndex;
  assert.equal(index.points.length, 1);
  close(index.points[0].value, 100);
  assert.equal(index.points[0].week, 0);
  const x = g.economy.exchange[0],
    cap = indexCapital(g).cap;
  const old = x.price;
  x.price *= 1.1;
  recordStockIndex(g, 1);
  close(
    index.points.at(-1).value,
    (100 * (cap + (x.price - old) * outstanding(x))) / cap,
  );
  g.economy.firms[0].book.failed = 2;
  recordStockIndex(g, 2);
  close(index.points.at(-1).value, level(g));
  assert.ok(index.points.at(-1).value < index.points.at(-2).value);
  recordStockIndex(g, 3);
  close(index.points.at(-1).value, index.points.at(-2).value);
  recordStockIndex(g, 3);
  assert.equal(index.points.length, 4);
});
test("実際のIPO・増資・自社株買い・消却・分割・併合を指数に中立化し、約定価格の変動だけ反映する", () => {
  let g = world("上場", 7, undefined, { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  post(g.book, A.Cash, A.Sales, 500);
  for (let i = 0; i < 13; i++) advance(g);
  const id = g.companies.length;
  const reference = ipoReference(g),
    ipoPrice = Math.max(1, Math.round(reference * 0.95));
  const before = level(g),
    state = structuredClone(g.economy.stockIndex);
  const listed = apply(g, { type: "ipo", price: ipoPrice, qty: 6 });
  close(level(listed), before);
  assert.deepEqual(g.economy.stockIndex, state);
  recordStockIndex(listed, listed.week);
  assert.deepEqual(g.economy.stockIndex, state);
  g = listed;
  for (const command of [
    { type: "issue", price: Math.max(1, Math.round(ipoPrice * 0.95)), qty: 4 },
    { type: "buyback", qty: 2 },
    { type: "cancel", qty: 2 },
  ]) {
    const x = g.economy.exchange[id],
      divisor = g.economy.stockIndex.divisor,
      cap = indexCapital(g).cap;
    const oldPrice = x.price,
      oldQty = outstanding(x);
    const next = apply(g, command);
    const price = next.economy.exchange[id].price;
    close(level(next), (cap + oldQty * (price - oldPrice)) / divisor);
    g = next;
  }
  for (const type of ["split", "merge"]) {
    const pre = level(g);
    g = apply(g, { type, qty: 2 });
    close(level(g), pre);
  }
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(loaded);
  assert.deepEqual(g.economy.stockIndex, loaded.economy.stockIndex);
});
test("旧セーブは履歴を捏造せず初回実測100、全銘柄消滅と再成立を処理", () => {
  const g = world("旧", 42, "fixed", { companies: 20 });
  delete g.economy.stockIndex;
  const legacy = restore(g);
  assert.deepEqual(legacy.economy.stockIndex.points, []);
  advance(legacy);
  close(legacy.economy.stockIndex.points[0].value, 100);
  assert.equal(legacy.economy.stockIndex.points[0].week, 1);
  const noEconomy = structuredClone(legacy);
  delete noEconomy.economy;
  const ancient = restore(noEconomy);
  assert.deepEqual(ancient.economy.stockIndex.points, []);
  for (const f of legacy.economy.firms) f.book.failed = 2;
  recordStockIndex(legacy, 2);
  close(level(legacy), 0);
  const id = legacy.companies.length,
    before = indexPosition(legacy, id);
  legacy.economy.exchange[id].listed = true;
  reweightStockIndex(legacy, id, before);
  recordStockIndex(legacy, 3);
  close(level(legacy), 100);
  assert.equal(legacy.economy.stockIndex.points.at(-1).series, 1);
});
test("株価指数UIは13・52週・全期間の観測値を選択できる", () => {
  const g = world("表示", 42, "fixed", { companies: 20 });
  advance(g);
  const html = render(
    h(
      SessionContext.Provider,
      { value: { g } },
      h(Page, { memory: new Map(), page: 8 }, h(StockIndexChart)),
    ),
  );
  assert.match(html, /株価指数（時価総額加重）/);
  assert.match(html, /前週比/);
  assert.match(html, /13週/);
  assert.match(html, /1年/);
  assert.match(html, /全期間/);
  assert.match(html, /指数チャート・期間選択/);
});
