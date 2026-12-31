import { readFileSync } from "node:fs";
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
function simulate(g, label) {
  const e = g.economy;
  assert.equal(e.investors.length, 320);
  let fills = 0,
    ms = 0;
  for (let week = 1; week <= 52; week++) {
    const start = performance.now();
    advance(g);
    ms += performance.now() - start;
    fills += e.auction.fills;
    audit(g);
    if (week % 13 === 0) {
      for (const [i, x] of e.exchange.entries()) {
        if (x.listed && e.firms[i]?.book.failed == null)
          assert.equal(x.report.week, week);
        if (!x.listed) assert.equal(x.report, undefined);
      }
      report(g, label);
    }
  }
  const history = e.exchange.flatMap((x) => x.capitalHistory ?? []);
  console.log(
    JSON.stringify({
      label,
      msPerWeek: Math.round(ms / 52),
      fills,
      ipo: history.filter((a) => a.text.startsWith("IPO")).length,
      acquired: history.filter((a) => a.target != null).length,
    }),
  );
  assert.ok(fills > 0);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(loaded);
  advance(g);
  assert.deepEqual(loaded.economy.exchange, g.economy.exchange);
  assert.deepEqual(loaded.economy.investors, e.investors);
  assert.equal(loaded.seed, g.seed);
  assert.deepEqual(loaded.economy.auction, e.auction);
  audit(g);
  report(g, label);
}
for (const seed of [42, 7, 2026]) {
  const g = world("株価検証", seed, "stock-prices", { companies: 500 });
  audit(g);
  report(g, seed);
  if (seed === 42) simulate(g, seed);
}
if (process.argv[2]) {
  const old = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { investors, exchange } = old.economy;
  assert.equal(investors.length, 3);
  assert.equal(exchange.filter((x) => x.listed).length, 500);
  const prior = structuredClone({ investors, exchange });
  const g = restore(old);
  assert.deepEqual(
    g.economy.investors.slice(0, 3).map(({ profile, ...v }) => v),
    prior.investors,
  );
  assert.deepEqual(
    g.economy.exchange.map((x) => ({ ...x, funds: x.funds.slice(0, 3) })),
    prior.exchange,
  );
  audit(g);
  report(g, "legacy");
  simulate(g, "legacy");
}
