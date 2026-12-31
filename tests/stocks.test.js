import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, restore, apply } from "../src/engine/index.ts";
import {
  A,
  openBook,
  post,
  statements,
  assets,
  liabilities,
  equity,
} from "../src/engine/accounting.ts";
import {
  matchStocks,
  valuation,
  outstanding,
  quoteStock,
  ipoReference,
} from "../src/engine/stocks.ts";

const sum = (a) => a.reduce((n, v) => n + v, 0);
function conserved(g) {
  for (const x of g.economy.exchange) {
    assert.equal(
      x.issued,
      x.founder +
        x.treasury +
        sum(x.funds) +
        sum(Object.values(x.holders).map((h) => h.qty)),
    );
    assert.ok(x.funds.every((q) => Number.isSafeInteger(q) && q >= 0));
  }
  assert.ok(g.economy.investors.every((v) => v.budget >= 0));
  return (
    g.cash +
    sum(g.economy.firms.map((f) => f.book.balance[A.Cash])) +
    sum(g.economy.investors.map((v) => v.budget)) +
    sum(g.economy.exchange.map((x) => x.founderCash))
  );
}
function run(g, c) {
  const before = conserved(g),
    next = apply(g, c);
  assert.equal(conserved(next), before, c.type);
  for (const b of [next.book, ...next.economy.firms.map((f) => f.book)])
    if (b && b.delta.some(Boolean)) {
      for (const span of [1, 13, 52])
        for (const row of statements(b, span, next.week)) {
          assert.equal(assets(row.end), equity(row.end) + liabilities(row.end));
          assert.equal(
            row.start[A.Cash] +
              row.operatingCF +
              row.investingCF +
              row.financingCF,
            row.end[A.Cash],
          );
        }
    }
  return next;
}
test("未公表の損益・帳簿は価格に反映せず、決算公表後に更新する", () => {
  const g = world("公開", 19, undefined, { companies: 20 }),
    h = structuredClone(g);
  const f = h.economy.firms[0];
  post(f.book, A.Cash, A.Sales, 100000);
  f.history.at(-1).profit += 100000;
  const before = conserved(h);
  matchStocks(g, 1);
  matchStocks(h, 1);
  assert.equal(conserved(h), before);
  assert.deepEqual(g.economy.exchange, h.economy.exchange);
  for (let i = 1; i <= 13; i++) advance(h);
  const x = h.economy.exchange[0];
  assert.equal(x.report.week, 13);
  assert.ok(x.bars.some((r) => r.volume > 1 && r.high > r.low));
  assert.ok(x.report.sales >= 100000);
  assert.ok(
    x.bars.every(
      (r) =>
        r.low <= Math.min(r.open, r.close) &&
        r.high >= Math.max(r.open, r.close) &&
        r.volume >= 0,
    ),
  );
});
test("買付・配当・売却と発行会社の分割併合を通じて原価・株数・資金を保存", () => {
  let g = world("投資", 42, undefined, { companies: 20 });
  const home = g.controlledId;
  const price = quoteStock(g.economy.exchange[0], true, g.week);
  const original = structuredClone(g);
  assert.throws(() => apply(g, { type: "buy", target: 0, qty: 61 }));
  g = run(g, { type: "buy", target: 0, qty: 2 });
  assert.equal(original.economy.exchange[0].holders[home], undefined);
  assert.equal(g.book.balance[A.Securities], 2 * price);
  assert.equal(statements(g.book, 1, g.week)[0].investingCF, -2 * price);
  g.controlledId = 0;
  const f = g.economy.firms[0];
  f.book = openBook(5000, 0, 0, 0, 2000);
  g = run(g, { type: "dividend", qty: 2 });
  assert.equal(g.book.delta[A.Income], -4);
  assert.equal(g.economy.exchange[0].holders[home].income, 4);
  const before = valuation(g.economy.exchange[0], 1);
  g = run(g, { type: "split", qty: 2 });
  assert.equal(g.economy.exchange[0].holders[home].qty, 4);
  assert.equal(g.economy.exchange[0].holders[home].cost, 2 * price);
  assert.equal(valuation(g.economy.exchange[0], 1).cap, before.cap);
  assert.throws(() => apply(g, { type: "merge", qty: 3 }));
  g = run(g, { type: "merge", qty: 2 });
  g.controlledId = home;
  const amount = quoteStock(g.economy.exchange[0], false, g.week);
  g = run(g, { type: "sell", target: 0, qty: 2 });
  const h = g.economy.exchange[0].holders[home];
  assert.equal(h.realized, 2 * (amount - price));
  assert.equal(h.qty, 0);
  assert.equal(g.book.balance[A.Securities], 0);
  assert.equal(statements(g.book, 1, g.week)[0].net, h.realized + 4);
  assert.throws(() => apply(g, { type: "sell", target: 0, qty: 1 }));
});
test("IPO、公募増資、自社株買い、消却、配当を記帳し旧帳簿も移行", () => {
  let g = world("上場", 7, undefined, { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  post(g.book, A.Cash, A.Sales, 500);
  for (let i = 0; i < 13; i++) advance(g);
  const old = structuredClone(g);
  delete old.economy.exchange;
  for (const b of [old.book, ...old.economy.firms.map((f) => f.book)])
    for (const row of [b.balance, b.delta, ...b.weeks, ...b.quarters])
      row.splice(A.Securities, 4);
  const upgraded = restore(old);
  assert.deepEqual(upgraded.book, g.book);
  assert.equal(upgraded.economy.exchange[0].bars.length, 0);
  const reference = ipoReference(g);
  assert.throws(() =>
    apply(g, { type: "ipo", price: Math.floor(reference * 1.2) + 1, qty: 1 }),
  );
  const ipoPrice = Math.max(1, Math.round(reference * 0.95));
  const issuePrice = Math.max(1, Math.round(ipoPrice * 0.95));
  g = run(g, { type: "ipo", price: ipoPrice, qty: 6 });
  assert.equal(g.economy.proceeds, ipoPrice * 6);
  g = run(g, { type: "issue", price: issuePrice, qty: 4 });
  g = run(g, { type: "buyback", qty: 2 });
  const basis = g.book.balance[A.Treasury];
  assert.ok(basis > 0);
  const financing = statements(g.book, 1, g.week)[0].financingCF;
  g = run(g, { type: "cancel", qty: 2 });
  assert.equal(g.book.balance[A.Treasury], 0);
  assert.equal(statements(g.book, 1, g.week)[0].financingCF, financing);
  g = run(g, { type: "dividend", qty: 1 });
  assert.equal(outstanding(g.economy.exchange.at(-1)), 18);
  assert.equal(
    statements(g.book, 1, g.week)[0].financingCF,
    6 * ipoPrice + 4 * issuePrice - basis - 18,
  );
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(loaded);
  assert.deepEqual(g.economy.exchange, loaded.economy.exchange);
  assert.deepEqual(g.book, loaded.book);
});
