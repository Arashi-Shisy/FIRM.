import test from "node:test";
import assert from "node:assert/strict";
import { openBook } from "../src/engine/accounting.ts";
import {
  initializeStocks,
  shares,
  valuation,
  yen,
} from "../src/engine/stocks.ts";
import {
  initialStockTerms,
  fairStockPrice,
  stockOrderTarget,
  stockAuctionPrice,
} from "../src/engine/stockPricing.ts";

test("初期発行株数は純資産に応じて変わり、時価総額・持分は取引単位の金額で決まる", () => {
  const small = initialStockTerms(1000, 100);
  const large = initialStockTerms(10000, 100);
  assert.deepEqual(small, { lot: 100, price: 10 });
  assert.deepEqual(large, { lot: 1000, price: 100 });
  assert.equal(small.price * 100, 1000);
  assert.equal(large.price * 100, 10000);
  assert.equal((small.price * 10000) / small.lot, 1000);
  assert.equal((large.price * 10000) / large.lot, 1000);
  assert.equal(initialStockTerms(1000, 100, 0.8).price, 8);
  assert.equal(initialStockTerms(1000, 100, 1.3).price, 13);
  assert.equal(initialStockTerms(-100, 100).price, 1);
});

test("初期化は新規NPCに限定し、旧セーブと自社の株数・過去の価格を保存する", () => {
  const create = () => ({
    week: 1,
    seed: 42,
    industrial: true,
    stock: 100,
    economy: {
      firms: [
        { price: 80, book: openBook(1000, 0) },
        { price: 90, book: openBook(10000, 0) },
      ],
      investors: [1, 2, 3].map(() => ({ shares: 0 })),
    },
  });
  const fresh = create();
  initializeStocks(fresh, true);
  const [a, b, home] = fresh.economy.exchange;
  assert.equal(a.lot, 100);
  assert.equal(b.lot, 1000);
  assert.equal(a.issued, 100);
  assert.equal(b.issued, 100);
  assert.equal(home.lot, 10000);
  assert.equal(home.price, 100);
  assert.equal(fresh.economy.firms[0].price, a.price);
  for (const x of [a, b]) {
    assert.equal(x.founder + x.funds.reduce((n, v) => n + v, 0), x.issued);
    assert.equal(yen(x) * shares(x, x.issued), valuation(x, 1).cap * 10000);
  }
  const saved = structuredClone(fresh);
  initializeStocks(fresh, false);
  assert.deepEqual(fresh, saved);
  const legacy = create();
  initializeStocks(legacy, false);
  assert.deepEqual(
    legacy.economy.exchange.map((x) => [x.lot, x.price]),
    [
      [10000, 80],
      [10000, 90],
      [10000, 100],
    ],
  );
});

test("黒字・赤字・債務超過の価値は区別され、損失によって連続的に下落する", () => {
  assert.ok(fairStockPrice(100, 10, 0.1) > fairStockPrice(100, 10, 0));
  const values = [10, 0, -5, -50, -100, -200].map((eps) =>
    fairStockPrice(100, eps, 0),
  );
  assert.ok(values.every((value, i) => !i || value <= values[i - 1]));
  assert.ok(fairStockPrice(100, -5, 0) > 50);
  assert.equal(fairStockPrice(-100, -20, 0), 1);
  assert.ok(fairStockPrice(-100, 10, 0) > 1);
});

test("5万円の取引価格でも1刻み下落・回復でき、高価格帯の変動幅は維持する", () => {
  assert.equal(stockOrderTarget(5, 1), 4);
  assert.equal(stockAuctionPrice(5, 4, 4), 4);
  assert.equal(stockAuctionPrice(5, 6, 6), 6);
  assert.equal(stockAuctionPrice(1, 0, 0), 1);
  assert.equal(stockOrderTarget(100, 1), 92);
  assert.equal(stockAuctionPrice(100, 1, 1), 90);
  assert.equal(stockAuctionPrice(100, 200, 200), 110);
});
