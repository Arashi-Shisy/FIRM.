import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import {
  A,
  openBook,
  post,
  closeBook,
  closedStatements,
  earnings,
} from "../src/engine/accounting.ts";
import {
  publicFinancialQuarter,
  companyFinancialMetrics,
} from "../src/engine/companyFinancials.ts";
import {
  markNoncashReorganization,
  equipmentCashQuarter,
} from "../src/engine/equipmentCash.ts";
import { publishQuarter } from "../src/engine/disclosure.ts";
import { valuation } from "../src/engine/stocks.ts";
const actual = (row, published = 14) => ({
  first: row[A.Count],
  last: row[A.Count + 1],
  published,
  result: earnings(row),
});
function close(b, first = 1, last = 13) {
  for (let week = first; week <= last; week++) closeBook(b, week);
  return b.quarters.at(-1);
}

test("閉鎖済み期末・CFO・実設備取得/売却を公表し、IPO当週増資・未公表差分を混ぜない", () => {
  const b = openBook(1000, 100, 0, 0, 900);
  post(b, A.Cash, A.Sales, 300);
  post(b, A.Plant, A.Cash, 200);
  post(b, A.Cash, A.Plant, 40);
  post(b, A.Disposal, A.Plant, 10);
  post(b, A.Depreciation, A.Plant, 20);
  post(b, A.Dividend, A.Cash, 5);
  b.internalDebt = 50; // included in A.Loan, not deducted again
  const row = close(b),
    closed = closedStatements(b, 13)[0];
  const snapshot = publicFinancialQuarter(b, actual(row));
  assert.ok(snapshot);
  assert.equal(snapshot.equipmentAcquired, 200);
  assert.equal(snapshot.equipmentSold, 40);
  assert.equal(snapshot.depreciation, 20);
  assert.equal(snapshot.dividend, 5);
  assert.equal(snapshot.debt, 100);
  assert.equal(snapshot.operatingCF, closed.operatingCF);
  assert.equal(snapshot.freeCashFlow, closed.operatingCF - 200);
  post(b, A.Cash, A.Capital, 500);
  post(b, A.Cash, A.Loan, 20);
  post(b, A.Cash, A.Sales, 100);
  assert.deepEqual(publicFinancialQuarter(b, actual(row)), snapshot);
  assert.equal(
    publicFinancialQuarter(b, { ...actual(row), published: 12 }),
    undefined,
  );
});

test("非現金再編と旧save欠測ではFCFを捏造せず、設備売却・取得を簿価増減から推定しない", () => {
  const b = openBook(1000, 0);
  post(b, A.Cash, A.Sales, 300);
  post(b, A.Plant, A.Cash, 100);
  post(b, A.Plant, A.Capital, 70);
  const row = close(b);
  const p = publicFinancialQuarter(b, actual(row));
  assert.equal(p.equipmentAcquired, 100);
  assert.equal(p.cashFlowUnknown, "非現金再編");
  assert.equal(p.freeCashFlow, undefined);
  const c = openBook(1000, 0);
  markNoncashReorganization(c);
  post(c, A.Inventory, A.Capital, 20);
  close(c);
  assert.equal(equipmentCashQuarter(c, 1, 13).unknown, "非現金再編");
  const legacy = openBook(1000, 0);
  delete legacy.equipmentCash;
  post(legacy, A.Plant, A.Cash, 100);
  const q = close(legacy);
  assert.equal(
    publicFinancialQuarter(legacy, actual(q)).cashFlowUnknown,
    "未観測",
  );
  assert.equal(
    publicFinancialQuarter(legacy, actual(q)).equipmentAcquired,
    undefined,
  );
  post(legacy, A.Plant, A.Cash, 50);
  const next = close(legacy, 14, 26);
  assert.equal(
    publicFinancialQuarter(legacy, actual(next, 27)).equipmentAcquired,
    50,
  );
});

