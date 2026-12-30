import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore, skill } from "../src/engine/index.ts";
import { encode, decode } from "../src/storage/cloud.ts";
import { offers } from "../src/engine/partners.ts";
import { cashPlan, playerPost, A, carrying } from "../src/engine/accounting.ts";
import { facility, install } from "../src/engine/facilities.ts";
import { productionPlan, purchaseRoom } from "../src/engine/planning.ts";

const start = () => world("取引網", 42, "fixed", { companies: 20 });
const initial = start();
const sellers = offers(initial, 0, true, 100).map((q) => q.company);
const [primary, second, third] = sellers;
function desk(g, options = {}, contract = false) {
  const i = g.units.length;
  g = apply(g, { type: "hire", id: i, job: 2, salary: 9 });
  g.people[i].skills[2] = 60;
  g = apply(g, { type: "team", role: 2, name: "営業" + i, ids: [i] });
  return apply(g, {
    type: "assign",
    index: i,
    task: {
      role: 2,
      label: "部品",
      item: 0,
      company: primary,
      backups: [second, third],
      count: 10,
      buy: true,
      ...options,
    },
    terms: contract ? { price: 3, term: 13 } : undefined,
  });
}
function stop(g, id) {
  const f = g.economy.firms[id];
  for (const [, , lot] of f.book.equipment)
    if (lot?.key === facility(g.items[0])) lot.capacity = 0;
  const x = f.business.inventory[0];
  const amount = carrying(x);
  f.book.balance[A.Inventory] -= amount;
  f.book.balance[A.Cash] += amount;
  x.qty = x.book = 0;
}
function pending(g) {
  const d = g.economy.contracts.at(-1);
  d.status = "pending";
  return d;
}
test("主力欠品時は優先順で補完し、3社で能力と数量を共有。上下限を厳守", () => {
  const g = desk(restore(initial));
  stop(g, primary);
  const cap = 3 + Math.floor(skill(g, g.units[0]) / 12);
  advance(g);
  assert.deepEqual(
    g.units[0].trades.map((r) => [r.company, r.count]),
    [
      [primary, 0],
      [second, cap],
    ],
  );
  assert.equal(g.items[0].qty, cap);
  assert.equal(g.book.balance[A.Inventory], g.units[0].trades[1].amount);
  assert.equal(
    g.book.balance.reduce((a, b) => a + b),
    0,
  );
  const h = desk(restore(initial), { priceLimit: 1 });
  advance(h);
  assert.ok(
    h.units[0].trades.length === 3 &&
      h.units[0].trades.every((r) => r.reason === "価格条件外"),
  );
  assert.equal(h.items[0].qty ?? 0, 0);
  const buyers = offers(initial, 0, false)
    .slice(0, 3)
    .map((o) => o.company);
  const sale = desk(restore(initial), {
    company: buyers[0],
    backups: buyers.slice(1),
    buy: false,
    priceLimit: 9999,
  });
  playerPost(sale, A.Inventory, A.Cash, 10);
  Object.assign(sale.items[0], { qty: 5, book: 10, cost: 2 });
  advance(sale);
  assert.equal(sale.items[0].qty, 5);
  assert.ok(sale.units[0].trades.every((r) => r.reason === "価格条件外"));
  for (const backups of [[primary], [second, third, primary], [second, second]])
    assert.throws(() => desk(restore(initial), { backups }), /最大3社/);
});
test("補完は契約の不足だけを埋め、元の未履行と掛金を別々に保持する", async () => {
  const g = desk(restore(initial), { count: 4, credit: true }, true);
  const d = pending(g);
  stop(g, primary);
  const f = cashPlan(g);
  assert.equal(f.creditOut, 12);
  assert.equal(f.forecast, f.fixedForecast);
  advance(g);
  assert.equal(d.delivered, 0);
  assert.equal(d.misses["供給不足"], 4);
  assert.equal(d.history[0].missing, 4);
  assert.equal(g.items[0].qty, 4);
  assert.equal(g.units[0].trades[1].company, second);
  assert.equal(-g.book.balance[A.Payable], g.units[0].trades[1].amount);
  assert.equal(cashPlan(g).payable, g.units[0].trades[1].amount);
  const loaded = await decode({ state: await encode(g), revision: 2 });
  assert.deepEqual(loaded.units[0].task.backups, [second, third]);
  assert.deepEqual(
    loaded.economy.contracts.find((x) => x.id === d.id).history,
    d.history,
  );
  advance(loaded);
  advance(g);
  assert.deepEqual(loaded.economy.trades, g.economy.trades);
  assert.equal(loaded.seed, g.seed);
});
test("複数契約で資金と需要を予約し、先着スポットと重複しない", () => {
  let g = desk(restore(initial), { count: 10, backups: [] });
  g = desk(g, { company: second, backups: [], count: 4 }, true);
  pending(g);
  g = desk(g, { company: third, backups: [], count: 4 }, true);
  pending(g);
  playerPost(g, A.Research, A.Cash, g.cash - 27 - 18);
  const p = productionPlan(g);
  assert.equal(p.reservedCash, 24);
  assert.equal(cashPlan(g).forecast, -6);
  assert.equal(purchaseRoom(g, p, 0, 2), 2);
  advance(g);
  const contracts = g.economy.contracts.filter(
    (d) => d.owner === g.controlledId,
  );
  assert.equal(
    contracts.reduce((n, d) => n + d.last, 0),
    6,
  );
  assert.equal(contracts[1].reason, "資金不足");
  assert.equal(g.items[0].qty, 6);
  assert.equal(g.cash, 0);
  assert.equal(
    g.book.balance.reduce((a, b) => a + b),
    0,
  );
});
test("見積は表示回数に依存せず、実績不足・低安定・営業精度・旧割当を区別", async () => {
  const g = desk(restore(initial), { backups: undefined });
  const legacy = await decode({
    state: JSON.parse(JSON.stringify(g)),
    revision: 1,
  });
  assert.equal(legacy.units[0].task.company, primary);
  assert.equal(legacy.units[0].task.backups, undefined);
  const before = structuredClone(g);
  const high = offers(g, 0, true, 100).find((q) => q.company === primary);
  const low = offers(g, 0, true, 0).find((q) => q.company === primary);
  assert.ok(high.capacity > low.capacity && high.stability > 0);
  assert.deepEqual(g, before);
  const sparse = restore(g);
  sparse.economy.trades = [1, 2, 3].map((i) => ({
    week: g.week - i,
    item: 0,
    qty: 1,
    from: g.companies[primary].name,
    to: g.name,
    amount: 2,
  }));
  const q = offers(sparse, 0, true).find((x) => x.company === primary);
  assert.equal(q.stability, 23);
  assert.equal(q.history, 3);
  assert.equal(
    offers(sparse, 0, true).find((x) => x.company === second).stability,
    undefined,
  );
  const replay = desk(start(), { backups: undefined });
  advance(g);
  advance(replay);
  assert.deepEqual(g.economy.trades, replay.economy.trades);
  assert.equal(g.seed, replay.seed);
});

