import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateScenario,
  evaluateCompanyScenarios,
  companyScenarioDefaults,
} from "../src/engine/companyScenarios.ts";
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const median = (sales, operating, net) => ({
  median: { sales, operating, net },
  low: { sales, operating, net },
  high: { sales, operating, net },
});
function stock({ forecast = 220, price = 10, net = 50 } = {}) {
  const x = {
    listed: true,
    price,
    issued: 100,
    treasury: 0,
    lot: 100,
    events: [],
    outlook: {
      actuals: [],
      consensus:
        forecast == null
          ? []
          : [
              {
                week: 104,
                forward: {
                  first: 105,
                  last: 156,
                  range: median(2000, 400, forecast),
                },
              },
            ],
    },
    publicSegments: [
      {
        first: 92,
        last: 104,
        published: 104,
        sales: 100,
        lines: [{ category: "A", field: "家電", wholesaleOwn: 100 }],
      },
    ],
    publicFinancials: [],
  };
  for (let i = 0; i < 8; i++) {
    const first = i * 13 + 1,
      last = first + 12;
    const result = { sales: 400, operating: 100, net };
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
const basis = {
  value: 100,
  label: "基準",
  initialGrowth: 0.01,
  growthSource: "仮定",
};
const assumptions = {
  initialGrowth: 0.01,
  permanentGrowth: 0.01,
  discountRate: 0.1,
  exitPer: 10,
};
test("利益の1年目とFCFの0年目の差、5年割引・終価の手計算、円株価・乖離", () => {
  const p = evaluateScenario("profit", basis, assumptions, 10000, 1000);
  assert.equal(p.years[0].amount, 100);
  assert.equal(p.years[0].appliedGrowth, undefined);
  approx(p.years[4].amount, 100 * 1.01 ** 4);
  approx(p.terminalValue, 100 * 1.01 ** 4 * 10);
  approx(p.equity, (100 * 1.01 ** 4 * 10) / 1.1 ** 5);
  assert.equal(p.presentFlows, undefined);
  approx(p.sharePriceYen, p.equity);
  approx(p.difference, (p.equity - 1000) / 10);
  const f = evaluateScenario("fcf", basis, assumptions, 10000, 1000);
  approx(f.years[0].amount, 101);
  const flows = Array.from(
    { length: 5 },
    (_, i) => (100 * 1.01 ** (i + 1)) / 1.1 ** (i + 1),
  ).reduce((n, v) => n + v, 0);
  const terminal = (100 * 1.01 ** 6) / (0.1 - 0.01);
  approx(f.presentFlows, flows);
  approx(f.terminalValue, terminal);
  approx(f.presentTerminal, terminal / 1.1 ** 5);
  approx(f.equity, flows + terminal / 1.1 ** 5);
  const convergence = evaluateScenario(
    "fcf",
    basis,
    { ...assumptions, initialGrowth: 0.2, permanentGrowth: 0 },
    10000,
    1000,
  );
  assert.deepEqual(
    convergence.years.map((y) => Math.round(y.growth * 100)),
    [20, 15, 10, 5, 0],
  );
});
test("公表予想/FCFの成長基準、3ケース・年金利、負債を再控除しない、編集とリセット", () => {
  const xs = [stock(), stock({ price: 5 }), stock(), stock({ price: 20 })],
    before = JSON.stringify(xs);
  const r = evaluateCompanyScenarios(xs, 0, 104, 20);
  assert.equal(JSON.stringify(xs), before);
  assert.equal(r.profit.value, 220);
  assert.equal(r.profit.published, 104);
  assert.equal(r.profit.exitPeerScope, "同業界・同業態");
  assert.equal(r.fcfComponents.cfo - r.fcfComponents.capex, r.fcf.value);
  assert.match(r.profit.label, /公表予想/);
  approx(r.profit.initialGrowth, 0.1);
  assert.equal(r.fcf.value, 240);
  assert.equal(r.fcf.initialGrowth, 0);
  const bank = (1 + 20 / 10000) ** 52 - 1;
  approx(r.annualRate, bank);
  for (const [k, s] of [
    ["strong", 0.03],
    ["standard", 0.05],
    ["weak", 0.08],
  ])
    approx(r.defaults.profit[k].discountRate, bank + s);
  approx(r.defaults.profit.strong.initialGrowth, 0.15);
  approx(r.defaults.profit.weak.initialGrowth, 0.05);
  assert.ok(r.results.profit.strong.equity > r.results.profit.standard.equity);
  assert.ok(r.results.fcf.standard.equity > r.results.fcf.weak.equity);
  const manual = evaluateCompanyScenarios(xs, 0, 104, 20, {
    profit: {
      standard: {
        exitPer: 10,
        initialGrowth: 0,
        discountRate: 0.2,
        permanentGrowth: 0,
      },
    },
  });
  assert.notEqual(
    manual.results.profit.standard.equity,
    r.results.profit.standard.equity,
  );
  assert.deepEqual(evaluateCompanyScenarios(xs, 0, 104, 20), r);
  const debt = JSON.parse(JSON.stringify(xs));
  debt[0].publicFinancials.at(-1).debt = 10000;
  assert.equal(
    evaluateCompanyScenarios(debt, 0, 104, 20).results.fcf.standard.equity,
    r.results.fcf.standard.equity,
  );
});
test("赤字予想の実績置換禁止、予想なし実績fallback、欠測時の仮定・手動PER・旧保存", () => {
  const peers = [stock(), stock(), stock()];
  const bad = evaluateCompanyScenarios(
    [stock({ forecast: -10 }), ...peers],
    0,
    104,
    20,
  );
  assert.match(bad.profit.reason, /置換/);
  assert.equal(bad.results.profit.standard.equity, undefined);
  const noForecast = evaluateCompanyScenarios(
    [stock({ forecast: null }), ...peers],
    0,
    104,
    20,
  );
  assert.match(noForecast.profit.label, /代替/);
  assert.equal(noForecast.profit.value, 200);
  assert.ok(noForecast.results.profit.standard.equity > 0);
  const legacy = stock({ forecast: null });
  legacy.publicFinancials = undefined;
  const missing = evaluateCompanyScenarios([legacy, ...peers], 0, 104, 20);
  assert.ok(missing.results.profit.standard.equity > 0);
  assert.match(missing.results.fcf.standard.reason, /未観測/);
  const missingPrior = stock();
  missingPrior.publicFinancials.splice(0, 4);
  const d = companyScenarioDefaults([missingPrior, ...peers], 0, 104, 20);
  assert.equal(d.fcf.value, 240);
  assert.equal(d.fcf.initialGrowth, 0.01);
  assert.match(d.fcf.growthSource, /仮定/);
  const insufficient = evaluateCompanyScenarios([stock()], 0, 104, 20);
  assert.match(insufficient.results.profit.standard.reason, /手動設定/);
  const manual = evaluateCompanyScenarios([stock()], 0, 104, 20, {
    profit: { standard: { exitPer: 7 } },
  });
  assert.ok(manual.results.profit.standard.equity > 0);
  const noncash = stock();
  delete noncash.publicFinancials.at(-1).freeCashFlow;
  noncash.publicFinancials.at(-1).cashFlowUnknown = "非現金再編";
  assert.match(
    evaluateCompanyScenarios([noncash, ...peers], 0, 104, 20).results.fcf
      .standard.reason,
    /再編/,
  );
});
test("非法定値・永久成長/割引・非有限・分母を拒否し、負の基準から株価を作らない", () => {
  for (const a of [
    { ...assumptions, initialGrowth: Infinity },
    { ...assumptions, initialGrowth: 0.21 },
    { ...assumptions, permanentGrowth: -0.01 },
    { ...assumptions, permanentGrowth: 0.03 },
    { ...assumptions, discountRate: 0.01 },
    { ...assumptions, discountRate: 0 },
    { ...assumptions, discountRate: Infinity },
    { ...assumptions, exitPer: -1 },
  ])
    assert.ok(evaluateScenario("profit", basis, a, 10000, 1000).reason);
  assert.ok(evaluateScenario("fcf", basis, assumptions, 0, 1000).reason);
  assert.ok(
    evaluateScenario("fcf", { ...basis, value: -1 }, assumptions, 10000, 1000)
      .reason,
  );
  assert.ok(
    evaluateScenario(
      "fcf",
      basis,
      { ...assumptions, discountRate: 0.005 },
      10000,
      1000,
    ).reason,
  );
  assert.ok(
    evaluateScenario(
      "profit",
      basis,
      { ...assumptions, exitPer: Number.MAX_VALUE },
      10000,
      1000,
    ).reason,
  );
});
