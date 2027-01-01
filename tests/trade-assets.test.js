import { test } from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import {
  A,
  statements,
  carrying,
  cashPlan,
  playerPost,
} from "../src/engine/accounting.ts";
import { offers } from "../src/engine/partners.ts";
import {
  facility,
  retail,
  estimate,
  holdings,
} from "../src/engine/facilities.ts";
import { productionPlan } from "../src/engine/planning.ts";
const base = world("契約テスト", 42, "fixed", { companies: 20 });
function team(g, role) {
  const id = g.units.length;
  g = apply(g, { type: "hire", id, job: role, salary: 9 });
  g.people[id].skills[role] = 90;
  g.economy.profiles[id].familiarity = { [role]: { 電子部品: 100 } };
  return apply(g, { type: "team", name: "担当" + id, role, ids: [id] });
}
function contract(buy = false, count = 3, price) {
  let g = team(restore(base), buy ? 6 : 2);
  const quote = offers(g, 0, buy, 90, count).find(
    (q) => q.accepted && q.capacity >= 3,
  );
  const task = {
    role: buy ? 6 : 2,
    buy,
    company: quote.company,
    item: 0,
    credit: true,
    count,
    label: "電子部品",
  };
  g = apply(g, {
    type: "assign",
    index: 0,
    task,
    terms: {
      price: price ?? (buy ? quote.price + 1 : quote.price - 1),
      term: 13,
    },
  });
  return g;
}
const mine = (g) =>
  g.economy.contracts.findLast((d) => d.owner === g.controlledId);