function stock() {
  const x = {
    listed: true,
    price: 20,
    issued: 100,
    treasury: 10,
    lot: 100,
    report: { week: 104, sales: 400, annual: 200, equity: 1100, growth: 0 },
    payouts: [],
    outlook: {
      actuals: [],
      consensus: [],
      reviews: [],
      surprises: [],
      guidance: [],
    },
    publicFinancials: [],
  };
  for (let i = 0; i < 8; i++) {
    const first = i * 13 + 1,
      last = first + 12,
      published = last;
    const result = {
      sales: i < 4 ? 300 : 400,
      operating: i < 4 ? -10 : 100,
      net: i < 4 ? 0 : 50,
    };
    x.outlook.actuals.push({ first, last, published, result });
    x.publicFinancials.push({
      first,
      last,
      published,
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
test("連続52週と前年同52週、平均残高、負数・発行/分割・EV単位は公開値のみ", () => {
  const x = stock(),
    v = companyFinancialMetrics(x, 104);
  assert.deepEqual(v.period, { first: 53, last: 104 });
  assert.equal(v.annual.sales, 1600);
  assert.equal(v.margin, 25);
  assert.equal(v.roe, 20);
  assert.equal(v.roa, 10);
  assert.equal(v.equityRatio, 50);
  assert.ok(Math.abs(v.salesGrowth - 100 / 3) < 1e-10);
  assert.equal(v.operatingGrowth, null);
  assert.equal(v.netGrowth, null);
  assert.equal(v.dividendPayout, 20);
  assert.equal(v.marketCap, 1800);
  assert.equal(v.ebitda, 440);
  assert.equal(v.ev, 1600);
  assert.equal(v.evEbitda, 1600 / 440);
  assert.equal(v.cfo, 320);
  assert.equal(v.capex, 80);
  assert.equal(v.equipmentSold, 20);
  assert.equal(v.fcf, 240);
  const old = valuation(x, 104);
  const split = { ...x, issued: 200, treasury: 20, price: 10, lot: 50 };
  assert.equal(companyFinancialMetrics(split, 104).ev, v.ev);
  assert.deepEqual(valuation(split, 104).cap, old.cap);
  const negative = structuredClone(x);
  negative.publicFinancials.at(-1).cash = 3000;
  assert.equal(companyFinancialMetrics(negative, 104).ev, -800);
  assert.equal(companyFinancialMetrics(negative, 104).evEbitda, null);
  const zero = structuredClone(x);
  zero.outlook.actuals.slice(-4).forEach((r) => (r.result.operating = -10));
  assert.equal(companyFinancialMetrics(zero, 104).ebitda, 0);
  assert.equal(companyFinancialMetrics(zero, 104).evEbitda, null);
});

test("公開前や非上場、欠測期間・旧公開データで参照範囲を越えない", () => {
  const x = stock(),
    future = companyFinancialMetrics(x, 103);
  assert.equal(future.latest.last, 91);
  assert.equal(
    companyFinancialMetrics({ ...x, listed: false }, 104).annual,
    undefined,
  );
  assert.equal(
    companyFinancialMetrics({ ...x, listed: false }, 104).ev,
    undefined,
  );
  const legacy = structuredClone(x);
  delete legacy.publicFinancials;
  const l = companyFinancialMetrics(legacy, 104);
  assert.equal(l.margin, 25);
  assert.equal(l.roe, null);
  assert.equal(l.ev, undefined);
  assert.equal(l.fcf, undefined);
  const gap = structuredClone(x);
  gap.outlook.actuals.splice(5, 1);
  assert.equal(companyFinancialMetrics(gap, 104).annual, undefined);
  assert.equal(companyFinancialMetrics(gap, 104).margin, null);
  const missing = structuredClone(x);
  missing.publicFinancials.splice(5, 1);
  const m = companyFinancialMetrics(missing, 104);
  assert.equal(m.margin, 25);
  assert.equal(m.roe, null);
  assert.equal(m.cfo, undefined);
  assert.equal(m.ev, 1600);
  const fcfUnknown = structuredClone(x);
  delete fcfUnknown.publicFinancials[5].freeCashFlow;
  assert.equal(companyFinancialMetrics(fcfUnknown, 104).fcf, undefined);
  assert.equal(companyFinancialMetrics(fcfUnknown, 104).cfo, 320);
});

test("実IPOの公表は期末純資産・現金を保持し当週調達を含めない", () => {
  let g = world("公表財務", 7, "financial-ipo", { companies: 20 });
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  post(g.book, A.Cash, A.Sales, 500);
  for (let i = 0; i < 13; i++) advance(g);
  const s = closedStatements(g.book, 13)[0];
  const home = g.companies.length;
  assert.equal(g.economy.exchange[home].publicFinancials, undefined);
  const listed = apply(g, { type: "ipo", qty: 6 });
  const x = listed.economy.exchange[home],
    p = x.publicFinancials[0];
  assert.equal(p.cash, s.end[A.Cash]);
  assert.equal(p.published, 14);
  assert.ok(listed.cash > p.cash);
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(listed))).economy.exchange[home]
      .publicFinancials,
    x.publicFinancials,
  );
});
