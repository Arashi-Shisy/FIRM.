import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore } from "../src/engine/index.ts";
import { encode, decode } from "../src/storage/cloud.ts";
import { offers } from "../src/engine/partners.ts";
import { cashPlan, playerPost, A, carrying } from "../src/engine/accounting.ts";
import { facility, install } from "../src/engine/facilities.ts";
import { productionPlan, purchaseRoom } from "../src/engine/planning.ts";
import { lines, pack } from "../src/engine/portfolio.ts";
import {
  stockSlices,
  sliceRange,
  sliceQuality,
  transferredOrigins,
} from "../src/engine/inventoryLots.ts";

const start = () => world("取引網", 42, "fixed", { companies: 20 });
const initial = start();
const sellers = offers(initial, 0, true, 100).map((q) => q.company);
const [primary, second, third] = sellers;
function desk(g, options = {}, contract = false) {
  const i = g.units.length,
    role = options.buy === false ? 2 : 6;
  g = apply(g, { type: "hire", id: i, job: role, salary: 9 });
  g.people[i].skills[role] = 60;
  g.economy.profiles[i].familiarity = {
    [role]: {
      [g.items[options.item ?? 0].category ?? g.items[options.item ?? 0].name]:
        100,
    },
  };
  g = apply(g, { type: "team", role, name: "営業" + i, ids: [i] });
  return apply(g, {
    type: "assign",
    index: i,
    task: {
      role,
      label: "部品",
      item: 0,
      company: primary,
      backups: [second, third],
      count: 10,
      buy: true,
      ...options,
    },
    terms: contract
      ? {
          price: 3,
          term: 13,
          ...(typeof contract === "number" ? { count: contract } : {}),
        }
      : undefined,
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
  const cap = 10;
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
  const forecast = cashPlan(g);
  assert.equal(forecast.contractForecast, -6);
  const price = negotiate(
    g,
    { ...g.units[0].task, count: 2 },
    skill(g, g.units[0]),
  ).price;
  assert.equal(forecast.spotOut, 2 * price); // only the two non-contracted units
  assert.equal(forecast.forecast, -6 - 2 * price);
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
  // Isolate the delivery logic from competing NPC orders for this particular
  // SKU. Other scenarios cover management contention; here the third supplier
  // must be able to serve the remaining three units.
  for (const [id, firm] of g.economy.firms.entries()) {
    if ([primary, second, third].includes(id)) continue;
    for (const u of firm.business.units) {
      if (u.role !== 6) continue;
      const rows = lines(u.task);
      if (!rows.some((t) => t.item === 0)) continue;
      u.task = pack(rows.filter((t) => t.item !== 0));
      if (!u.task) {
        delete u.vacancy;
        delete u.inbound;
        u.ids = [];
      }
    }
  }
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
  assert.equal(f.contractForecast, f.fixedForecast + 100);
  assert.equal(f.operating, 4);
  assert.equal(f.forecast, f.contractForecast - f.operating);
  d.credit = true;
  assert.equal(cashPlan(g).creditIn, 100);
  assert.equal(cashPlan(g).contractForecast, f.fixedForecast);
  assert.equal(cashPlan(g).forecast, f.fixedForecast - f.operating);
});

import {
  companiesForWeek,
  transfer,
  firmState,
} from "../src/engine/business.ts";
import { contractRound } from "../src/engine/contracts.ts";
import { retail } from "../src/engine/facilities.ts";
import { invalidateIndex } from "../src/engine/indexes.ts";

function round(g) {
  const all = companiesForWeek(g, g.week),
    r = contractRound(g, all, g.week);
  for (const c of all)
    c.plan = productionPlan(c.state, r.byCompany[c.id], c.id);
  r.review();
  return { ...r, all };
}

test("既契約を優先し、同じ調達担当の残り数量だけ追加契約して履行する", async () => {
  const { tradeStaffing } = await import("../src/engine/partners.ts");
  const company = offers(initial, 5, false)[0].company;
  const g = desk(
    restore(initial),
    { buy: false, company, item: 5, count: 8, backups: [] },
    true,
  );
  const fresh = g.economy.contracts.at(-1);
  fresh.price = 15;
  g.people[0].skills[2] = 95;
  playerPost(g, A.Inventory, A.Cash, 40);
  Object.assign(g.items[5], { qty: 8, book: 40, cost: 5, value: 5 });
  const b = g.economy.firms[company].business;
  const ids = b.units.flatMap((u) => u.ids);
  const existing = {
    ...fresh,
    id: ++g.economy.sequence,
    owner: company,
    seller: 11,
    buyer: company,
    count: 4,
    status: "active",
    start: g.week,
    end: g.week + 12,
    sku: 5,
    misses: {},
  };
  g.economy.contracts.push(existing);
  const seller = g.economy.firms[11].business;
  const sale = {
    role: 2,
    ids: [seller.units.flatMap((u) => u.ids)[0]],
    task: { role: 2, buy: false, item: 5, company, count: 4 },
  };
  seller.units = [sale];
  seller.inventory[5] = { ...g.items[5] };
  const purchase = {
    role: 6,
    ids: [ids.pop()],
    task: {
      role: 6,
      buy: true,
      item: 5,
      count: 10,
      company: 11,
      contractId: existing.id,
    },
  };
  b.units = [
    purchase,
    ...ids.slice(0, 3).map((id) => ({
      role: 3,
      ids: [id],
      task: { role: 3, list: [5], rate: 120 },
    })),
  ];
  for (const t of b.units)
    for (const id of t.ids)
      g.economy.profiles[id].familiarity = {
        [t.role]: { スマートフォン: 100 },
      };
  g.economy.profiles[sale.ids[0]].familiarity = { 2: { スマートフォン: 100 } };
  const buyer = firmState(g, company);
  for (let i = 0; i < 3; i++) install(buyer, retail);
  g.week++;
  const first = round(g);
  assert.equal(tradeStaffing(g, 5, company, false).maxContractTarget, 6);
  assert.equal(fresh.status, "counter");
  assert.equal(fresh.count, 6);
  assert.equal(purchase.managed, 4);
  first.fulfill(existing);
  assert.equal(existing.last, 4);
  fresh.status = "pending";
  g.week++;
  const next = round(g);
  next.fulfill(existing);
  next.fulfill(fresh);
  assert.deepEqual([existing.last, fresh.last], [4, 6]);
  assert.equal(next.budgets.get(purchase).remaining, 0);
  assert.equal(purchase.managed, 2);
  assert.equal(g.items[5].qty, 2);
  assert.equal(
    g.book.balance.reduce((a, b) => a + b, 0),
    0,
  );
});

test("10店舗の需要80個を営業1組で受注し、双方とも商談3pt・履行1pt。再処理しない", () => {
  const company = offers(initial, 5, false)[0].company;
  const g = desk(
    restore(initial),
    { buy: false, company, item: 5, count: 80, backups: [] },
    true,
  );
  const d = g.economy.contracts.at(-1);
  d.price = 15;
  const u = g.units[0];
  g.people[u.ids[0]].skills[2] = 95;
  playerPost(g, A.Inventory, A.Cash, 400);
  Object.assign(g.items[5], { qty: 80, book: 400, cost: 5, value: 5 });
  const b = g.economy.firms[company].business;
  const ids = b.units.flatMap((t) => t.ids);
  assert.ok(ids.length >= 11);
  const purchasing = {
    role: 6,
    ids: [ids.pop()],
    task: { role: 6, item: 5, buy: true, company: g.controlledId, count: 80 },
  };
  b.units = [
    purchasing,
    ...ids.slice(0, 10).map((id) => {
      g.people[id].skills[3] = 60;
      g.economy.profiles[id].experience = 0;
      return { role: 3, ids: [id], task: { role: 3, list: [5], rate: 120 } };
    }),
  ];
  for (const t of b.units)
    for (const id of t.ids)
      g.economy.profiles[id].familiarity = {
        [t.role]: { スマートフォン: 100 },
      };
  const buyer = firmState(g, company);
  for (let i = 0; i < 8; i++) install(buyer, retail);
  assert.equal(
    offers(g, 5, false, 100).find((q) => q.company === company).capacity,
    80,
  );
  g.week++;
  round(g);
  assert.equal(d.status, "pending");
  assert.deepEqual([u.managed, purchasing.managed], [3, 3]);
  g.week++;
  const r = round(g),
    n = g.economy.trades.length;
  const cash = g.cash;
  r.fulfill(d);
  r.fulfill(d);
  assert.equal(d.due, 80);
  assert.equal(d.last, 80);
  assert.deepEqual([u.managed, purchasing.managed], [1, 1]);
  assert.equal(g.cash, cash + 1200);
  assert.equal(g.items[5].qty, 0);
  assert.equal(r.all[company].state.items[5].book, 1200);
  assert.equal(r.budgets.get(purchasing).remaining, 0);
  assert.equal(g.economy.trades.length, n + 1);
  assert.ok(
    g.economy.profiles[purchasing.ids[0]].career.at(-1).includes("契約"),
  );
});

test("管理能力4ptは2社まで。未使用の補完先には負荷なし", () => {
  const g = desk(restore(initial), { priceLimit: 1 });
  g.people[0].skills[6] = 0;
  advance(g);
  assert.equal(g.units[0].managed, 0);
  assert.ok(g.units[0].trades.every((r) => r.reason === "価格条件外"));
  let mixed = desk(restore(initial), { count: 1, backups: [] });
  mixed = append(append(mixed, 1), 2);
  mixed.people[0].skills[6] = 0;
  advance(mixed);
  assert.equal(mixed.units[0].managed, 4);
  assert.equal(
    Object.values(mixed.units[0].usage).reduce((a, b) => a + b, 0),
    4,
  );
  assert.equal(mixed.units[0].trades.filter((r) => r.count > 0).length, 2);
  assert.ok(mixed.units[0].trades.some((r) => r.reason === "取引管理能力不足"));
  const h = desk(restore(initial), { count: 1 });
  advance(h);
  assert.equal(h.units[0].managed, 2);
  assert.equal(h.units[0].trades.length, 1);
  assert.equal(h.economy.profiles[0].tradeWeeks[1], 1);
});

test("旧営業の仕入、空席、他社、旧募集を乱数消費なしで移行し契約・履歴を保持", async () => {
  const old = desk(restore(initial), {}, true),
    t = old.units[0].task;
  for (const p of old.people) p.skills.length = 6;
  old.units[0].role = t.role = 2;
  old.units.push(
    { role: 2, ids: [], vacancy: { ...t, contractId: undefined } },
    { role: 2, ids: [], vacancy: { ...t, buy: false, contractId: undefined } },
    {
      role: 4,
      ids: [],
      vacancy: {
        role: 4,
        campaign: {
          mode: 1,
          shares: [15, 20, 25, 20, 10, 10],
          placements: [0, 0, 0, 0, 0, 0],
        },
      },
    },
  );
  const npc = old.economy.firms.findIndex((f) =>
    f.business.units.some((u) => u.task?.role === 6),
  );
  const idx = old.economy.firms[npc].business.units.findIndex(
    (u) => u.task?.role === 6,
  );
  const unit = old.economy.firms[npc].business.units[idx];
  unit.role = unit.task.role = 2;
  const g = restore(old);
  assert.equal(g.seed, old.seed);
  assert.deepEqual(
    g.units.map((u) => u.role),
    [6, 6, 2, 4],
  );
  assert.equal(g.units[1].vacancy.role, 6);
  assert.equal(g.units[0].task.contractId, t.contractId);
  assert.deepEqual(
    g.units[3].vacancy.campaign.shares,
    [15, 20, 25, 20, 10, 10, 0],
  );
  assert.equal(g.economy.firms[npc].business.units[idx].task.role, 6);
  assert.ok(g.people.every((p) => p.skills[6] === p.skills[2]));
  assert.deepEqual(g.economy.contracts, old.economy.contracts);
  assert.deepEqual(g.economy.trades, old.economy.trades);
  const copy = await decode({ state: await encode(g), revision: 1 });
  assert.equal(copy.seed, g.seed);
  assert.deepEqual(
    copy.economy.contracts,
    JSON.parse(JSON.stringify(g.economy.contracts)),
  );
  assert.ok(initial.people.some((p) => p.skills[2] !== p.skills[6]));
  assert.ok(initial.economy.profiles.some((p) => p.preference === 6));
});

test("メーカー→商社→小売。仕入候補・相互割当の重複防止・開発元・品質・簿価", () => {
  const g = restore(initial),
    item = 5;
  const maker = offers(g, item, true)[0].company;
  const middle = offers(g, item, false).find(
    (q) => q.company !== maker,
  ).company;
  const b = g.economy.firms[middle].business;
  const ids = b.units.flatMap((u) => u.ids);
  const buy = { role: 6, buy: true, item, count: 20, company: maker };
  const sell = {
    role: 2,
    buy: false,
    item,
    count: 20,
    company: g.controlledId,
  };
  b.units = [
    { role: 6, ids: [ids[0]], task: buy },
    { role: 2, ids: [ids[1]], task: sell },
  ];
  g.companies[middle].channel = "卸売";
  invalidateIndex(g);
  assert.ok(offers(g, item, true).some((q) => q.company === middle));
  const task = { ...buy, company: middle };
  g.units = [{ role: 6, ids: [0], task }];
  const r = round(g),
    a = r.all[maker],
    w = r.all[middle],
    shop = r.all.at(-1);
  const sku = a.output.get(item),
    x = a.state.items[sku];
  assert.equal(w.output.get(item), item);
  assert.equal(transfer(w, shop, item, 20, 15, false), false);
  if (x.qty < 20 || !x.qty) {
    const amount = 5 * (20 - (x.qty ?? 0));
    playerPost(a.state, A.Inventory, A.Cash, amount);
    x.book = (x.book ?? 0) + amount;
    x.qty = 20;
  }
  const before = g.economy.trades.length;
  const expectedParts = sliceRange(stockSlices(x, { company: maker, sku }), 20);
  const expectedQuality = sliceQuality(expectedParts, x.quality ?? x.q);
  const expectedOrigins = transferredOrigins(expectedParts);
  assert.ok(transfer(a, w, sku, 20, 10, false));
  const match = r.spot(shop, task, r.budgets.get(g.units[0]), middle, item, 15);
  assert.equal(match.room, 20);
  assert.ok(transfer(w, shop, item, 20, 15, false));
  assert.equal(r.spot(w, sell, match.other, shop.id, item, 15).room, 0);
  assert.equal(g.economy.trades.length, before + 2);
  assert.equal(w.state.items[item].qty, 0);
  assert.equal(w.state.items[item].book, 0);
  assert.equal(g.items[item].book, 300);
  assert.equal(g.items[item].quality, Math.round(expectedQuality * 100) / 100);
  assert.deepEqual(g.items[item].origins, expectedOrigins);
  assert.ok(
    g.items[item].origins.every((l) => l.company === maker && l.sku === sku),
  );
  assert.equal(
    g.items[item].origins.reduce((n, l) => n + l.qty, 0),
    20,
  );
  for (const c of [a, w, shop])
    assert.equal(
      c.state.book.balance.reduce((n, v) => n + v, 0),
      0,
    );
});

test("週次処理は契約の登録順にかかわらず商社の入荷後に転売し、未入荷分は未履行", () => {
  const item = 5;
  const maker = offers(initial, item, true)[0].company;
  const middle = offers(initial, item, false).find(
    (q) => q.company !== maker,
  ).company;
  let g = restore(initial);
  const b = g.economy.firms[middle].business,
    ids = b.units.flatMap((u) => u.ids);
  b.units = [
    {
      role: 6,
      name: "仕入",
      ids: [ids[0]],
      task: { role: 6, item, buy: true, count: 3, company: maker },
    },
    {
      role: 2,
      name: "卸",
      ids: [ids[1]],
      task: { role: 2, item, buy: false, count: 5, company: g.controlledId },
    },
  ];
  g.companies[middle].channel = "卸売";
  g = desk(g, { company: middle, item, count: 5, backups: [] }, true);
  const outgoing = pending(g);
  const sku = companiesForWeek(g, g.week)[maker].output.get(item);
  const f = g.economy.firms[maker],
    stock = f.business.inventory[sku];
  if (!(stock.qty >= 3)) {
    const cost = 5 * (3 - (stock.qty ?? 0));
    stock.qty = 3;
    stock.book = (stock.book ?? 0) + cost;
    stock.cost = stock.value = stock.book / 3;
    f.book.balance[A.Inventory] += cost;
    f.book.balance[A.Cash] -= cost;
  }
  const incoming = {
    ...outgoing,
    id: ++g.economy.sequence,
    owner: middle,
    buyer: middle,
    seller: maker,
    sku,
    count: 3,
    misses: {},
  };
  g.economy.firms[middle].business.units[0].task.contractId = incoming.id;
  g.economy.contracts.push(incoming);
  advance(g);
  assert.equal(incoming.last, 3);
  assert.equal(outgoing.last, 3);
  assert.equal(outgoing.history[0].missing, 2);
  assert.equal(g.items[item].qty, 3);
  assert.equal(
    g.items[item].origins.reduce((n, l) => n + l.qty, 0),
    3,
  );
  assert.ok(
    g.items[item].origins.every(
      (l) =>
        l.company === maker &&
        l.sku === sku &&
        Number.isFinite(l.revision?.quality),
    ),
  );
  assert.equal(g.economy.firms[middle].business.inventory[item]?.qty ?? 0, 0);
  const orders = g.economy.trades.filter((t) =>
    [incoming.id, outgoing.id].includes(t.contractId),
  );
  assert.deepEqual(
    orders.map((t) => t.contractId),
    [incoming.id, outgoing.id],
  );
});

test("取引先の配置と数量推計を分離し、欠員・契約専任・待機を区別する", async () => {
  const {
    tradeStaffing,
    staffingRecord,
    contractTargetLabel,
    contractAdviceQuantity,
  } = await import("../src/engine/partners.ts");
  const g = restore(initial);
  const b = g.economy.firms[primary].business;
  const sales = b.units.filter(
    (u) => u.role === 2 && (u.inbound === 0 || u.task?.item === 0),
  );
  assert.ok(sales.some((u) => u.ids.length));
  const before = offers(g, 0, true).find((q) => q.company === primary);
  assert.ok(before.staffing.candidates > 0);
  // The factory keeps its production lines and stock. Only sales desks lose staffing.
  for (const u of b.units.filter((u) => u.role === 2)) u.ids = [];
  const empty = offers(g, 0, true).find((q) => q.company === primary);
  assert.equal(empty.capacity, before.capacity);
  assert.equal(empty.price, before.price);
  assert.equal(empty.staffing.candidates, 0);
  assert.ok(empty.staffing.vacant > 0);
  assert.match(staffingRecord(empty.staffing), /新規取引候補なし/);

  const members = g.economy.profiles.flatMap((p, i) =>
    p.employer === primary ? [i] : [],
  );
  const dedicated = sales[0];
  dedicated.ids = [members[0]];
  dedicated.task = {
    role: 2,
    item: 0,
    buy: false,
    count: 8,
    company: 1,
    contractId: 123,
  };
  b.units.push({ role: 2, name: "待機", ids: [members[1]] });
  const ready = tradeStaffing(g, 0, primary, true);
  assert.equal(ready.locked, 1);
  assert.equal(ready.staffed, 1);
  assert.equal(ready.idle, 1);
  assert.equal(ready.candidates, 1);
  assert.equal(ready.contractCandidates, 1);
  assert.equal(ready.contractUnset, 1);
  assert.equal(ready.maxContractTarget, 0);
  assert.equal(contractTargetLabel(ready), "未設定");
  assert.equal(contractAdviceQuantity(ready, 16), 0);
  // A contract with unused quantity can still take spot orders, but cannot
  // accept another new contract on that same desk.
  g.economy.contracts.push({
    id: 123,
    buyer: 1,
    seller: primary,
    item: 0,
    count: 3,
    status: "active",
  });
  const partial = tradeStaffing(structuredClone(g), 0, primary, true);
  assert.equal(partial.candidates, 2);
  assert.equal(partial.contractCandidates, 1);
  assert.equal(partial.maxContractTarget, 0);
  assert.match(staffingRecord(ready), /契約専任1組/);
  delete dedicated.task.contractId;
  const available = tradeStaffing(g, 0, primary, true);
  assert.equal(available.candidates, 2);
  assert.equal(available.contractCandidates, 2);
  assert.equal(available.maxContractTarget, 8);
  assert.equal(contractTargetLabel(available), "8＋未設定あり");
  assert.equal(contractAdviceQuantity(available, 16), 8);
  const waiting = b.units.at(-1);
  waiting.task = { ...dedicated.task, count: 10 };
  const multiple = tradeStaffing(g, 0, primary, true);
  assert.equal(multiple.maxContractTarget, 10);
  assert.equal(multiple.contractUnset, 0);
  assert.equal(contractAdviceQuantity(multiple, 16), 10);
  assert.equal(contractAdviceQuantity(multiple, 5), 5);
  const copy = structuredClone(g);
  offers(g, 0, true);
  assert.deepEqual(g, copy);
  // Sales and procurement are separately measured.
  const buyer = offers(g, 0, false)[0];
  assert.equal(buyer.staffing.role, 6);
  assert.match(staffingRecord(buyer.staffing), /先方調達/);
});

import { skill } from "../src/engine/catalog.ts";
import {
  negotiate,
  clearMarkets,
  materialFlows,
} from "../src/engine/exchange.ts";
import { indexFor } from "../src/engine/indexes.ts";
test("総目標100を維持し、約定60と残り40または未達込み50を同じ枠で調達", () => {
  for (const delivered of [60, 50]) {
    const g = desk(restore(initial), { count: 100, credit: true }, 60);
    const d = pending(g);
    stop(g, primary);
    const f = g.economy.firms[primary];
    Object.assign(f.business.inventory[0], {
      qty: delivered,
      cost: 2,
      value: 2,
      book: 2 * delivered,
    });
    f.book.balance[A.Inventory] += 2 * delivered;
    f.book.balance[A.Cash] -= 2 * delivered;
    const forecast = cashPlan(g);
    assert.equal(forecast.creditOut, 180);
    assert.ok(forecast.spotCreditOut > 0);
    assert.equal(d.count, 60);
    advance(g);
    const u = g.units[0];
    assert.equal(u.task.count, 100);
    assert.equal(d.last, delivered);
    assert.equal(d.history[0].missing, 60 - delivered);
    assert.equal(
      u.trades.filter((x) => !x.contract).reduce((n, r) => n + r.count, 0),
      100 - delivered,
    );
    assert.equal(u.managed, 3);
    assert.equal(g.items[0].qty, 100);
    assert.equal(
      -g.book.balance[A.Payable],
      u.trades.reduce((n, r) => n + r.amount, 0),
    );
  }
  assert.throws(() => desk(restore(initial), { count: 50 }, 60), /総目標/);
});
test("対案受諾と更新で総目標を維持し契約の重複と上限超過を防ぐ", () => {
  let g = desk(restore(initial), { count: 100 }, 60);
  const d = g.economy.contracts.at(-1);
  d.status = "counter";
  d.count = 45;
  g = apply(g, { type: "respond", action: "accept", id: d.id });
  assert.equal(g.units[0].task.count, 100);
  g.economy.contracts.at(-1).status = "expired";
  assert.throws(
    () => apply(g, { type: "respond", action: "renew", id: d.id, count: 101 }),
    /総目標/,
  );
  g = apply(g, { type: "respond", action: "renew", id: d.id, count: 70 });
  assert.equal(g.units[0].task.count, 100);
  assert.equal(g.economy.contracts.at(-1).count, 70);
  assert.equal(
    g.economy.contracts.filter(
      (x) => x.status === "talk" && x.owner === g.controlledId,
    ).length,
    1,
  );
});
test("素材の生産後スナップショットで社内使用・契約・転売分を重複させない", () => {
  const g = restore(initial);
  const create = (name, qty, role, need, own, sell, buy, resale = false) => {
    const a = {
      ...g,
      name,
      items: [{ ...g.items[0], qty }],
      units: [{ role, inbound: 0, ids: [0] }],
    };
    return {
      state: a,
      plan: {
        needs: new Map([[0, need]]),
        sales: new Map([[0, sell]]),
        buys: new Map([[0, buy]]),
        internal: new Map([[0, own]]),
        resale: new Map(resale ? [[0, need]] : []),
      },
    };
  };
  const seller = create("供給", 120, 2, 20, 20, 60, 0),
    middle = create("卸", 0, 2, 60, 0, 60, 60, true),
    buyer = create("需要", 10, 6, 110, 110, 0, 60);
  const frame = materialFlows(g, [seller, middle, buyer], () => 0);
  frame.capture(2);
  const flow = frame.flows.get(0);
  assert.deepEqual(
    [flow.demand, flow.contractDemand, flow.contractSupply, flow.spotSupply],
    [100, 60, 60, 40],
  );
  middle.state.items[0].qty = 60;
  assert.equal(flow.spotSupply, 40);
  g.economy.trades = [
    { from: "供給", to: "卸", item: 0, qty: 60, amount: 120, week: g.week },
    { from: "卸", to: "需要", item: 0, qty: 60, amount: 180, week: g.week },
  ];
  clearMarkets(g, g.week, [], frame);
  assert.deepEqual(g.economy.markets[0].material, {
    contractDemand: 60,
    contractSupply: 60,
    spotSupply: 40,
    traded: 120,
    fulfilled: 60,
    unmet: 40,
  });
});
test("予定BOMは事業機会にのみ加算、成約・在庫・契約数量は変えない", () => {
  const g = restore(initial);
  const m = g.economy.markets[5];
  m.demand = 100;
  m.supply = 0;
  const before = indexFor(g).opportunity[0];
  (g.economy.firms[0].business.management ??= {
    specialty: "製造",
    events: [],
  }).project = { market: 5, name: "新規" };
  invalidateIndex(g);
  const copy = structuredClone(g);
  assert.ok(indexFor(g).opportunity[0] > before);
  assert.deepEqual(g, copy);
});

test("売り手の目標100個。約定60個と同一社のスポット40個に双方が計3ptを使う", () => {
  const company = offers(initial, 5, false)[0].company;
  const g = desk(
    restore(initial),
    { buy: false, company, item: 5, count: 100, backups: [] },
    60,
  );
  const d = pending(g);
  d.price = 15;
  playerPost(g, A.Inventory, A.Cash, 500);
  Object.assign(g.items[5], { qty: 100, book: 500, cost: 5, value: 5 });
  const b = g.economy.firms[company].business;
  const ids = b.units.flatMap((u) => u.ids);
  const purchasing = {
    role: 6,
    ids: [ids.pop()],
    task: {
      role: 6,
      buy: true,
      item: 5,
      company: g.controlledId,
      review: 99,
      count: 100,
    },
  };
  b.units = [
    purchasing,
    ...ids.slice(0, 10).map((id) => {
      g.people[id].skills[3] = 84;
      g.economy.profiles[id].experience = 0;
      return {
        role: 3,
        ids: [id],
        task: { role: 3, list: [5], rate: 120, name: "店" + id },
      };
    }),
  ];
  for (const t of b.units)
    for (const id of t.ids)
      g.economy.profiles[id].familiarity = {
        [t.role]: { スマートフォン: 100 },
      };
  const buyer = firmState(g, company);
  for (let i = 0; i < 10; i++) install(buyer, retail);
  advance(g);
  const sales = g.economy.trades.filter(
    (t) => t.from === g.name && t.week === g.week - 1,
  );
  assert.deepEqual(
    sales.map((t) => [t.contractId, t.qty]),
    [
      [d.id, 60],
      [undefined, 40],
    ],
  );
  assert.equal(g.items[5].qty, 0);
  assert.deepEqual([purchasing.managed, g.units[0].managed], [3, 3]);
  assert.equal(d.amount, 900);
  assert.equal(
    g.history.at(-1).sales,
    sales.reduce((n, t) => n + t.amount, 0),
  );
  assert.equal(
    g.book.balance.reduce((n, v) => n + v, 0),
    0,
  );
});
test("NPCが自発的に販路を開拓し、実績を基に売り手から商談する", () => {
  const g = world("検証", 2026, "test", { companies: 20 });
  for (let i = 0; i < 104; i++) advance(g);
  const sellers = g.economy.contracts.filter(
    (d) => d.owner === d.seller && d.delivered > 0,
  );
  assert.ok(sellers.length > 0);
  assert.ok(sellers.every((d) => d.delivered <= d.due && d.count > 0));
  assert.ok(
    g.economy.firms.some((f) =>
      f.business.units.some((u) => u.inbound != null && u.task?.role === 2),
    ),
  );
});

function append(g, item, extra = {}, terms) {
  const company = offers(g, item, true, 60).find((q) => q.accepted)?.company;
  return apply(g, {
    type: "editTask",
    index: 0,
    line: lines(g.units[0].task).length,
    task: {
      label: "追加",
      role: 6,
      item,
      buy: true,
      company,
      count: 2,
      ...extra,
    },
    terms,
  });
}
test("単品の旧割当を残して追加し、品目別に契約・解除・クラウド復元", async () => {
  const single = desk(restore(initial), {}, true);
  const g = append(single, 1, { safety: 30 }, { price: 5, term: 13 });
  assert.equal(lines(single.units[0].task).length, 1);
  assert.equal(g.units.length, 1);
  assert.equal(lines(g.units[0].task).length, 2);
  assert.throws(() => append(g, 1));
  assert.throws(() => append(g, 2, { safety: -1 }));
  assert.throws(() => apply(g, { type: "release", index: 0 }));
  const back = await decode({ state: await encode(g), revision: 1 });
  assert.deepEqual(back.units[0].task, g.units[0].task);
  assert.equal(back.seed, g.seed);
  const id = g.units[0].task.more[0].contractId;
  const closed = apply(back, { type: "respond", id, action: "close" });
  assert.deepEqual(closed.units[0].task, single.units[0].task);
  assert.equal(lines(back.units[0].task).length, 2);
});

import { allocateOrders, customer } from "../src/engine/allocation.ts";
test("既存顧客と新規顧客に配分し、同一注文を反転しても既存枠は変わらない", () => {
  const run = (week, reverse) => {
    const out = [];
    function* order(buyer, regular) {
      const cap = yield {
        seller: 0,
        buyer,
        item: 0,
        regular,
        stock: 12,
        want: 12,
        score: 10,
      };
      out.push([buyer, cap]);
    }
    const jobs = [order(1, false), order(2, true)];
    allocateOrders(reverse ? jobs.reverse() : jobs, week);
    return out;
  };
  assert.deepEqual(run(1, false), [
    [2, 8],
    [1, 4],
  ]);
  assert.deepEqual(run(1, true), run(1, false));
  assert.deepEqual(run(5, true), [
    [1, 4],
    [2, 8],
  ]);
});
test("安全在庫と週次仕入上限を分離して、余剰・確保済み分を控除", () => {
  const g = desk(restore(initial), { count: 20, safety: 30 }, 10);
  pending(g);
  g.items[0].qty = 30;
  g.units.push({
    role: 2,
    ids: [1],
    task: { role: 2, buy: false, item: 0, count: 20 },
  });
  let p = productionPlan(g);
  assert.equal(p.needs.get(0), 50);
  assert.equal(p.orders.get(0), 10);
  assert.equal(purchaseRoom(g, p, 0, 2), 10);
  g.items[0].qty = 55;
  assert.equal(productionPlan(g).orders.get(0), 0);
  g.units[0].task.safety = "auto";
  assert.equal(productionPlan(g).safety.get(0), 10);
});

test("2品目の契約を優先し、残った管理枠で1品目だけをスポット補充する", async () => {
  let g = desk(restore(initial), { count: 2, backups: [] }, true);
  pending(g);
  g = append(g, 1, {}, { price: 5, term: 13 });
  pending(g);
  g = append(append(g, 2), 3);
  g.people[0].skills[6] = 0;
  const replay = await decode({ state: await encode(g), revision: 1 });
  for (const state of [g, replay]) {
    advance(state);
    const u = state.units[0];
    assert.equal(u.managed, 4);
    assert.equal(u.usage[0], 1);
    assert.equal(u.usage[1], 1);
    assert.deepEqual(
      u.trades.filter((r) => r.contract).map((r) => r.item),
      [0, 1],
    );
    assert.equal(u.trades.filter((r) => !r.contract && r.count > 0).length, 1);
    assert.equal(
      state.book.balance.reduce((a, b) => a + b, 0),
      0,
    );
  }
  assert.deepEqual(g.economy.trades, replay.economy.trades);
  assert.equal(g.seed, replay.seed);
});
test("単発・期限外の成約は継続枠にならず、赤字条件では優先を解除", () => {
  const g = restore(initial);
  const buyer = 0,
    seller = 1;
  const check = (weeks, price = 10) => {
    g.economy.trades = weeks.map((w) => ({
      week: g.week - w,
      item: 0,
      from: g.companies[seller].name,
      to: g.companies[buyer].name,
      qty: 3,
      amount: 30,
    }));
    invalidateIndex(g);
    g.items[0].cost = 6;
    return customer(
      { state: g, id: seller },
      { state: { book: g.economy.firms[buyer].book }, id: buyer },
      0,
      0,
      price,
    ).regular;
  };
  assert.equal(check([1]), false);
  assert.equal(check([1, 2, 14]), false);
  assert.equal(check([1, 2, 13]), true);
  assert.equal(check([1, 2, 3], 3), false);
});
