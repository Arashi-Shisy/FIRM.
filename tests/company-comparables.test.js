import test from "node:test";
import assert from "node:assert/strict";
import { compareCompanies } from "../src/engine/companyComparables.ts";
const range = (sales, operating, net) => ({
  median: { sales, operating, net },
  low: { sales, operating, net },
  high: { sales, operating, net },
});
function forecast(net = 200, first = 105, week = 104) {
  return {
    week,
    analysts: 3,
    forward: { first, last: first + 51, range: range(2000, 400, net) },
  };
}
function stock({
  field = "家電",
  business = "メーカー",
  price = 10,
  forecastNet = 200,
  net = 50,
} = {}) {
  const k = {
    メーカー: "wholesaleOwn",
    卸売: "wholesalePurchased",
    小売: "retailPurchased",
    垂直統合: "retailOwn",
    不明: "wholesaleUnknown",
  }[business];
  const x = {
    listed: true,
    price,
    issued: 100,
    treasury: 0,
    lot: 100,
    events: [],
    outlook: { actuals: [], consensus: [forecast(forecastNet)] },
    publicSegments: [
      {
        first: 92,
        last: 104,
        published: 104,
        sales: 100,
        lines: [{ category: "A", field, [k]: 100 }],
      },
    ],
    publicFinancials: [],
  };
  for (let i = 0; i < 8; i++) {
    const first = i * 13 + 1,
      last = first + 12;
    const result = { sales: i < 4 ? 300 : 400, operating: 100, net };
    x.outlook.actuals.push({ first, last, published: last, result });
    x.publicFinancials.push({
      first,
      last,
      published: last,
      startAssets: 1800,
      endAssets: 2200,
      startEquity: 900,
      endEquity: 1100,
      cash: 600,
      debt: 400,
      depreciation: 10,
      dividend: 10,
      operatingCF: 80,
      equipmentAcquired: 20,
      equipmentSold: 5,
      freeCashFlow: 60,
    });
  }
  return x;
}
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
test("対象除外・指標別同業界同業態優先、不足時業界のみ、有効値の実範囲と中央値", () => {
  const stocks = [
    stock(),
    stock({ price: 5 }),
    stock({ price: 10 }),
    stock({ price: 1000, forecastNet: -1 }),
    stock({ business: "小売", price: 20 }),
    stock({ business: "不明", price: 40 }),
    stock({ field: "不明" }),
    stock({ field: "複合" }),
    stock({ field: "化学" }),
  ];
  const old = JSON.stringify(stocks),
    r = compareCompanies(stocks, 0, 104);
  assert.equal(JSON.stringify(stocks), old);
  assert.equal(r.metrics.actualPer.scope, "同業界・同業態");
  assert.equal(r.metrics.actualPer.count, 3);
  assert.equal(r.metrics.actualPer.median, 5);
  assert.equal(r.metrics.actualPer.min, 2.5);
  assert.equal(r.metrics.actualPer.max, 500);
  assert.deepEqual(
    r.metrics.actualPer.samples.map((p) => p.id),
    [1, 2, 3],
  );
  assert.equal(r.metrics.forecastPer.scope, "同業界");
  assert.equal(r.metrics.forecastPer.count, 4);
  assert.deepEqual(
    r.metrics.forecastPer.samples.map((p) => p.id),
    [1, 2, 4, 5],
  );
  assert.equal(r.metrics.forecastPer.median, 7.5);
  assert.equal(
    compareCompanies(stocks, 5, 104).metrics.actualPer.scope,
    "同業界",
  );
  assert.equal(compareCompanies(stocks, 6, 104).metrics.actualPer.count, 0);
  assert.equal(compareCompanies(stocks, 7, 104).metrics.actualPer.count, 0);
  const few = compareCompanies(stocks.slice(0, 3), 0, 104);
  assert.equal(few.metrics.actualPer.count, 2);
  assert.equal(few.metrics.actualPer.median, null);
  assert.match(few.metrics.actualPer.reason, /3社未満/);
});

