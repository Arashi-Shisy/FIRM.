import { productionPlan, purchaseRoom, type Plan } from "./planning";
import { recordAssignments } from "./careers";
import { addLots, recordWeek, type Origin } from "./lifecycle";
import { design } from "./design";
import {
  A,
  assets,
  carrying,
  closeBook,
  playerBook,
  playerPost,
  settle,
  sell,
} from "./accounting";
import type { Game, Item, Unit, Task } from "./types";
import type { Group } from "./economy";
import { entrant } from "./economy";
import { materials, roles, skill } from "./catalog";
import { indexFor, shareIndex } from "./indexes";
import { execute } from "./operations";
import { clearMarkets, negotiate, receive } from "./exchange";

// Corporate state is persisted sparsely. Catalogue definitions are shared only
// during a turn. No world, employee or market arrays are copied into a save.
export interface Business {
  listed?: number;
  proceeds?: number;
  shares?: number[];
  known?: number[];
  units: Unit[];
  groups: Group[];
  inventory: Record<number, Item>;
  brand: number;
  bank: number;
}
export interface Company {
  id: number;
  state: Game;
  employees: number[];
  output: Map<number, number>;
  plan?: Plan;
  controller: "human" | "policy";
}
export function categoryOf(c: Company, id: number) {
  const x = c.state.items[id];
  return x.own ? indexFor(c.state).categories.get(x.category!)! : id;
}
function catalogue(g: Game) {
  return g.items
    .filter((p) => !p.own)
    .map(
      ({ name, price, q, inputs, component, mat, group }) =>
        ({
          name,
          price,
          q,
          ...(inputs ? { inputs } : {}),
          ...(component ? { component } : {}),
          ...(mat ? { mat } : {}),
          ...(group ? { group } : {}),
        }) as Item,
    );
}
export function initializeBusinesses(g: Game, seed = false) {
  g.controlledId ??= g.companies.length;
  const firms = g.economy.firms;
  if (firms.every((f) => f.business)) return;
  const originalSeed = g.seed;
  const base = catalogue(g);
  const required = base.map(() => 0),
    sellers = base.map(() => 0);
  for (const f of firms)
    for (const id of f.products) {
      sellers[id]++;
      if (!base[id].mat)
        for (const part of materials(base[id]))
          required[part.id] += part.count * 10;
    }
  for (const [id, p] of base.entries())
    if (p.component || (!p.mat && required[id]))
      for (const part of materials(p))
        required[part.id] += required[id] * part.count;
  const staff = firms.map(() => [] as number[]);
  g.economy.profiles.forEach((p, id) => {
    if (p.employer != null) staff[p.employer].push(id);
  });
  firms.forEach((f, i) => {
    if (f.business) return;
    const b: Business = {
      units: [],
      inventory: {},
      groups: [],
      brand: 45 + f.plants * 3,
      bank: 0,
    };
    f.business = b;
    const add = (task: Task) =>
      b.units.push({
        role: task.role,
        task,
        name: roles[task.role] + " " + (b.units.length + 1),
        ids: [],
      });
    const needs = new Map<number, number>(),
      list: number[] = [];
    let next = base.length;
    for (const id of f.products) {
      const p = base[id];
      const sku = p.mat ? id : next++;
      if (!p.mat) {
        const focus =
          f.ceo.strategy === "技術重視"
            ? 3
            : f.ceo.strategy === "販路重視"
              ? -3
              : 0;
        const spec = design(p, f.tech, focus);
        b.inventory[sku] = {
          ...p,
          ...(seed ? { price: spec.price, efficiency: spec.efficiency } : {}),
          own: true,
          category: p.name,
          name: g.companies[i].name + " " + p.name,
          launched: g.week - 13 - ((i + id) % 52),
          q: seed ? spec.q : f.tech,
          version: 1,
        };
        list.push(sku);
      }
      const lines = p.mat
        ? Math.max(1, Math.ceil(required[id] / Math.max(1, sellers[id]) / 8))
        : 1 + Math.ceil(required[id] / Math.max(1, sellers[id]) / 10);
      for (let j = 0; j < lines; j++)
        add({ role: 1, item: sku, label: p.name + " 生産" });
      for (const m of materials(p))
        needs.set(m.id, (needs.get(m.id) ?? 0) + m.count * lines);
    }
    for (const [item, n] of needs)
      if (!f.products.includes(item)) {
        for (let j = 0; j < Math.ceil(n * 1.25); j++)
          add({
            role: 2,
            item,
            company: -1,
            buy: true,
            count: 10,
            credit: true,
            label: base[item].name + " 仕入",
          });
      }
    for (const id of g.companies[i].buys ?? [])
      if (!base[id].mat && !needs.has(id)) list.push(id);
    if (list.length && b.inventory[list[0]]?.own)
      add({
        role: 0,
        item: list[0],
        effort: f.ceo.strategy === "技術重視" ? 2 : 1,
        label: "製品改良",
      });
    const owned = list.filter((id) => b.inventory[id]?.own);
    const stores = Array.from(
      { length: Math.max(1, Math.ceil(owned.length * 0.7)) },
      () => [] as number[],
    );
    list.forEach((id, j) => stores[j % stores.length].push(id));
    stores.forEach((items, j) => {
      if (items.length)
        add({
          role: 3,
          list: items,
          rate: 120,
          name: "直営" + (j + 1),
          label: "直営" + (j + 1),
        });
    });
    for (const [key, [qty, book]] of Object.entries(f.book.stock)) {
      if (!qty) continue;
      const old = base[+key];
      if (!old) throw Error("旧在庫の品目が不明です");
      const target =
        list.find((id) => b.inventory[id]?.category === old.name) ?? +key;
      b.inventory[target] = {
        ...(b.inventory[target] ?? old),
        qty,
        book,
        cost: book / qty,
        value: book / qty,
      };
    }
    while (staff[i].length < b.units.length) {
      staff[i].push(g.people.length);
      entrant(g, i);
    }
    staff[i].forEach((id, j) => {
      const unit = b.units[j % b.units.length];
      if (unit) unit.ids.push(id);
    });
  });
  if (!seed) g.seed = originalSeed;
}

