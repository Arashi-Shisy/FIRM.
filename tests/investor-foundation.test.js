import test from "node:test";
import assert from "node:assert/strict";
import {
  investorCounts,
  investorProfile,
  prepareInvestorUniverse,
  installInvestorUniverse,
  publicStockSignal,
  investorMarket,
  investorCandidates,
  investorIntents,
  investorScore,
} from "../src/engine/investors.ts";
import {
  votingRatio,
  equityRelationship,
  ownershipGraph,
  ultimateParent,
  subsidiaries,
  controlledChainStake,
  wouldCreateOwnershipCycle,
} from "../src/engine/ownership.ts";
import { allocateStockCapacity } from "../src/engine/stockAllocation.ts";
import { world, restore } from "../src/engine/index.ts";

const sum = (a) => a.reduce((n, v) => n + v, 0);
function stock(listed = true, price = 100) {
  return {
    listed,
    price,
    issued: 100,
    treasury: 0,
    founder: listed ? 40 : 100,
    founderCash: 0,
    funds: listed ? [20, 20, 20] : [0, 0, 0],
    holders: {},
    bars: [],
    events: [],
    payouts: [],
  };
}
function opening() {
  return {
    seed: 42,
    companies: Array(500).fill({}),
    worldSize: 500,
    people: [],
    economy: {
      firms: [],
      investors: ["暁投資", "青空ファンド", "西都資産運用"].map((name) => ({
        name,
        budget: 30000,
        shares: 0,
      })),
      exchange: [
        ...Array.from({ length: 500 }, (_, i) => stock(i < 55, 50 + i)),
        stock(false),
      ],
    },
  };
}
test("標準世界で機関20・個人300、全投資家に個別戦略と資金、公開済み流通株だけ70:30で初期配分", () => {
  assert.deepEqual(investorCounts(500), { institutional: 20, individual: 300 });
  const g = opening(),
    before = structuredClone(g),
    a = prepareInvestorUniverse(g, "seed");
  assert.equal(a.investors.length, 320);
  assert.equal(a.investors.filter((v) => v.profile.kind === "機関").length, 20);
  assert.equal(
    a.investors.filter((v) => v.profile.kind === "個人").length,
    300,
  );
  assert.equal(new Set(a.investors.map((v) => v.name)).size, 320);
  assert.equal(new Set(a.investors.map((v) => v.profile.style)).size, 5);
  assert.ok(
    a.investors.every((v) => Number.isSafeInteger(v.budget) && v.budget > 0),
  );
  assert.equal(a.cashDelta, sum(a.investors.map((v) => v.budget)) - 90000);
  for (const [i, row] of a.funds.entries()) {
    assert.equal(row.length, 320);
    assert.equal(sum(row), sum(g.economy.exchange[i].funds));
    if (i < 55) {
      assert.equal(sum(row.slice(0, 20)), 42);
      assert.equal(sum(row.slice(20)), 18);
    } else assert.ok(row.every((q) => q === 0));
  }
  assert.deepEqual(g, before);
  assert.deepEqual(prepareInvestorUniverse(g, "seed"), a);
  assert.equal(installInvestorUniverse(g, "seed"), a.cashDelta);
  assert.equal(installInvestorUniverse(g, "restore"), 0);
  assert.deepEqual(g.economy.investors, a.investors);
  assert.deepEqual(
    g.economy.exchange.map((x) => x.funds),
    a.funds,
  );
});
test("既存セーブでは既存資金・保有株・会社所有・発行株・履歴を保存し、外部投資家資金だけ一度追加", () => {
  const g = opening();
  g.economy.exchange[0].bars.push({
    week: 1,
    open: 50,
    high: 50,
    low: 50,
    close: 50,
    volume: 1,
  });
  g.economy.exchange[0].funds = [1, 2, 57];
  const b = structuredClone(g);
  assert.throws(() => prepareInvestorUniverse(g, "seed"), /既存/);
  const delta = installInvestorUniverse(g, "restore");
  assert.ok(delta > 0);
  for (const [i, x] of g.economy.exchange.entries()) {
    assert.deepEqual(x.funds.slice(0, 3), b.economy.exchange[i].funds);
    assert.ok(x.funds.slice(3).every((q) => q === 0));
    assert.deepEqual(
      { ...x, funds: b.economy.exchange[i].funds },
      b.economy.exchange[i],
    );
  }
  assert.deepEqual(
    g.economy.investors.slice(0, 3).map(({ profile, ...v }) => v),
    b.economy.investors,
  );
  g.companies.push({});
  assert.equal(installInvestorUniverse(g, "restore"), 0);
  assert.equal(g.economy.investors.length, 320);
  assert.equal(g.seed, b.seed);
});
test("公開情報のみで戦略ごとの差を出し、非上場・停止銘柄・資金不足・空売りを除外", () => {
  const g = opening();
  installInvestorUniverse(g, "seed");
  const stocks = g.economy.exchange;
  for (let i = 0; i < 55; i++) {
    const x = stocks[i];
    x.report = {
      week: 13,
      equity: 100 * x.price,
      annual: (i % 2 === 0 ? 20 : -10) * x.price,
      sales: 3000,
      growth: i % 2 === 0 ? 0.3 : -0.2,
    };
    x.bars.push({
      week: 9,
      open: x.price / 1.1,
      high: x.price / 1.1,
      low: x.price / 1.1,
      close: x.price / 1.1,
      volume: 1,
    });
    if (i % 3 === 0) x.payouts.push({ week: 13, per: x.price * 0.05 });
  }
  const signal = publicStockSignal(stocks[0], 13);
  assert.equal(signal.announced, true);
  assert.equal(publicStockSignal(stocks[0], 12).announced, false);
  assert.equal(publicStockSignal(stocks[55], 13), undefined);
  const p = investorProfile(42, 0, "機関");
  const growthBias = {
    ...signal,
    value: 0,
    growth: 0.5,
    yield: 0,
    momentum: 0,
    risk: 0,
  };
  const incomeBias = {
    ...signal,
    value: 0,
    growth: 0,
    yield: 0.15,
    momentum: 0,
    risk: 0,
  };
  assert.ok(
    investorScore({ ...p, style: "成長" }, growthBias) >
      investorScore({ ...p, style: "配当" }, growthBias),
  );
  assert.ok(
    investorScore({ ...p, style: "配当" }, incomeBias) >
      investorScore({ ...p, style: "成長" }, incomeBias),
  );
  const market = investorMarket(stocks, 320, 13, new Set([0]));
  assert.equal(market.quotes.size, 54);
  let buys = 0,
    sells = 0;
  for (const [i, v] of g.economy.investors.entries()) {
    const review = investorCandidates(market, v.profile, i, 42, 13);
    assert.ok(review.length <= (v.profile.kind === "機関" ? 30 : 13));
    const orders = investorIntents(market, v, i, 42, 13);
    assert.deepEqual(orders, investorIntents(market, v, i, 42, 13));
    assert.equal(new Set(orders.map((o) => o.target)).size, orders.length);
    assert.ok(
      orders.every(
        (o) =>
          o.target > 0 &&
          o.target < 55 &&
          Number.isSafeInteger(o.qty) &&
          o.qty > 0 &&
          o.limit > 0,
      ),
    );
    const b = orders.filter((o) => o.side === "buy"),
      s = orders.filter((o) => o.side === "sell");
    buys += b.length;
    sells += s.length;
    assert.ok(
      sum(b.map((o) => o.qty * o.limit)) <=
        Math.max(
          0,
          Math.floor(
            v.budget -
              (v.budget + market.portfolioValue[i]) * v.profile.reserve,
          ),
        ),
    );
    assert.ok(
      s.every((o) => o.qty <= (market.positions.get(i)?.get(o.target) ?? 0)),
    );
    assert.ok(
      investorIntents(market, { ...v, budget: 0 }, i, 42, 13).every(
        (o) => o.side === "sell",
      ),
    );
  }
  assert.ok(buys > 0 && sells > 0);
});
test("旧3名を維持して明示的な移行を一度だけ実行する", () => {
  const g = world("既存", 7, "investor-base", { companies: 20 });
  const e = g.economy;
  assert.equal(e.investors.length, 15);
  e.investors = e.investors
    .slice(0, 3)
    .map(({ name, budget, shares }) => ({ name, budget, shares }));
  for (const x of e.exchange) {
    const [a, b, ...rest] = x.funds;
    x.funds = [a, b, sum(rest)];
  }
  const prepared = prepareInvestorUniverse(g, "restore");
  assert.equal(e.investors.length, 3);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(loaded.economy.investors, prepared.investors);
  assert.deepEqual(
    loaded.economy.exchange,
    e.exchange.map((x, i) => ({ ...x, funds: prepared.funds[i] })),
  );
  const again = restore(JSON.parse(JSON.stringify(loaded)));
  assert.deepEqual(again.economy.investors, loaded.economy.investors);
  assert.deepEqual(again.economy.exchange, loaded.economy.exchange);
});
function held(q) {
  return { qty: q, cost: 0, realized: 0, income: 0 };
}
test("自己株を除く議決権で20%・50%・過半数・100%の関係を判定", () => {
  const x = stock(false);
  x.treasury = 20;
  for (const [q, label] of [
    [0, "なし"],
    [15, "投資先"],
    [16, "関連会社"],
    [40, "関連会社"],
    [41, "子会社"],
    [80, "完全子会社"],
  ]) {
    x.holders[0] = held(q);
    assert.equal(equityRelationship(x, 0), label);
    assert.equal(votingRatio(x, 0), q / 80);
  }
});
test("実際の持株だけから親子・最終親会社を導出し、逆方向の買収や自己取得を検出", () => {
  const stocks = [stock(false), stock(false), stock(false), stock(false)];
  stocks[1].holders[0] = held(60);
  stocks[2].holders[1] = held(60);
  stocks[3].holders[2] = held(20);
  const graph = ownershipGraph(stocks);
  assert.equal(ultimateParent(graph, 2), 0);
  assert.deepEqual(subsidiaries(graph, 0), [1, 2]);
  assert.equal(controlledChainStake(stocks, graph, 0, 2), 0.36);
  assert.equal(controlledChainStake(stocks, graph, 0, 3), 0);
  assert.equal(ultimateParent(graph, 3), 3);
  assert.ok(wouldCreateOwnershipCycle(graph, 3, 0));
  assert.ok(wouldCreateOwnershipCycle(graph, 0, 0));
  assert.equal(wouldCreateOwnershipCycle(graph, 0, 3), false);
  // A new issue can dilute a parent below control; never persist a duplicate relation.
  stocks[1].issued = 130;
  const diluted = ownershipGraph(stocks);
  assert.equal(ultimateParent(diluted, 2), 1);
  assert.deepEqual(subsidiaries(diluted, 0), []);
});
test("多数投資家の配分は旧計算と一致し、容量不足は資金・株数を動かさず失敗", () => {
  function oldAllocation(cap, qty) {
    const counts = cap.map(() => 0);
    let left = qty;
    for (const i of cap.map((_, i) => i).sort((a, b) => cap[a] - cap[b])) {
      const rest = cap.filter((_, j) => counts[j] === 0 && cap[j] > 0).length;
      counts[i] = Math.min(cap[i], Math.ceil(left / Math.max(1, rest)));
      left -= counts[i];
    }
    return left === 0 ? counts : undefined;
  }
  for (let n of [3, 20, 320]) {
    for (let trial = 0; trial < 20; trial++) {
      const cap = Array.from(
        { length: n },
        (_, i) => (i * 31 + trial * 17) % 19,
      );
      for (const q of [
        0,
        1,
        9,
        Math.floor(sum(cap) * 0.8),
        sum(cap),
        sum(cap) + 1,
      ])
        assert.deepEqual(allocateStockCapacity(cap, q), oldAllocation(cap, q));
    }
  }
  assert.equal(allocateStockCapacity([1, -2], 1), undefined);
});
