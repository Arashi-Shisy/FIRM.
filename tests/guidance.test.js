import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { A, post, openBook } from "../src/engine/accounting.ts";
import { plannedGuidance } from "../src/engine/forecastDraft.ts";
import { publicStockSignal, investorProfile } from "../src/engine/investors.ts";
import { clearMarket } from "../src/engine/auction.ts";
import { matchStocks } from "../src/engine/stocks.ts";
import {
  recordPublicQuarter,
  estimateConsensus,
  reviewGuidance,
} from "../src/engine/stockOutlook.ts";

const input = { seed: 42, issuer: 0, analysts: 5 };
const result = (net) => ({ sales: 1000, operating: net + 20, net });
const actual = (last, net) => ({
  first: last - 12,
  last,
  published: last,
  result: result(net),
});
const guidance = (net) => ({
  type: "guidance",
  result: { ...result(net), sales: 4000 },
});

// Same holdings, demand, interest rate and investor profiles in each auction.
function fixture() {
  const investors = Array.from({ length: 320 }, (_, i) => ({
    budget: 10000,
    profile: investorProfile(42, i, "個人"),
  }));
  const x = {
    listed: true,
    price: 100,
    issued: 400,
    treasury: 0,
    funds: investors.map(() => 1),
    bars: [],
    payouts: [],
    report: { week: 13, sales: 1000, annual: 400, equity: 51200, growth: 0 },
    outlook: recordPublicQuarter(undefined, actual(13, 100), input),
  };
  return { exchange: [x], investors, capitalSeed: 42, demand: 100, rate: 20 };
}
function close(e, w) {
  const prices = [];
  const fills = clearMarket(e, w, new Set(), (_, price) => prices.push(price));
  assert.ok(fills > 0);
  return prices.at(-1);
}
test("同一注文環境で黒字の期待割れ、赤字縮小、黒字転換を比較。決算効果は公表週だけ", (t) => {
  function auction(expected, net) {
    const e = fixture(),
      x = e.exchange[0];
    x.outlook.consensus[0].quarter.range.median = result(expected);
    x.outlook = recordPublicQuarter(x.outlook, actual(26, net), input);
    assert.equal(publicStockSignal(x, 27).news, 0);
    assert.equal(x.outlook.surprises.length, 1);
    return close(e, 26);
  }
  const beat = auction(40, 100),
    miss = auction(250, 100),
    loss = auction(-200, -50),
    worse = auction(-20, -50),
    turn = auction(-200, 50);
  t.diagnostic(JSON.stringify({ beat, miss, loss, worse, turn }));
  assert.ok(
    beat > 100 && miss < 100 && loss > 100 && worse < 100 && turn > loss,
    JSON.stringify({ beat, miss, loss, worse, turn }),
  );
});
test("会社予想の上下修正と信頼度が約定に反映される。同週の再公表は1件", (t) => {
  function auction(net, score) {
    const economy = fixture(),
      x = economy.exchange[0];
    x.outlook.reviews.push({ week: 13, score });
    const g = { week: 14, companies: [], economy: { ...economy, firms: [] } };
    const before = structuredClone(g);
    const initial = apply(g, guidance(400));
    const next = apply(initial, guidance(net));
    assert.deepEqual(g, before);
    const y = next.economy.exchange[0];
    assert.equal(y.price, 100);
    assert.equal(y.outlook.guidance.length, 1);
    assert.equal(y.outlook.consensus.length, 2);
    const signal = publicStockSignal(y, 14);
    assert.equal(publicStockSignal(y, 15).news, 0);
    return { price: close(next.economy, 14), fair: signal.fair };
  }
  const up = auction(1800, 95),
    down = auction(-1000, 95),
    weak = auction(1800, 5);
  t.diagnostic(JSON.stringify({ up, down, weak }));
  assert.ok(
    up.price > 100 &&
      down.price < 100 &&
      up.fair > weak.fair &&
      up.price > weak.price,
    JSON.stringify({ up, down, weak }),
  );
});
test("非公開試算と掛決済は市場・純利益に影響せず、上場時公表は元状態を変更しない", () => {
  let g = world("試算", 7, "test", { companies: 20 });
  assert.throws(() => apply(g, guidance(0)), /上場/);
  for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0, 0, 0, 500);
  post(g.book, A.Cash, A.Sales, 500);
  for (let i = 0; i < 13; i++) advance(g);
  const before = structuredClone(g);
  const draft = plannedGuidance(g, 1);
  assert.deepEqual(g, before);
  const cash = structuredClone(g);
  post(cash.book, A.Cash, A.Receivable, 200);
  assert.deepEqual(plannedGuidance(cash, 1), draft);
  const submitted = apply(g, {
    type: "ipo",
    qty: 6,
    guidance: guidance(-300).result,
  });
  const x = submitted.economy.exchange.at(-1);
  assert.equal(x.outlook.guidance[0].result.net, -300);
  assert.equal(x.outlook.actuals[0].published, 14);
  assert.equal(x.outlook.consensus.length, 1);
  assert.throws(() =>
    apply(submitted, { type: "guidance", result: { ...result(0), sales: -1 } }),
  );
  assert.deepEqual(g, before);
  const same = structuredClone(submitted);
  plannedGuidance(submitted, 1).expected.net = 999999;
  advance(same);
  advance(submitted);
  assert.deepEqual(same.economy.exchange, submitted.economy.exchange);
});
test("NPC年度更新と精度評価、旧セーブ移行、IRの再評価と約定の重複防止", () => {
  const g = world("期末", 42, "test", { companies: 20 });
  for (let i = 0; i < 53; i++) advance(g);
  const id = g.economy.exchange.findIndex(
    (x) => x.outlook?.reviews.length && x.outlook.guidance.at(-1).first === 53,
  );
  assert.ok(id >= 0);
  const x = g.economy.exchange[id];
  assert.equal(x.outlook.reviews[0].week, 52);
  const old = structuredClone(g);
  delete old.economy.exchange[id].outlook;
  const loaded = restore(JSON.parse(JSON.stringify(old)));
  assert.equal(loaded.economy.exchange[id].outlook, undefined);
  x.ir = { week: g.week, message: "新製品・商品 発売", impact: 2, clarity: 1 };
  const price = x.price;
  const oldSnapshot = x.outlook.consensus.at(-1);
  const frozen = structuredClone(g);
  frozen.economy.investors.forEach((v) => delete v.profile);
  matchStocks(frozen, g.week);
  assert.equal(frozen.economy.exchange[id].price, price);
  matchStocks(g, g.week);
  assert.deepEqual(x.irWeeks.slice(-1), [g.week]);
  assert.notDeepEqual(
    x.outlook.consensus.at(-1).forward.range,
    oldSnapshot.forward.range,
  );
  const after = structuredClone(x);
  matchStocks(g, g.week);
  assert.deepEqual(x, after);
});
test("期末当週の修正は直前修正として評価し、決算前の市場期待を置き換えない", () => {
  const rows = [
    { first: 1, last: 52, published: 1, result: result(900) },
    { first: 1, last: 52, published: 52, result: result(50) },
  ];
  const review = reviewGuidance(result(50), rows[0], rows);
  assert.equal(review.lateRevision, 15);
  const actuals = [actual(13, 100), actual(26, 100), actual(39, 100)];
  const snapshot = estimateConsensus({
    ...input,
    week: 52,
    beforeClose: true,
    actuals,
    guidance: rows,
  });
  assert.equal(snapshot.quarter.last, 52);
  let o;
  for (const row of actuals) o = recordPublicQuarter(o, row, input);
  o.consensus.push(snapshot);
  const closed = recordPublicQuarter(o, actual(52, 50), input);
  assert.equal(closed.surprises.at(-1).expectedWeek, 39);
  assert.equal(closed.consensus.at(-1).fiscal.first, 53);
});