export function firmState(
  g: Game,
  i: number,
  week = g.week,
  base = catalogue(g),
): Game {
  const f = g.economy.firms[i],
    b = f.business!;
  const items = base.slice();
  for (const [id, p] of Object.entries(b.inventory)) items[+id] = p;
  for (const u of b.units) {
    const t = u.task ?? u.vacancy;
    if (t?.role === 1 && items[t.item] === base[t.item])
      items[t.item] = { ...base[t.item] };
  }
  return {
    ...g,
    week,
    name: g.companies[i].name,
    items,
    units: b.units,
    book: f.book,
    brand: b.brand,
    stock: f.price,
    cash: f.book.balance[A.Cash],
    debt: f.debt,
    economy: {
      ...g.economy,
      groups: b.groups,
      bank: b.bank,
      listed: b.listed,
      proceeds: b.proceeds ?? 0,
    },
  };
}
export function companiesForWeek(g: Game, week: number) {
  const lookup = indexFor(g, week),
    base = catalogue(g);
  const staff = g.companies.map(() => [] as number[]);
  const own: number[] = [];
  for (const [id, p] of g.economy.profiles.entries()) {
    if (g.people[id].hired) own.push(id);
    else if (p.employer != null) staff[p.employer].push(id);
  }
  const companies: Company[] = [];
  function add(state: Game, id: number, employees: number[]) {
    const output = new Map<number, number>();
    shareIndex(state, lookup);
    const c: Company = {
      state,
      id,
      employees,
      output,
      controller: g.controlledId === id ? "human" : "policy",
    };
    for (const u of state.units)
      if (u.task?.role === 1)
        output.set(categoryOf(c, u.task.item), u.task.item);
    companies.push(c);
  }
  for (const i of g.economy.firms.keys()) {
    add(firmState(g, i, week, base), i, staff[i]);
  }
  if (week === g.week) {
    g.book ??= playerBook(g);
    add(g, g.companies.length, own);
  }
  return companies;
}
export function transfer(
  seller: Company,
  buyer: Company,
  sku: number,
  n: number,
  price: number,
  credit: boolean,
) {
  const from = seller.state,
    to = buyer.state,
    x = from.items[sku],
    amount = n * price;
  if (
    from === to ||
    seller.id === buyer.id ||
    !x ||
    x.life?.salesEnd != null ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(price) ||
    price < 1 ||
    !Number.isSafeInteger(amount) ||
    from.book?.failed != null ||
    to.book?.failed != null ||
    (x.qty ?? 0) < n ||
    (!credit && to.cash < amount)
  )
    return false;
  const id = categoryOf(seller, sku);
  if (!to.items[id]) return false;
  const target = (to.items[id] = { ...to.items[id] });
  const lots: Origin[] = x.own ? [{ company: seller.id, sku, qty: n }] : [];
  sell(from, x, n, amount, credit, undefined, lots);
  if (lots.length) addLots(target, lots);
  playerPost(to, A.Inventory, credit ? A.Payable : A.Cash, amount);
  receive(target, n, price, x.quality ?? x.q);
  target.supplier = seller.id;
  from.economy.trades.push({
    week: from.week,
    from: from.name,
    to: to.name,
    item: seller.id === from.companies.length ? sku : id,
    qty: n,
    amount,
    credit,
  });
  return true;
}
function plan(c: Company) {
  const g = c.state;
  const available = new Set(c.employees);
  for (const a of g.economy.groups)
    if (a.manager != null) available.delete(a.manager);
  for (const u of g.units) u.ids = u.ids.filter((id) => available.delete(id));
  const free = [...available];
  const donors = g.units.filter((u) => u.ids.length > 1);
  for (const u of g.units)
    if (!u.ids.length && u.vacancy) {
      const donor = donors.at(-1);
      const id = free.pop() ?? donor?.ids.pop();
      if (id == null) break;
      if (donor?.ids.length === 1) donors.pop();
      u.ids.push(id);
      u.task = u.vacancy;
      delete u.vacancy;
    }
}
// Give a profitable sell-out its own shop and consolidate the slower lines.
function rebalanceStores(g: Game) {
  const stores = g.units.flatMap((u) =>
    u.ids.length && u.task?.role === 3 ? [u.task] : [],
  );
  if (stores.length < 2) return;
  let best = 0,
    focus = -1;
  let source: (typeof stores)[number] | undefined;
  for (const store of stores) {
    if (store.list.length < 2) continue;
    for (const id of store.list) {
      const p = g.items[id],
        w = p.weekly;
      if (!p.own || p.qty || !w?.sold) continue;
      const gross = w.revenue - (w.cost ?? 0);
      if (gross > best) {
        best = gross;
        focus = id;
        source = store;
      }
    }
  }
  if (!source) return;
  const other = stores.find(
    (t) =>
      t !== source &&
      t.list.length < 4 &&
      !t.list.includes(focus) &&
      t.list.some((id) => (g.items[id].qty ?? 0) > 3),
  );
  if (!other) return;
  const rest = source.list.filter((id) => id !== focus);
  if (rest.length + other.list.length > 6) return;
  other.list = [...new Set([...other.list, ...rest])];
  source.list = [focus];
}
function review(c: Company) {
  const g = c.state,
    f = g.economy.firms[c.id];
  const tight = g.cash < c.employees.length * 12;
  const loss = (f?.history.at(-1)?.profit ?? 0) < 0;
  let candidate: number | undefined,
    gap = 0;
  for (const u of g.units) {
    const t = u.task;
    if (t?.role !== 1 || !u.ids.length) continue;
    const x = g.items[t.item];
    if (!x.own) continue;
    const m = g.economy.markets[categoryOf(c, t.item)];
    if (!m) continue;
    const sold = x.weekly?.sold ?? 0,
      stock = x.qty ?? 0;
    const share = x.life?.rows.at(-1)?.[6] ?? 0;
    const weak = share < 80 / Math.max(1, m.products.length);
    const excess = stock > Math.max(3, sold * 2);
    t.target = excess
      ? 0
      : tight || loss || weak
        ? Math.max(2, sold + 1)
        : Math.max(4, sold + 2);
    if (weak && m.tech - x.q > gap && x.life?.salesEnd == null) {
      gap = m.tech - x.q;
      candidate = t.item;
    }
  }
  if ((g.week + c.id) % 4) return;
  rebalanceStores(g);
  for (const u of g.units) {
    const t = u.task;
    if (t?.role === 3) {
      const stocked = t.list.filter((id) => (g.items[id].qty ?? 0) > 0);
      const surplus = stocked.some(
        (id) =>
          (g.items[id].qty ?? 0) > 2 * (g.items[id].weekly?.sold ?? 0) + 3,
      );
      t.rate = Math.max(
        100,
        Math.min(
          155,
          t.rate + (surplus || tight ? -5 : loss || !stocked.length ? 4 : 0),
        ),
      );
      const margin = (id: number) => {
        const x = g.items[id],
          w = x.weekly;
        return (
          (w?.revenue ?? 0) -
          (w?.cost ?? 0) -
          (x.qty ?? 0) * (x.cost ?? 0) * 0.05
        );
      };
      t.list.sort((a, b) => margin(b) - margin(a));
    }
    if (
      u.role === 0 &&
      (!t || (t.role === 0 && t.done)) &&
      candidate != null &&
      !tight &&
      !loss &&
      u.ids.length
    ) {
      u.task = {
        role: 0,
        item: candidate,
        effort: gap > 15 ? 2 : 1,
        label: g.items[candidate].name + " 改良",
      };
      candidate = undefined;
    }
  }
}
type Trade = Extract<Task, { role: 2 }>;
function order(all: Company[], c: Company, t: Trade, s: number) {
  const g = c.state,
    id = categoryOf(c, t.item);
  if (c.controller === "policy" && t.buy) {
    const options = indexFor(g).sellers[id];
    let best = -Infinity;
    t.company = -1;
    for (const j of options) {
      const peer = all[j],
        sku = peer.output.get(id);
      if (j === c.id || sku == null || peer.state.book?.failed != null)
        continue;
      const stock = peer.state.items[sku].qty ?? 0;
      if (!stock) continue;
      const q = negotiate(g, { ...t, company: j }, s);
      const score =
        Math.min(stock, t.count) * 3 -
        q.price +
        q.quality * 0.05 +
        q.credit * 0.02 -
        q.delivery +
        q.history * 0.01;
      if (score > best) {
        best = score;
        t.company = j;
      }
    }
  }
  const peer = all[t.company];
  if (!peer || peer === c || peer.state.book?.failed != null)
    return "取引先なし";
  const offer = negotiate(g, t, s, g.week, peer);
  if (!t.buy && !offer.capacity) return "先方の在庫充足・資金枠なし";
  if (!offer.accepted) return "交渉不成立";
  const [seller, buyer] = t.buy ? [peer, c] : [c, peer];
  const sku = t.buy ? seller.output.get(id) : t.item;
  if (sku == null) return "供給なし";
  const room = purchaseRoom(buyer.state, buyer.plan!, id, offer.price);
  if (!room) return "仕入資金不足";
  const n = Math.min(
    room,
    t.count,
    3 + Math.floor(s / 12),
    offer.capacity,
    seller.state.items[sku].qty ?? 0,
  );
  if (!n) return "販売在庫なし";
  if (!transfer(seller, buyer, sku, n, offer.price, !!t.credit))
    return "仕入資金不足";
  return (t.buy ? "仕入 " : "売却 ") + n + " 個 / " + n * offer.price + "万円";
}
function depth(p: Item): number {
  if (p.mat) return p.component ? 1 : 0;
  return (p.category ?? p.name) === "ホームシアター" ? 3 : 2;
}
export function operate(g: Game, week: number) {
  const all = companiesForWeek(g, week);
  const phases = Array.from({ length: 10 }, () => [] as (() => void)[]);
  for (const c of all) {
    const a = c.state,
      b = a.book!;
    if (b.failed != null) continue;
    if (c.controller === "policy") plan(c);
    if (a !== g && a.units.some((u) => u.task?.role === 4)) {
      const known = new Set(g.economy.firms[c.id].business!.known);
      a.people = g.people.map((p, i) => ({
        ...p,
        known: known.has(i),
        hired: g.economy.profiles[i].employer === c.id,
      }));
    }
    settle(b);
    playerPost(
      a,
      A.Wages,
      A.Cash,
      c.employees.reduce((v, i) => v + g.people[i].salary, 0),
    );
    playerPost(
      a,
      A.Interest,
      A.Cash,
      Math.ceil((a.debt * (g.economy.rate - 3 * a.economy.bank)) / 10000),
    );
    if (c.controller === "policy" && week > 0) review(c);
    const schedule = (c.plan = productionPlan(a));
    if (schedule.maintenance)
      playerPost(a, A.Admin, A.Cash, schedule.maintenance);
    for (const x of a.items)
      if (a === g || x.own || x.qty || x.weekly)
        x.weekly = { sold: 0, revenue: 0 };
    for (const u of a.units) {
      const t = u.task;
      if (!t || !u.ids.length || t.role === 3) continue;
      const stage =
        t.role === 1
          ? 1 + depth(a.items[t.item]) * 2
          : t.role === 2
            ? t.buy
              ? 2 + depth(a.items[t.item]) * 2
              : 9
            : 0;
      phases[stage].push(() => {
        if (
          t.role === 2 &&
          t.buy &&
          (a.items[t.item].qty ?? 0) >= (schedule.needs.get(t.item) ?? 0)
        ) {
          u.status = "在庫充足";
          return;
        }
        const score = skill(a, u);
        u.status =
          t.role === 2
            ? order(all, c, t, score)
            : execute(a, t, score, u.ids, schedule.limits.get(u));
      });
    }
  }
  for (const phase of phases) for (const run of phase) run();
  clearMarkets(g, week, all);
  recordWeek(g, all, week);
  for (const c of all) {
    const a = c.state,
      b = a.book!;
    if (b.failed != null) continue;
    if (week > 0) recordAssignments(a, c.id);
    const result = closeBook(b, week);
    a.cash = b.balance[A.Cash];

    for (const x of a.items) if (x.ad) x.ad--;
    if (a.economy.announcement) {
      const issue = g.economy.exchange?.[c.id];
      if (issue) {
        issue.ir = { week, ...a.economy.announcement };
      }
      delete a.economy.announcement;
    }
    if (a === g) continue;
    const f = g.economy.firms[c.id],
      business = f.business!;
    if (week > 0) {
      const tenure = (f.ceo.tenure ??= { from: week, to: week, peak: 0 });
      tenure.to = week;
      tenure.peak = Math.max(tenure.peak, c.employees.length);
    }
    if (a.people !== g.people)
      business.known = a.people.flatMap((p, i) => (p.known ? [i] : []));
    business.brand = a.brand;
    business.inventory = {};
    b.stock = {};
    f.lastSales.fill(0);
    for (const [id, x] of a.items.entries()) {
      if (x.own || x.qty || x.ad || x.weekly?.sold) business.inventory[id] = x;
      if (x.qty) b.stock[id] = [x.qty, carrying(x)];
      const sold = x.weekly?.sold ?? 0;
      if (sold) {
        const k = categoryOf(c, id);
        f.sold[k] += sold;
        f.lastSales[k] += sold;
      }
    }
    f.assets = assets(b.balance);
    f.price = a.stock;
    f.debt = a.debt;
    if (week > 0 && week % 52 === 0) f.ceo.age++;
    f.history.push({
      week,
      sales: result.sales,
      profit: result.net,
      price: f.price,
    });
    if (f.history.length > 52) f.history.shift();
  }
}