test("無設備では稼働せず、増設・遊休・売却を在庫と別に記帳する", () => {
  let g = team(team(restore(base), 1), 1);
  for (const index of [0, 1])
    g = apply(g, {
      type: "assign",
      index,
      task: { role: 1, item: 0, label: "電子部品" },
    });
  advance(g);
  assert.equal(g.items[0].qty ?? 0, 0);
  const key = facility(g.items[0]);
  g = apply(g, { type: "invest", key });
  assert.equal(cashPlan(g).maintenance, 1);
  assert.deepEqual([...productionPlan(g).points.values()], [9, 0]);
  for (const u of g.units) {
    delete u.facilityLine;
    u.task.stock = 100;
  }
  assert.deepEqual([...productionPlan(g).points.values()], [5, 5]);
  assert.deepEqual([...productionPlan(g).limits.values()], [20, 20]);
  const before = structuredClone(g);
  const expansion = apply(g, { type: "invest", key });
  assert.deepEqual(g, before);
  assert.ok(
    [...productionPlan(expansion).limits.values()].reduce((a, b) => a + b) > 40,
  );
  advance(g);
  assert.equal(g.items[0].qty, 40);
  assert.equal(g.book.running, 80);
  assert.equal(g.book.balance[A.Inventory], carrying(g.items[0]));
  assert.equal(holdings(g.book).get(key).used, 10);
  assert.ok(estimate(g, 0, 1).total > offers(g, 0, true)[0].price);
  assert.ok(estimate(g, 0, 1).total > estimate(g, 0, 10).total);
  g.units.forEach((u) => (u.task = null));
  advance(g);
  assert.equal(g.book.weeks.at(-1)[A.Admin], 1);
  const value = g.book.balance[A.Plant],
    cash = g.cash;
  g = apply(g, { type: "dispose", key });
  assert.equal(g.cash, cash + Math.floor(value * 0.7));
  assert.equal(g.book.balance[A.Plant], 0);
  assert.throws(() => apply(g, { type: "dispose", key }));
  advance(g);
  assert.equal(statements(g.book, 1)[0].investingCF, Math.floor(value * 0.7));
  assert.equal(cashPlan(g).maintenance, 0);
  assert.equal(restore(g).book.equipment.length, 0);
});
test("契約は商談後に成立し、実在庫だけを先に掛売・決済。満了後に再交渉できる", () => {
  let g = contract();
  g = team(g, 1);
  g = apply(g, {
    type: "assign",
    index: 1,
    task: { role: 1, item: 0, label: "電子部品" },
    install: "small",
  });
  const id = mine(g).id;
  assert.throws(() => apply(g, { type: "release", index: 0 }));
  advance(g);
  assert.equal(mine(g).status, "talk");
  advance(g);
  assert.equal(mine(g).status, "pending");
  assert.equal(mine(g).amount, 0);
  const copy = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(copy);
  assert.deepEqual(mine(g), mine(copy));
  const d = mine(g);
  assert.equal(d.last, 3);
  assert.equal(g.economy.trades.filter((t) => t.contractId === id).length, 1);
  assert.equal(g.book.balance[A.Receivable], d.amount);
  assert.equal(d.profit, d.amount - g.book.weeks.at(-1)[A.Cost]);
  assert.equal(
    g.book.balance[A.Receivable] +
      g.economy.firms.reduce(
        (n, f) => n + f.book.balance[A.Receivable] + f.book.balance[A.Payable],
        0,
      ),
    0,
  );
  assert.ok(g.news.some((a) => a.key === "contract:" + id + "/3"));
  g = apply(g, { type: "team", role: 2, index: 0, ids: [], name: "担当0" });
  advance(g);
  assert.equal(mine(g).last, 0);
  assert.equal(mine(g).reason, "取引管理能力不足");
  assert.equal(g.book.balance[A.Receivable], 0);
  g = apply(g, { type: "team", role: 2, index: 0, ids: [0], name: "担当0" });
  while (g.week <= d.end) advance(g);
  assert.equal(mine(g).status, "expired");
  assert.equal(mine(g).due, 39);
  assert.equal(mine(g).amount, mine(g).delivered * mine(g).price);
  assert.equal(
    Object.values(mine(g).misses).reduce((a, b) => a + b) + mine(g).delivered,
    39,
  );
  const next = apply(g, { type: "respond", id, action: "renew" });
  assert.equal(mine(g).status, "expired");
  assert.ok(g.economy.profiles[0].career.some((x) => x.includes("13週契約")));
  assert.equal(mine(next).status, "talk");
  assert.notEqual(mine(next).id, id);
  assert.equal(mine(next).trust, mine(g).delivered / 39 - 0.8);
});
test("仕入商談の対案・承諾・約定分の継続購入と同一商談の重複防止", () => {
  let g = contract(true, 999);
  // Isolate the counteroffer from the new discretionary remainder.
  g.units[0].task.priceLimit = 1;
  const old = mine(g);
  const other = team(g, 6);
  assert.throws(
    () =>
      apply(other, {
        type: "assign",
        index: 1,
        task: { ...g.units[0].task, contractId: undefined },
        terms: old,
      }),
    /同じ取引/,
  );
  advance(g);
  advance(g);
  const d = mine(g);
  assert.equal(d.status, "counter");
  assert.ok(d.count < 999);
  g = apply(g, { type: "respond", action: "accept", id: d.id });
  advance(g);
  assert.ok(mine(g).delivered > 0);
  assert.equal(g.items[0].qty, mine(g).delivered);
  assert.equal(-g.book.balance[A.Payable], mine(g).amount);
  advance(g);
  assert.equal(mine(g).due, 2 * d.count);
  assert.ok(g.items[0].qty > d.count);
  assert.equal(g.items[0].qty, mine(g).delivered);
});
test("不当な売値は拒否。実在庫や資金がなくても架空の売買を作らない", () => {
  let g = contract(false, 3, 999);
  advance(g);
  advance(g);
  assert.equal(mine(g).status, "rejected");
  assert.equal(mine(g).amount, 0);
  g = apply(g, { type: "respond", id: mine(g).id, action: "close" });
  assert.equal(g.units[0].task, null);
  const a = contract(true);
  advance(a);
  advance(a);
  playerPost(a, A.Research, A.Cash, a.cash - 9);
  advance(a);
  assert.equal(mine(a).last, 0);
  assert.equal(mine(a).reason, "資金不足");
  assert.equal(a.items[0].qty ?? 0, 0);
});
test("契約がスポットより先に実在庫を引き当て、品切れ後は売上を増やさない", () => {
  let g = contract();
  playerPost(g, A.Inventory, A.Cash, 6);
  Object.assign(g.items[0], { qty: 3, book: 6, cost: 2, value: 2 });
  advance(g);
  advance(g);
  assert.equal(mine(g).status, "pending");
  const other = offers(g, 0, false).find(
    (o) => o.accepted && o.company !== mine(g).buyer,
  );
  g = team(g, 2);
  g = apply(g, {
    type: "assign",
    index: 1,
    task: {
      role: 2,
      buy: false,
      item: 0,
      company: other.company,
      label: "スポット",
      count: 4,
    },
  });
  advance(g);
  assert.equal(mine(g).delivered, 3);
  assert.equal(g.items[0].qty, 0);
  assert.equal(g.history.at(-1).sales, mine(g).amount);
  assert.equal(
    g.economy.trades.filter((t) => t.from === g.name && t.week === 3).length,
    1,
  );
  advance(g);
  assert.equal(mine(g).last, 0);
  assert.equal(g.history.at(-1).sales, 0);
  assert.equal(mine(g).reason, "供給不足");
});
test("旧セーブの簿価・残存期間・既存店舗・取引履歴を維持し移行は一度だけ", () => {
  let g = team(restore(base), 3);
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 3, list: [5], name: "店", label: "店", rate: 120 },
  });
  g = apply(g, { type: "invest" });
  advance(g);
  delete g.economy.contracts;
  const lot = g.book.equipment[0];
  lot.length = 2;
  const balance = g.book.balance.slice();
  for (const b of [g.book, ...g.economy.firms.map((f) => f.book)]) {
    for (const row of [b.balance, b.delta, ...b.weeks, ...b.quarters])
      row.splice(A.Disposal, 1);
    for (const s of b.equipment) s.length = 2;
  }
  const loaded = restore(g);
  assert.deepEqual(loaded.book.balance, balance);
  assert.deepEqual(loaded.book.equipment[0].slice(0, 2), lot);
  assert.ok(holdings(loaded.book).get(retail));
  assert.deepEqual(loaded.economy.trades, g.economy.trades);
  assert.deepEqual(loaded.book, restore(loaded).book);
  assert.deepEqual(loaded.economy.contracts, []);
  advance(loaded);
  statements(loaded.book, 1);
});
