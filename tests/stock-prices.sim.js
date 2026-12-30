import assert from "node:assert/strict";
import { world, advance, restore } from "../src/engine/index.ts";
import { valuation, yen, shares, outstanding } from "../src/engine/stocks.ts";
import { equity, A } from "../src/engine/accounting.ts";

function audit(g) {
  for (const x of g.economy.exchange) {
    assert.equal(
      x.issued,
      x.founder +
        x.treasury +
        x.funds.reduce((n, v) => n + v, 0) +
        Object.values(x.holders).reduce((n, h) => n + h.qty, 0),
    );
    assert.ok(Number.isFinite(x.price) && x.price >= 1);
    assert.ok(
      Math.abs(
        yen(x) * shares(x, outstanding(x)) - valuation(x, g.week).cap * 10000,
      ) < 1,
    );
    assert.ok(x.funds.every((n) => Number.isSafeInteger(n) && n >= 0));
  }
  for (const f of g.economy.firms) {
    assert.ok(f.book.balance[A.Cash] >= 0);
    assert.equal(
      f.book.balance.reduce((n, v) => n + v, 0),
      0,
    );
  }
  assert.ok(
    g.economy.investors.every(
      (f) => Number.isSafeInteger(f.budget) && f.budget >= 0,
    ),
  );
}
const quantiles = (values) => {
  const a = values.filter(Number.isFinite).sort((a, b) => a - b);
  return a.length
    ? [0, 0.1, 0.5, 0.9, 1].map(
        (p) =>
          Math.round(
            a[Math.min(a.length - 1, Math.floor(p * a.length))] * 100,
          ) / 100,
      )
    : [];
};
function report(g, seed) {
  const x = g.economy.exchange
    .slice(0, -1)
    .filter((s, i) => s.listed && g.economy.firms[i].book.failed == null);
  const prices = x.map((s) => yen(s)),
    v = x.map((s) => valuation(s, g.week));
  console.log(
    JSON.stringify({
      seed,
      week: g.week,
      listed: x.length,
      price: quantiles(prices),
      cap: quantiles(v.map((s) => s.cap)),
      pbr: quantiles(v.map((s) => s.pbr).filter((n) => n !== null)),
      below100: prices.filter((n) => n < 100).length,
      loss: x.filter((s) => s.report && s.report.annual < 0).length,
      negativeEquity: g.economy.firms.filter((f) => equity(f.book.balance) <= 0)
        .length,
      failed: g.economy.firms.filter((f) => f.book.failed != null).length,
    }),
  );
}
for (const seed of [42, 7, 2026]) {
  const g = world("株価検証", seed, "stock-prices", { companies: 500 });
  audit(g);
  report(g, seed);
  if (seed === 42) {
    for (let week = 0; week < 52; week++) {
      advance(g);
      audit(g);
    }
    const loaded = restore(JSON.parse(JSON.stringify(g)));
    advance(loaded);
    advance(g);
    assert.deepEqual(loaded.economy.exchange, g.economy.exchange);
    audit(g);
    report(g, seed);
  }
}
