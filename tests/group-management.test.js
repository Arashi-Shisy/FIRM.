import test from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import { A, closeBook, openBook, post } from "../src/engine/accounting.ts";
import {
  groupAuthority,
  groupSnapshot,
} from "../src/engine/groupManagement.ts";
import { ownershipGraph } from "../src/engine/ownership.ts";

const holding = (qty) => ({ qty, cost: 0, realized: 0, income: 0 });
function stock(holders = {}, treasury = 0) {
  return {
    issued: 100 + treasury,
    treasury,
    holders,
    founder: 100 - Object.values(holders).reduce((n, h) => n + h.qty, 0),
    funds: [],
    listed: false,
    price: 1,
    founderCash: 0,
    bars: [],
    payouts: [],
    events: [],
  };
}
test("50%境界、直接と間接の完全支配、自己株式除外、支配喪失を実株数で判定", () => {
  const stocks = [
    stock(),
    stock({ 0: holding(50) }),
    stock({ 0: holding(60) }),
    stock({ 2: holding(100) }, 10),
    stock({ 0: holding(100) }, 20),
    stock({ 4: holding(100) }),
    stock({ 4: holding(60), 0: holding(40) }),
  ];
  const access = (i, stopped) =>
    groupAuthority(stocks, ownershipGraph(stocks), 0, i, stopped);
  assert.equal(access(0).access, "home");
  assert.equal(access(1).access, "external");
  assert.equal(access(2).access, "supervise");
  assert.equal(access(3).access, "supervise");
  assert.equal(access(3).effectiveStake, 0.6);
  assert.deepEqual(access(3).path, [0, 2, 3]);
  assert.equal(access(4).access, "directEligible");
  assert.equal(access(5).mayDirect, true);
  // Do not aggregate minority routes into an extra control right.
  assert.equal(access(6).effectiveStake, 0.6);
  assert.equal(access(6).mayDirect, false);
  assert.equal(access(5, new Set([4])).access, "inactive");
  assert.equal(access(5, new Set([4])).maySupervise, false);
  stocks[4].holders[0].qty = 50;
  stocks[4].founder = 50;
  assert.equal(access(5).access, "external");
  assert.equal(access(99).mayDirect, false);
});
test("循環した旧データから操作権限を生成しない", () => {
  const s = [stock({ 1: holding(100) }), stock({ 0: holding(100) })];
  assert.equal(groupAuthority(s, ownershipGraph(s), 0, 1).mayDirect, false);
});
test("グループ表示は本社を固定し、外部企業の非公開決算・未記録週を表示しない", () => {
  const g = world("グループ", 7, "group-test", { companies: 20 });
  const home = g.companies.length;
  function own(id, holders, listed = false) {
    const x = g.economy.exchange[id];
    Object.assign(x, stock(holders), { listed, funds: x.funds.map(() => 0) });
  }
  own(0, { [home]: holding(60) });
  own(1, { 0: holding(100) });
  own(2, { [home]: holding(100) });
  own(3, { 2: holding(20) });
  own(4, { [home]: holding(50) }, true);
  g.economy.exchange[3].report = {
    week: 13,
    sales: 777,
    annual: 200,
    equity: 300,
    growth: 0,
  };
  g.economy.exchange[4].report = {
    week: 13,
    sales: 888,
    annual: 200,
    equity: 300,
    growth: 0,
  };
  for (let id = 0; id < 5; id++)
    g.economy.firms[id].book = openBook(100 + id, 0);
  g.week = 15;
  post(g.economy.firms[0].book, A.Cash, A.Sales, 20);
  closeBook(g.economy.firms[0].book, 14);
  // Known zero versus not yet measured, same reference week.
  closeBook(g.economy.firms[2].book, 14);
  g.controlledId = 3;
  const before = structuredClone(g);
  const v = groupSnapshot(g);
  assert.equal(v.home, home);
  assert.deepEqual(
    v.companies.map((c) => c.id),
    [home, 0, 2, 1],
  );
  const find = (id) => v.companies.find((c) => c.id === id);
  assert.equal(find(1).authority.access, "supervise");
  assert.equal(find(2).authority.mayDirect, true);
  assert.equal(find(0).lastSales, 20);
  assert.equal(find(1).lastSales, undefined);
  assert.equal(find(2).lastSales, 0);
  assert.equal(find(0).cash, 116);
  assert.equal(v.investments.find((c) => c.target === 3).report, undefined);
  assert.equal(v.investments.find((c) => c.target === 4).report.sales, 888);
  assert.equal(
    v.investments.find((c) => c.target === 4).relationship,
    "関連会社",
  );
  assert.deepEqual(g, before);
  g.economy.firms[0].book.failed = 14;
  assert.equal(
    groupSnapshot(g).companies.find((c) => c.id === 1).cash,
    undefined,
  );
  delete g.controlledId;
  const restored = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(
    groupSnapshot(restored).companies.find((c) => c.id === 2).authority
      .mayDirect,
    true,
  );
});