test("公表時点と厳密な同一52週・公表残高期・forecast windowを指標別に比較する", () => {
  const target = stock(),
    a = stock({ price: 5 }),
    b = stock({ price: 10 }),
    c = stock({ price: 20 }),
    d = stock({ price: 30, business: "小売" });
  // Latest peer balance is older than target, but actual ttm remains eligible.
  c.publicFinancials.pop();
  // Different forecast window isn't used; a previously public matching window is.
  c.outlook.consensus = [forecast(100, 105, 103), forecast(9999, 118, 104)];
  b.outlook.consensus = [forecast(100, 118, 104), forecast(500, 105, 105)];
  // Latest target window is future; ignore the not-yet-public snapshot.
  target.outlook.consensus.push(forecast(99999, 118, 105));
  d.outlook.actuals.splice(5, 1);
  const r = compareCompanies([target, a, b, c, d], 0, 104);
  assert.equal(r.metrics.actualPer.count, 3);
  assert.equal(r.metrics.pbr.count, 3);
  assert.equal(r.metrics.pbr.scope, "同業界");
  assert.deepEqual(
    r.metrics.pbr.samples.map((p) => p.id),
    [1, 2, 4],
  );
  assert.equal(r.metrics.forecastPer.count, 3);
  assert.equal(r.metrics.forecastPer.scope, "同業界");
  assert.equal(
    r.metrics.forecastPer.samples.find((p) => p.id === 3).forecastPublished,
    103,
  );
  assert.equal(r.peers.find((p) => p.id === 3).values.pbr, null);
  assert.equal(r.peers.find((p) => p.id === 4).values.actualPer, null);
  assert.deepEqual(r.target.forecastPeriod, { first: 105, last: 156 });
  assert.equal(r.target.forecastPublished, 104);
  const legacy = structuredClone(target);
  delete legacy.publicFinancials;
  const l = compareCompanies([legacy, a, b, c, d], 0, 104);
  assert.equal(l.metrics.actualPer.median, 5);
  assert.equal(l.metrics.pbr.median, null);
  assert.match(l.metrics.pbr.reason, /未観測/);
});

test("予想/実績PER・PBR・EV/EBITDAは別個の株価参考、円/株と株主価値の整合、赤字予想の置換なし", () => {
  const stocks = [
    stock({ forecastNet: 200 }),
    stock({ price: 5 }),
    stock({ price: 10 }),
    stock({ price: 20 }),
  ];
  const r = compareCompanies(stocks, 0, 104);
  const methods = Object.fromEntries(r.references.map((x) => [x.method, x]));
  for (const name of [
    "予想PER",
    "実績52週PER（参考）",
    "公表PBR",
    "EV/EBITDA",
  ]) {
    const m = methods[name];
    assert.equal(m.currentPriceYen, 1000);
    assert.equal(m.reference, 1000);
    assert.equal(m.difference, 0);
    assert.ok(m.low < m.reference && m.high > m.reference);
    assert.ok(m.equityLow < m.equity && m.equityHigh > m.equity);
  }
  const loss = structuredClone(stocks);
  loss[0].outlook.consensus = [forecast(-200)];
  const out = compareCompanies(loss, 0, 104);
  assert.match(out.references[0].reason, /0以下/);
  assert.equal(out.references[0].reference, undefined);
  assert.ok(out.references[1].reference > 0);
  const split = structuredClone(stocks);
  split[0].issued *= 2;
  split[0].price /= 2;
  const splitResult = compareCompanies(split, 0, 104);
  approx(splitResult.references[0].reference, 500);
  approx(splitResult.references[0].difference, 0);
  const debt = structuredClone(stocks);
  debt[0].publicFinancials.at(-1).debt = 10000;
  const ev = compareCompanies(debt, 0, 104).references[3];
  assert.ok(ev.equity < 0);
  assert.equal(ev.reference, null);
  assert.match(ev.reason, /株主価値/);
});

test("上場・公表期間・取引停止、非有限値、欠測を除き、対象の実績不足を年換算しない", () => {
  const stocks = [
    stock(),
    stock(),
    stock(),
    stock(),
    stock({ price: 1e309 }),
    stock(),
    stock(),
  ];
  stocks[5].listed = false;
  stocks[6].events = [{ week: 100, text: "倒産・売買停止" }];
  stocks[3].outlook.actuals.splice(5, 1);
  const r = compareCompanies(stocks, 0, 104);
  assert.equal(r.metrics.actualPer.count, 2);
  assert.equal(r.metrics.actualPer.median, null);
  assert.equal(compareCompanies(stocks, 5, 104), undefined);
  assert.equal(compareCompanies(stocks, 6, 104), undefined);
  const missing = structuredClone(stocks);
  missing[0].outlook.actuals.splice(5, 1);
  const m = compareCompanies(missing, 0, 104);
  assert.equal(m.metrics.actualPer.target, null);
  assert.match(m.references[1].reason, /未観測/);
  assert.ok(m.metrics.forecastNet.target > 0);
});
