import test from "node:test";
import assert from "node:assert/strict";
import {
  historyBounds,
  historySpan,
  historyWindow,
  historyGroups,
  periodStart,
  PLAYER_BOOK_WEEKS,
} from "../src/engine/history.ts";
import {
  A,
  openBook,
  closeBook,
  closedStatements,
  post,
  statements,
} from "../src/engine/accounting.ts";
import { marketHistory } from "../src/engine/exchange.ts";
import {
  migratePublicityHistory,
  publicityHistory,
} from "../src/engine/publicity.ts";
import { longCandles } from "../src/engine/stocks.ts";

test("長期表示の期間移動・集計粒度は保存済みの範囲から決まり、欠損週を追加しない", () => {
  const current = historyBounds(52, 1, 520);
  assert.deepEqual(current, { from: 469, to: 520, earliestEnd: 52 });
  assert.equal(historySpan(52, current, 417), 1);
  const past = historyBounds(52, 1, 520, 200);
  assert.deepEqual(past, { from: 149, to: 200, earliestEnd: 52 });
  assert.equal(historySpan(52, past, 417), 13);
  assert.equal(historySpan(520, historyBounds(520, 1, 520), 417), 52);
  assert.equal(historyBounds(52, 1, 520, 10).to, 10);
  assert.deepEqual(
    historyWindow([1, 150, 160, 210], (v) => v, past),
    [150, 160],
  );
  assert.deepEqual(
    historyGroups([1, 13, 53, 65], (v) => v, 52),
    [
      [1, 13],
      [53, 65],
    ],
  );
  assert.equal(periodStart(0, 13), -12);
});

test("自社週次は260週まで保持し、年度フローと期末残高は旧104週モデルと一致", () => {
  const player = openBook(1000, 0),
    other = openBook(1000, 0);
  for (let w = 1; w <= 572; w++)
    for (const [b, limit] of [
      [player, PLAYER_BOOK_WEEKS],
      [other, undefined],
    ]) {
      post(b, A.Cash, A.Sales, 10);
      closeBook(b, w, limit);
    }
  assert.equal(player.weeks.length, 260);
  assert.equal(other.weeks.length, 104);
  assert.deepEqual(player.quarters, other.quarters);
  const annual = statements(player, 52);
  assert.deepEqual(annual, statements(other, 52));
  assert.equal(annual.length, 11);
  assert.equal(annual[0].sales, 520);
  assert.equal(annual.at(-1).first, 1);
  assert.equal(
    annual.reduce((n, r) => n + r.sales, 0),
    5720,
  );
  for (const r of annual)
    assert.equal(
      r.start[A.Cash] + r.operatingCF + r.investingCF + r.financingCF,
      r.end[A.Cash],
    );
});

test("市場の年度価格は期末値、需給は記録された四半期の合計。未記録期は捏造しない", () => {
  const m = {
    history: [6, 8],
    quantities: [
      [51, 3, 1],
      [52, 4, 3],
    ],
    closes: [
      [13, 5],
      [52, 8],
      [65, 7],
    ],
    quarterVolumes: [
      [13, 30, 20],
      [52, 40, 35],
      [65, 22, 18],
    ],
  };
  assert.deepEqual(marketHistory(m, 0, 1, 52), [
    { week: 51, value: 6 },
    { week: 52, value: 8 },
  ]);
  assert.deepEqual(marketHistory(m, 0, 52, 65), [
    { week: 52, value: 8 },
    { week: 65, value: 7 },
  ]);
  assert.deepEqual(marketHistory(m, 1, 52, 65), [
    { week: 52, value: 70 },
    { week: 65, value: 22 },
  ]);
  assert.deepEqual(marketHistory(m, 2, 52, 65), [
    { week: 52, value: 55 },
    { week: 65, value: 18 },
  ]);
  assert.deepEqual(marketHistory(undefined, 0, 52, 65), []);
});

test("旧広報履歴は実在週のみ移行、期間費用・売上と期末の知名度・ブランドを保持", () => {
  const pr = {
    fame: 40,
    history: [
      [51, 2, 20, 30, 8],
      [52, 3, 24, 32, 9],
      [54, 4, 27, 33, 12],
    ],
  };
  migratePublicityHistory(pr);
  const before = structuredClone(pr);
  migratePublicityHistory(pr);
  assert.deepEqual(pr, before);
  assert.deepEqual(publicityHistory(pr, 13), [
    { first: 51, last: 52, weeks: 2, spent: 5, fame: 24, brand: 32, sales: 17 },
    { first: 54, last: 54, weeks: 1, spent: 4, fame: 27, brand: 33, sales: 12 },
  ]);
  assert.deepEqual(publicityHistory(pr, 52), publicityHistory(pr, 13));
  assert.equal(publicityHistory({ fame: 0 }, 13).length, 0);
});

test("株価の年足は四半期アーカイブと現存週足を二重計上せずに集約", () => {
  const x = {
    archive: [{ week: 13, open: 10, high: 14, low: 9, close: 12, volume: 5 }],
    bars: [
      { week: 14, open: 12, high: 15, low: 11, close: 14, volume: 4 },
      { week: 53, open: 14, high: 16, low: 12, close: 15, volume: 3 },
    ],
  };
  assert.deepEqual(longCandles(x, 52), [
    { week: 14, open: 10, high: 15, low: 9, close: 14, volume: 9 },
    { week: 53, open: 14, high: 16, low: 12, close: 15, volume: 3 },
  ]);
});

test("未決算週の取引を混ぜず、同じ四半期の決算済み週は保持する", () => {
  const b = openBook(100, 0);
  post(b, A.Cash, A.Sales, 20);
  closeBook(b, 1, PLAYER_BOOK_WEEKS);
  const before = closedStatements(b, 13);
  post(b, A.Cash, A.Sales, 99);
  const open = structuredClone(b);
  assert.deepEqual(closedStatements(b, 13), before);
  assert.deepEqual(b, open);
  assert.equal(statements(b, 13, 2)[0].sales, 119);
});