test("分納時は契約履行数だけを控除し、補完2社目でも当初数量を超えない", () => {
  const g = desk(restore(initial), { count: 5 }, true);
  const d = pending(g);
  stop(g, primary);
  stop(g, second);
  const f = g.economy.firms[primary];
  const x = f.business.inventory[0];
  Object.assign(x, { qty: 2, book: 4, value: 2, cost: 2 });
  f.book.balance[A.Inventory] += 4;
  f.book.balance[A.Cash] -= 4;
  advance(g);
  assert.equal(d.last, 2);
  assert.equal(d.amount, 6);
  assert.equal(d.history[0].missing, 3);
  assert.deepEqual(
    g.units[0].trades.map((r) => [r.company, r.count]),
    [
      [primary, 2],
      [second, 0],
      [third, 3],
    ],
  );
  assert.equal(g.items[0].qty, 5);
  assert.equal(
    g.items[0].book,
    g.units[0].trades.reduce((n, r) => n + r.amount, 0),
  );
});

test("契約販売分を在庫目標・材料需要へ反映し、翌週入金を即時入金に混ぜない", () => {
  const g = restore(initial);
  const id =
    g.items.push({
      ...g.items[5],
      own: true,
      category: g.items[5].name,
      name: "試作",
      qty: 1,
    }) - 1;
  g.units = [
    {
      role: 1,
      name: "組立",
      ids: [0],
      task: { role: 1, item: id, label: "製造", stock: 1, target: 5 },
    },
  ];
  g.people[0].skills[1] = 96;
  install(g, facility(g.items[id]));
  const d = {
    status: "active",
    seller: g.controlledId,
    buyer: 0,
    item: 5,
    sku: id,
    count: 5,
    price: 20,
    credit: false,
  };
  g.economy.contracts.push(d);
  const plan = productionPlan(g);
  assert.equal(plan.limits.get(g.units[0]), 4);
  assert.equal(plan.needs.get(0), 4);
  const f = cashPlan(g);
  assert.equal(f.forecast, f.fixedForecast + 100);
  d.credit = true;
  assert.equal(cashPlan(g).creditIn, 100);
  assert.equal(cashPlan(g).forecast, f.fixedForecast);
});
