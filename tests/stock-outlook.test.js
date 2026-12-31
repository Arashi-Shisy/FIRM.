import test from "node:test";
import assert from "node:assert/strict";
import {
  actualPeriod,
  emptyOutlook,
  estimateConsensus,
  fiscalPeriod,
  guidanceAt,
  predictedValuation,
  recordGuidance,
  recordPublicQuarter,
  reviewGuidance,
  surpriseFor,
  validGuidance,
} from "../src/engine/stockOutlook.ts";
import { privateGuidanceDraft } from "../src/engine/forecastDraft.ts";
import { A, openBook, post } from "../src/engine/accounting.ts";
import { world, advance, restore } from "../src/engine/index.ts";

const actual = (first, last, sales = 1000, net = 100, published = last) => ({
  first,
  last,
  published,
  result: { sales, operating: net + 50, net },
});
const input = { seed: 42, issuer: 1, analysts: 5 };

test("実際の設立週から通期対象期間を取得し、未公表・欠損の実績を補完しない", () => {
  assert.deepEqual(fiscalPeriod(53, 53), { first: 53, last: 104 });
  assert.deepEqual(fiscalPeriod(61, 61), { first: 61, last: 104 });
  assert.deepEqual(fiscalPeriod(105, 61), { first: 105, last: 156 });
  const quarters = [
    actual(1, 13),
    actual(14, 26),
    actual(27, 39),
    actual(40, 52),
  ];
  assert.equal(actualPeriod(quarters, { first: 1, last: 52 }, 51), undefined);
  assert.deepEqual(actualPeriod(quarters, { first: 1, last: 52 }, 52), {
    sales: 4000,
    operating: 600,
    net: 400,
  });
  assert.equal(
    actualPeriod(quarters.slice(1), { first: 1, last: 52 }, 52),
    undefined,
  );
});

test("市場予想は公表済み実績だけで再現され、予想期間・レンジ・符号を保持する", () => {
  const rows = [actual(1, 13), actual(14, 26, 1200, -40)];
  const original = estimateConsensus({ ...input, week: 26, actuals: rows });
  assert.ok(original);
  assert.deepEqual(
    estimateConsensus({
      ...input,
      week: 26,
      actuals: [...rows, actual(27, 39, 100000, 90000)],
    }),
    original,
  );
  assert.deepEqual(
    estimateConsensus({ ...input, week: 26, actuals: rows }),
    original,
  );
  assert.deepEqual(
    [
      original.quarter.first,
      original.quarter.last,
      original.forward.first,
      original.forward.last,
    ],
    [27, 39, 27, 78],
  );
  assert.equal(original.fiscal.last, 52);
  for (const r of [
    original.quarter.range,
    original.fiscal.range,
    original.forward.range,
  ])
    for (const k of ["sales", "operating", "net"])
      assert.ok(r.low[k] <= r.median[k] && r.median[k] <= r.high[k]);
  assert.equal(
    estimateConsensus({ ...input, week: 26, actuals: [] }),
    undefined,
  );
  assert.equal(
    estimateConsensus({ ...input, week: 26, actuals: rows.slice(1) }).fiscal,
    undefined,
  );
  assert.notDeepEqual(
    estimateConsensus({ ...input, issuer: 2, week: 26, actuals: rows }),
    original,
  );
  assert.deepEqual(
    estimateConsensus({
      ...input,
      week: 52,
      actuals: [...rows, actual(27, 39), actual(40, 52)],
    }).fiscal.first,
    53,
  );
});

test("会社予想は適用年度・公表日で選別し、信頼度と期末の評価を計算", () => {
  const base = emptyOutlook();
  const first = {
    first: 1,
    last: 52,
    published: 1,
    result: { sales: 5000, operating: 300, net: -100 },
  };
  const later = {
    ...first,
    published: 50,
    result: { sales: 4000, operating: 150, net: -300 },
  };
  const state = recordGuidance(recordGuidance(base, first), later);
  assert.equal(base.guidance.length, 0);
  assert.equal(
    guidanceAt(state.guidance, { first: 1, last: 52 }, 49).result.net,
    -100,
  );
  assert.equal(
    guidanceAt(state.guidance, { first: 1, last: 52 }, 50).result.net,
    -300,
  );
  assert.equal(
    guidanceAt(state.guidance, { first: 53, last: 104 }, 52),
    undefined,
  );
  assert.equal(
    validGuidance({ ...first, result: { ...first.result, sales: -1 } }),
    false,
  );
  assert.equal(recordGuidance(state, { ...later }).guidance.length, 2);
  const review = reviewGuidance(
    later.result,
    { first: 1, last: 52 },
    state.guidance,
    50,
  );
  assert.equal(review.accuracy, 100);
  assert.ok(review.lateRevision > 0 && review.score > 50);
  const early = reviewGuidance(
    later.result,
    { first: 1, last: 52 },
    [first, { ...later, published: 30 }],
    50,
  );
  assert.equal(early.lateRevision, 0);
  assert.ok(early.score > review.score);
  assert.equal(
    reviewGuidance(later.result, { first: 1, last: 52 }, [], 50),
    undefined,
  );
  const privateRows = [actual(1, 13)];
  const low = estimateConsensus({
    ...input,
    week: 13,
    actuals: privateRows,
    guidance: [first],
    trust: 10,
  });
  const high = estimateConsensus({
    ...input,
    week: 13,
    actuals: privateRows,
    guidance: [first],
    trust: 90,
  });
  assert.ok(high.fiscal.range.median.net < low.fiscal.range.median.net);
});

