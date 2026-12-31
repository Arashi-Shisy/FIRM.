import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore } from "../src/engine/index.ts";
import { openBook, A } from "../src/engine/accounting.ts";
import {
  matchStocks,
  ipoReference,
  offerQuote,
  quoteStock,
  tradeRoom,
  outstanding,
} from "../src/engine/stocks.ts";
import { equityRelationship } from "../src/engine/ownership.ts";

function fixture() {
  const g = world("資本", 42, "capital-tests", { companies: 20 });
  g.cash = 10000000;
  g.book = openBook(g.cash, 0);
  const target = g.economy.exchange.findIndex((x) => !x.listed);
  return { g, target, home: g.controlledId };
}
function audit(g) {
  const e = g.economy;
  let cash = g.cash;
  for (const [i, x] of e.exchange.entries()) {
    const b = e.firms[i]?.book ?? g.book;
    assert.equal(
      b.balance.reduce((a, b) => a + b, 0),
      0,
    );
    assert.equal(
      b.balance[A.Securities],
      e.exchange.reduce((a, y) => a + (y.holders[i]?.cost ?? 0), 0),
    );
    assert.equal(
      outstanding(x),
      x.founder +
        x.funds.reduce((a, b) => a + b, 0) +
        Object.values(x.holders).reduce((a, h) => a + h.qty, 0),
    );
    cash += x.founderCash + (e.firms[i]?.book.balance[A.Cash] ?? 0);
  }
  return cash + e.investors.reduce((a, v) => a + v.budget, 0);
}

test("相対取得の同意と資金を一括検証し発行会社の事業と帳簿を保持", () => {
  const { g, target, home } = fixture(),
    price = ipoReference(g, target);
  const offer = { type: "acquire", target, price, qty: 100, minimum: 100 };
  const original = structuredClone(g);
  assert.throws(() => apply(g, offer), /同意/);
  assert.throws(() => apply(g, { ...offer, price: 1000000 }), /資金/);
  offer.price = Math.ceil(price * 1.3);
  const q = offerQuote(g, offer);
  const next = apply(g, offer);
  assert.deepEqual(g, original);
  assert.deepEqual(next.economy.firms[target], g.economy.firms[target]);
  const x = next.economy.exchange[target];
  assert.equal(x.founderCash, q.amount);
  assert.equal(equityRelationship(x, home), "完全子会社");
  assert.equal(x.bars.length, 0);
  assert.equal(next.book.balance[A.Securities], q.amount);
  assert.equal(audit(next), audit(g));
  assert.ok(
    next.news.some(
      (a) =>
        a.companies.includes(target) &&
        a.companies.includes(home) &&
        a.body.includes("相対交渉"),
    ),
  );
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(next))).economy.exchange,
    next.economy.exchange,
  );
  assert.throws(() => apply(g, { ...offer, target: home }), /自己取得/);
  assert.throws(() => offerQuote(g, { ...offer, target: home }, 0), /無断/);
});
test("公開買付の最低条件・希薄化・自己株・循環拒否を実台帳で検証", () => {
  const { g, home } = fixture(),
    x = g.economy.exchange[0];
  const offer = {
    type: "acquire",
    target: 0,
    price: Math.ceil(x.price * 1.25),
    qty: 100,
    minimum: 61,
  };
  assert.throws(() => apply(g, offer), /同意/);
  let next = apply(g, { ...offer, minimum: 51 });
  assert.equal(next.economy.exchange[0].holders[home].qty, 60);
  assert.equal(equityRelationship(next.economy.exchange[0], home), "子会社");
  next.controlledId = 0;
  assert.throws(() => apply(next, { ...offer, target: home }), /循環/);
  next = apply(next, {
    type: "issue",
    qty: 20,
    price: Math.ceil(next.economy.exchange[0].price * 0.8),
  });
  assert.equal(equityRelationship(next.economy.exchange[0], home), "関連会社");
  next = apply(next, { type: "buyback", qty: 1 });
  assert.equal(equityRelationship(next.economy.exchange[0], home), "子会社");
  assert.equal(audit(next), audit(g));
});
test("法人売主の譲渡損益を計上し二重入金しない", () => {
  const { g, home, target } = fixture();
  g.controlledId = 0;
  const c = {
    type: "acquire",
    target,
    qty: 20,
    minimum: 20,
    price: Math.ceil(ipoReference(g, target) * 1.3),
  };
  let h = apply(g, c);
  h.controlledId = home;
  const b = h.economy.firms[0].book,
    before = structuredClone(b);
  const next = apply(h, { ...c, price: c.price * 2, qty: 100, minimum: 100 });
  const after = next.economy.firms[0].book;
  assert.deepEqual(b, before);
  assert.equal(after.balance[A.Cash] - before.balance[A.Cash], 40 * c.price);
  assert.equal(after.delta[A.Gain] - before.delta[A.Gain], -20 * c.price);
  assert.equal(audit(next), audit(g));
});
test("大口即時注文と試算の価格・余力が一致し週次市場は再実行しない", () => {
  const { g } = fixture(),
    x = g.economy.exchange[0],
    price = quoteStock(x, true, 1, 30);
  assert.ok(price > quoteStock(x, true, 1));
  assert.equal(tradeRoom(g, x, true, 30), 60);
  const next = apply(g, { type: "buy", target: 0, qty: 30 });
  assert.equal(g.cash - next.cash, 30 * price);
  const seed = next.seed;
  matchStocks(next, 1);
  const prev = structuredClone(next.economy.exchange);
  matchStocks(next, 1);
  assert.deepEqual(next.economy.exchange, prev);
  assert.equal(next.seed, seed);
  assert.equal(audit(g), audit(next));
});
