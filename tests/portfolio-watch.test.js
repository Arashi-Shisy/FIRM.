import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/catalog.ts";
import {
  portfolioSummary,
  portfolioAdvice,
} from "../src/features/PortfolioView.tsx";
import {
  watchScope,
  watchKey,
  watchIdentity,
  watchId,
  loadWatchlist,
  saveWatchlist,
} from "../src/storage/watchlist.ts";
const mem = () => {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
};
test("ウォッチは端末ID/世界/会社スコープを分離、home移動でも同一、壊れたIDを再利用しない", () => {
  const g = world("watch", 42, "w1", { companies: 20 }),
    scope = watchScope(g),
    store = mem();
  const person = watchIdentity(g, 0),
    home = watchIdentity(g, g.companies.length);
  saveWatchlist("owner1", scope, [person, home], store);
  assert.deepEqual(loadWatchlist("owner1", scope, store).entries, [
    person,
    home,
  ]);
  for (const [o, s] of [
    ["owner2", scope],
    ["owner1", { ...scope, world: "w2" }],
    ["owner1", { ...scope, company: "firm:0" }],
  ])
    assert.deepEqual(loadWatchlist(o, s, store).entries, []);
  assert.equal(watchId(g, home), g.companies.length);
  const moved = structuredClone(g),
    oldHome = moved.companies.length;
  moved.companies.push({ ...moved.companies[0], name: "new" });
  moved.economy.firms.push(structuredClone(moved.economy.firms[0]));
  moved.economy.exchange.splice(
    oldHome,
    0,
    structuredClone(moved.economy.exchange[0]),
  );
  assert.equal(watchId(moved, home), oldHome + 1);
  assert.equal(watchId(moved, person), 0);
  moved.companies[0].name = "different";
  assert.equal(watchId(moved, person), undefined);
  assert.throws(() => saveWatchlist("owner1", scope, [person, person], store));
  store.setItem(watchKey("owner1", scope), "{bad");
  assert.ok(loadWatchlist("owner1", scope, store).warning);
  assert.throws(
    () =>
      saveWatchlist("owner1", scope, [person], {
        getItem: () => null,
        setItem: () => {
          throw Error("quota");
        },
      }),
    /端末に/,
  );
});
test("上場時価・評価益・実現・配当を分離し、未上場/停止原価と売却済実績を保つ", () => {
  const g = world("holdings", 42, "p", { companies: 20 }),
    home = g.companies.length;
  for (const x of g.economy.exchange) delete x.holders[home];
  const h = (qty, cost, realized, income) => ({ qty, cost, realized, income });
  for (const [id, qty, cost, price] of [
    [0, 2, 100, 100],
    [1, 3, 120, 100],
    [2, 4, 130, 500],
    [3, 1, 50, 700],
    [4, 0, 0, 900],
  ]) {
    const x = g.economy.exchange[id];
    x.listed = id !== 2;
    x.issued = 100;
    x.treasury = 0;
    x.price = price;
    x.holders[home] = h(qty, cost, id === 4 ? 17 : 0, id === 4 ? 9 : 0);
    x.publicSegments = [
      {
        first: 1,
        last: 13,
        published: 13,
        sales: 100,
        lines: [{ category: "家電", field: "家電", wholesaleOwn: 100 }],
      },
    ];
  }
  g.week = 14;
  g.economy.firms[3].book.failed = 13;
  const before = JSON.stringify(g),
    p = portfolioSummary(g);
  assert.equal(p.listedValue, 500);
  assert.equal(p.listedProfit, 280);
  assert.equal(p.unlistedCost, 130);
  assert.equal(p.stoppedCost, 50);
  assert.equal(p.realized, 17);
  assert.equal(p.income, 9);
  assert.equal(p.rows.length, 5);
  assert.equal(p.concentration[0].weight, 60);
  assert.equal(p.sectors.find((s) => s.industry === "家電").weight, 100);
  assert.match(portfolioAdvice(g, p), /60%/);
  assert.equal(JSON.stringify(g), before);
});