test("サプライズは公表前の同一四半期予想のみ。黒字の期待外れと赤字改善を区別する", () => {
  const forecast = estimateConsensus({
    ...input,
    week: 13,
    actuals: [actual(1, 13)],
  });
  const projected = {
    ...forecast,
    quarter: {
      ...forecast.quarter,
      range: {
        ...forecast.quarter.range,
        median: { sales: 1000, operating: 150, net: 100 },
      },
    },
  };
  let r = surpriseFor(actual(14, 26, 1000, 80), [
    projected,
    { ...projected, week: 26 },
  ]);
  assert.ok(r.signal < 0 && r.expectedWeek === 13);
  const red = {
    ...projected,
    quarter: {
      ...projected.quarter,
      range: {
        ...projected.quarter.range,
        median: { sales: 1000, operating: -100, net: -200 },
      },
    },
  };
  r = surpriseFor(actual(14, 26, 1000, -100), [red]);
  assert.ok(r.signal > 0);
  assert.equal(surpriseFor(actual(27, 39), [projected]), undefined);
  assert.equal(
    surpriseFor(actual(14, 26), [{ ...projected, week: 26 }]),
    undefined,
  );
});

test("決算記録は一度だけ追加し、予想EPS・PERは今後52週の純利益と実流通単位で算出", () => {
  const state = recordPublicQuarter(undefined, actual(1, 13), input);
  const next = recordPublicQuarter(state, actual(14, 26), input);
  assert.equal(state.actuals.length, 1);
  assert.equal(next.actuals.length, 2);
  assert.equal(next.consensus.length, 2);
  assert.equal(next.surprises.length, 1);
  assert.strictEqual(recordPublicQuarter(next, actual(14, 26), input), next);
  const s = next.consensus.at(-1);
  const v = predictedValuation(200, 10, s);
  assert.equal(v.eps, s.forward.range.median.net / 10);
  assert.equal(v.per, 200 / v.eps);
  assert.deepEqual(predictedValuation(200, 10, undefined), {
    eps: null,
    per: null,
  });
  const red = {
    ...s,
    forward: {
      ...s.forward,
      range: {
        ...s.forward.range,
        median: { ...s.forward.range.median, net: -5 },
      },
    },
  };
  assert.equal(predictedValuation(200, 10, red).per, null);
});

test("社内通期試算は自社の確定週次と設立週に限定、絶対に公表を書き換えない", () => {
  const b = openBook(1000, 0);
  const row = Array(A.Count + 2).fill(0);
  row[A.Sales] = -100;
  row[A.Cost] = 20;
  row[A.Count] = 61;
  row[A.Count + 1] = 61;
  b.weeks.push(row);
  post(b, A.Wages, A.Cash, 5);
  const before = structuredClone(b);
  const r = privateGuidanceDraft(b, 62, 61);
  assert.deepEqual(
    [r.first, r.last, r.remaining, r.sampleWeeks],
    [61, 104, 43, 1],
  );
  assert.equal(r.actual.sales, 100);
  assert.equal(r.expected.sales, 4400);
  assert.deepEqual(b, before);
  assert.equal(privateGuidanceDraft(undefined, 53, 53).expected, undefined);
});

test("実世界の正の決算週で公表実績とコンセンサスを保存し、非上場・旧セーブは捏造しない", () => {
  const g = world("予想試験", 42, "test", { companies: 20 });
  assert.ok(g.economy.exchange.every((x) => !x.outlook));
  for (let i = 0; i < 13; i++) advance(g);
  const x = g.economy.exchange.find((x) => x.outlook?.actuals.length);
  assert.ok(x?.listed);
  assert.equal(x.outlook.actuals.at(-1).published, 13);
  assert.equal(x.outlook.consensus.at(-1).quarter.last, 26);
  assert.equal(g.economy.exchange.at(-1).outlook, undefined);
  const copy = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(copy.economy.exchange, g.economy.exchange);
  advance(copy);
  advance(g);
  assert.deepEqual(copy.economy.exchange, g.economy.exchange);
});