test("販売枠と原価・税額から試算し、経営権限のない会社では公表できない", () => {
  const g = world("計画", 42, "test", { companies: 20 });
  g.book = openBook(1000, 0);
  g.debt = 0;
  g.items[0] = { ...g.items[0], price: 100, cost: 40 };
  const plan = {
    planned: new Map([[0, 10]]),
    shops: new Map(),
    maintenance: 10,
  };
  // 10 × 100 × 60% × 25% = 150, operating 150 × 60% − 10 = 80, net 64.
  assert.deepEqual(plannedGuidance(g, 1, plan, []).expected, {
    sales: 7800,
    operating: 4160,
    net: 3328,
  });
  g.group = { focus: 0 };
  assert.throws(() => apply(g, guidance(300)), /権限/);
});
test("IR説明力は予想幅に作用し、同一情報の反復では上積みしない", () => {
  const e = fixture(),
    x = e.exchange[0],
    g = { week: 14, companies: [], economy: { ...e, firms: [] } };
  const run = (clarity) => {
    const input = structuredClone(g);
    input.economy.exchange[0].ir = {
      week: 14,
      impact: 3,
      clarity,
      message: "四半期決算・純利益 100万円",
    };
    return apply(input, guidance(400));
  };
  const width = (g) => {
    const r = g.economy.exchange[0].outlook.consensus.at(-1).forward.range;
    return r.high.net - r.low.net;
  };
  const clear = run(1);
  assert.ok(width(clear) < width(run(0)));
  assert.deepEqual(apply(clear, guidance(400)), clear);
  assert.equal(clear.economy.exchange[0].price, x.price);
});

test("利益がゼロ付近の中央値・予想幅もJSON復元で符号が変化しない", () => {
  for (let seed = 0; seed < 32; seed++) {
    const snapshot = estimateConsensus({
      ...input,
      analysts: 8,
      seed,
      week: 13,
      actuals: [
        { ...actual(13, 0), result: { sales: 20, operating: 0, net: 0 } },
      ],
    });
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
  }
});
