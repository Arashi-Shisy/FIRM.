import {
  A,
  carrying,
  liabilities,
  post,
  put,
  take,
  sell,
  ship,
  playerPost,
} from "./accounting";
import { indexFor } from "./indexes";
import {
  materials,
  skill,
  groups,
  motorId,
  motor,
  theaterId,
  theater,
} from "./catalog";
import type { Game, Item } from "./types";

export const segments = [
  "価格重視",
  "性能重視",
  "ブランド重視",
  "最新製品重視",
];
export interface Product {
  previousShare?: number;
  previousRank?: number;
  name: string;
  maker: string;
  price: number;
  performance: number;
  reliability: number;
  brand: number;
  awareness: number;
  age: number;
  supply: number;
  sold: number;
  bySegment: number[];
}
export interface Market {
  id: number;
  size: number;
  growth: number;
  demand: number;
  supply: number;
  average: number;
  elasticity: number;
  tech: number;
  season: number;
  preference: number[];
  products: Product[];
  history: number[];
}
type Order = {
  item: number;
  company: number;
  buy: boolean;
  count?: number;
  margin?: number;
};
const bound = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
const round = (n: number) => Math.round(n * 100) / 100;
const category = (g: Game, id: number) =>
  g.items[id].own
    ? g.items.findIndex((p) => p.name === g.items[id].category)
    : id;
export function receive(p: Item, n: number, cost: number, quality: number) {
  p.book = carrying(p) + Math.round(n * cost);
  const old = p.qty ?? 0;
  const blend = (a: number, b: number) => round((old * a + n * b) / (old + n));
  p.value = blend(p.value ?? p.cost ?? p.price, cost);
  p.cost = blend(p.cost ?? p.price, cost);
  p.quality = blend(p.quality ?? p.q, quality);
  p.qty = old + n;
}
export function upgradeCatalog(g: Game) {
  const e = g.economy;
  function insert(index: number, item: Item, sellers: number[]) {
    g.items.splice(index, 0, item);
    const shift = (id: number) => (id >= index ? id + 1 : id);
    for (const { task } of g.units)
      if (task) {
        if (task.item != null) task.item = shift(task.item);
        if (task.role === 3) task.list = task.list.map(shift);
      }
    if (!e) return;
    for (const t of e.trades) t.item = shift(t.item);
    e.prices.splice(index, 0, 100);
    e.firms.forEach((f, i) => {
      if (sellers.includes(i)) f.products.push(index);
      f.sold.splice(index, 0, 0);
      f.lastSales.splice(index, 0, 0);
    });
  }
  if (!g.items[motorId]?.component) insert(motorId, motor(), [0, 1, 4]);
  if (g.items[theaterId]?.own || g.items[theaterId]?.name !== "ホームシアター")
    insert(theaterId, theater(), [0, 3]);
}
export function upgradeMarkets(g: Game) {
  upgradeCatalog(g);
  g.economy.markets ??= [];
  for (const p of g.items)
    if (p.qty) {
      p.cost ??= p.price;
      p.value ??= p.cost;
      p.quality ??= p.q;
    }
}
function baseCost(g: Game, id: number): number {
  const p = g.items[id];
  if (p.mat && !p.component) return 2;
  return materials(p).reduce(
    (sum, m) =>
      sum + m.count * (g.economy.markets[m.id]?.average ?? g.items[m.id].price),
    1,
  );
}
function pressure(m?: Market) {
  return m
    ? bound(
        (m.demand - m.supply) / Math.max(1, m.demand + m.supply),
        -0.65,
        0.65,
      )
    : 0;
}
function supplier(g: Game, item: number, company: number, week: number) {
  const f = g.economy.firms[company],
    p = g.items[item];
  const quality = Math.round(30 + f.tech * 0.55);
  const capacity = p.component
    ? f.plants * 4
    : p.mat
      ? 70 + f.plants * (item === 0 ? 90 : item === 1 ? 74 : 40)
      : 10 + f.plants * 3;

  const lookup = indexFor(g, week);
  const history = lookup.sales.get(item * g.companies.length + company);
  const sold = (history?.qty ?? 0) / 13;
  const inventory = Math.max(0, capacity - sold);
  const credit = bound(
    Math.round(100 * (1 - liabilities(f.book.balance) / Math.max(1, f.assets))),
    10,
    100,
  );
  const delivery = 1 + ((company + item) % 4);
  const cost =
    p.mat && !p.component ? Math.max(2, p.price * 0.7) : baseCost(g, item);
  const margin = 0.12 + (company % 3) * 0.035;
  const market = g.economy.markets[item];
  const reference = market?.average ?? p.price;
  const competition = lookup.rates[item].flatMap((i) =>
    i !== company
      ? [((cost * 1.2 * 0.4 + reference * 0.6) * g.companies[i].rate) / 100]
      : [],
  );
  const competing = competition.length ? Math.min(...competition) : reference;
  const ask =
    (cost * (1 + margin) * 0.4 +
      reference * 0.32 +
      competing * 0.14 +
      p.price * 0.14) *
    (g.companies[company].rate / 100) *
    (1 +
      0.23 * pressure(market) -
      (0.05 * inventory) / capacity +
      (0.04 * sold) / capacity -
      (credit < 50 ? 0.08 : 0));
  return {
    quality,
    capacity,
    delivery,
    credit,
    ask: bound(ask, p.price * 0.45, p.price * 2.5),
    history: history?.count ?? 0,
  };
}
export function negotiate(g: Game, t: Order, ability = 60, week = g.week) {
  const id = category(g, t.item),
    p = g.items[t.item],
    m = g.economy.markets[id];
  const seller = supplier(g, id, t.company, week);
  const volume = Math.min(t.count ?? 10, seller.capacity);
  const buyer = g.economy.firms[t.company];
  const relation =
    indexFor(g, week).relations.get(t.item * g.companies.length + t.company) ??
    0;
  const leverage = bound((ability - 60) / 550 + relation * 0.003, -0.1, 0.16);
  const average = m?.average ?? p.price;
  const quality = p.quality ?? p.q;
  const demand = bound(1 + 0.3 * pressure(m), 0.75, 1.25);
  const bid =
    (average * 0.55 + p.price * 0.45) *
    (1 + (quality - 60) / 350 + (p.ad ?? 0) / 400 + g.brand / 1000) *
    demand *
    (g.companies[t.company].rate / 100);
  const inventory = (p.qty ?? 0) / Math.max(1, volume);
  const cost = p.cost ?? baseCost(g, id);
  const ask =
    (cost * (1 + (t.margin ?? 20) / 100) * 0.45 +
      average * 0.35 +
      seller.ask * 0.2) *
    (1 -
      Math.min(0.13, inventory * 0.01) +
      (g.cash < 100 ? -0.06 : 0) +
      Math.min(0.06, relation * 0.006));
  const buyPrice =
    seller.ask *
    (1 -
      leverage -
      0.03 * Math.min(1, volume / seller.capacity) +
      0.001 * (seller.quality - 60));
  const sellPrice = (ask * 0.35 + bid * 0.65) * (1 + leverage);
  const price = Math.max(1, Math.round(t.buy ? buyPrice : sellPrice));
  const capacity = t.buy
    ? seller.capacity
    : Math.min(10 + buyer.plants * 2, Math.floor(buyer.assets / price));
  return {
    ...seller,
    capacity,
    price,
    accepted: t.buy || (ask <= bid * 1.55 && capacity > 0),
  };
}

interface Listing extends Product {
  settle: (qty: number) => void;
}
function allocate(products: Listing[], demand: number, m: Market) {
  let assigned = 0;
  for (let k = 0; k < 4; k++) {
    let left =
      k === 3 ? demand - assigned : Math.floor(demand * m.preference[k]);
    assigned += left;
    const scores = products.map((p) => {
      const value = [
        (-p.price / m.average) * 2.6,
        p.performance / 32,
        p.brand / 25,
        3 / (1 + p.age / 13),
      ][k];
      return Math.exp(
        bound(
          value +
            p.reliability / 150 +
            p.awareness / 120 -
            (p.price / m.average) * m.elasticity * 0.4,
          -12,
          12,
        ),
      );
    });
    while (left > 0) {
      const total = scores.reduce(
        (s, v, i) => s + (products[i].sold < products[i].supply ? v : 0),
        0,
      );
      if (!total) break;
      const n = left;
      let best = -1;
      products.forEach((p, i) => {
        if (p.sold >= p.supply) return;
        if (best < 0 || scores[i] > scores[best]) best = i;
        const qty = Math.min(
          p.supply - p.sold,
          Math.floor((n * scores[i]) / total),
        );
        p.sold += qty;
        p.bySegment[k] += qty;
        left -= qty;
      });
      if (left === n) {
        const p = products[best];
        p.sold++;
        p.bySegment[k]++;
        left--;
      }
    }
  }
}
function preferences(name: string, week: number) {
  const group = Math.max(
    0,
    Object.values(groups).findIndex((s) => s.split(" ").includes(name)),
  );
  const weights = [
    [18, 36, 18, 28],
    [36, 36, 18, 10],
    [23, 12, 42, 23],
    [47, 24, 21, 8],
    [19, 32, 35, 14],
  ][group] ?? [25, 25, 25, 25];
  const adjusted = weights.map(
    (v, i) => v + 3 * Math.sin(week / 9 + i + name.length),
  );
  return adjusted.map((v) => v / adjusted.reduce((a, b) => a + b));
}

export function productStats(g: Game, x: Item) {
  return {
    performance: x.q,
    reliability: Math.round(x.quality ?? x.q),
    brand: x.own ? g.brand : 60,
    awareness: Math.min(100, 35 + (x.ad ?? 0) * 2 + g.brand * 0.3),
  };
}
export function clearMarkets(g: Game, week: number) {
  const e = g.economy;
  const lookup = indexFor(g, week);
  const remaining = g.items.map((x) => x.qty ?? 0);
  const stores =
    week === g.week
      ? g.units.filter((u) => u.ids.length && u.task?.role === 3)
      : [];
  const launchCount = new Map<string, number>();
  for (const x of g.items)
    if (x.category && x.launched === week)
      launchCount.set(x.category, (launchCount.get(x.category) ?? 0) + 1);
  const totals = stores.map(() => 0);
  const trades = e.trades.filter((t) => t.week === week);
  const volumes = e.firms.map((f, i) =>
    Math.min(f.plants * 3, Math.ceil(lookup.staff[i].productivity * 2)),
  );
  const planned = g.items.map(() => 0);
  for (const [i, f] of e.firms.entries())
    for (const id of f.products)
      if (!g.items[id].mat)
        for (const m of materials(g.items[id]))
          planned[m.id] += volumes[i] * m.count;
  // Reserve upstream production for components and finished goods used as inputs.
  const intermediate = g.items.flatMap((p, id) =>
    planned[id] && materials(p).length ? [id] : [],
  );
  for (const id of intermediate)
    for (const m of materials(g.items[id]))
      planned[m.id] += Math.ceil(1.12 * planned[id]) * m.count;
  const quota = (id: number, i: number) =>
    Math.ceil((planned[id] * 1.12 * e.firms[i].plants) / lookup.plants[id]);
  const available = e.firms.map((f, i) => {
    const capacity = new Int32Array(g.items.length);
    for (const id of f.products)
      capacity[id] = Math.max(quota(id, i), supplier(g, id, i, week).capacity);
    return capacity;
  });
  // Fill raw materials on demand. A supplier can subcontract shortfalls
  // on immediate player orders before the weekly production run.
  function source(i: number, id: number, n: number) {
    const b = e.firms[i].book;
    const missing = n - (b.stock[id]?.[0] ?? 0);
    if (missing <= 0) return;
    const cost = Math.round(missing * baseCost(g, id));
    post(b, A.Inventory, A.Cash, cost);
    put(b, id, missing, cost);
  }
  for (const t of trades) {
    const seller = lookup.ids.get(t.from),
      buyer = lookup.ids.get(t.to);
    const amount = t.amount ?? 0;
    if (seller != null) {
      source(seller, t.item, t.qty);
      ship(e.firms[seller].book, t.item, t.qty, amount, !!t.credit);
      e.firms[seller].sold[t.item] += t.qty;
    }
    if (buyer != null) {
      const b = e.firms[buyer].book;
      post(b, A.Inventory, t.credit ? A.Payable : A.Cash, amount);
      put(b, category(g, t.item), t.qty, amount);
    }
  }
  const resale = new Map<number, number[]>();
  for (const [i, f] of e.firms.entries())
    for (const key of Object.keys(f.book.stock)) {
      const id = Number(key);
      if (g.items[id].mat || f.products.includes(id)) continue;
      const ids = resale.get(id) ?? [];
      ids.push(i);
      resale.set(id, ids);
    }
  const supplied = g.items.map(() => 0);
  for (const t of trades) {
    const i = lookup.ids.get(t.from) ?? -1;
    if (i >= 0) {
      available[i][t.item] = Math.max(0, available[i][t.item] - t.qty);
      supplied[t.item] += t.qty;
    }
  }
  const materialDemand = g.items.map(() => 0);
  const materialSupply = g.items.map((_, i) =>
    available.reduce((s, a) => s + a[i], supplied[i]),
  );
  function manufacture(i: number, id: number, goal: number) {
    if (!goal) return { qty: 0, unitCost: baseCost(g, id), quality: 0 };
    const inputs = materials(g.items[id]).map((m) => {
      const need = goal * m.count;
      materialDemand[m.id] += need;
      const sources = lookup.sellers[m.id]
        .flatMap((j) => {
          const offer = negotiate(
            g,
            { item: m.id, company: j, buy: true, count: need },
            e.firms[i].tech,
            week,
          );
          const score =
            offer.price / g.items[m.id].price +
            0.08 * offer.delivery -
            0.004 * offer.credit -
            0.006 * offer.quality -
            0.002 * offer.history +
            0.9 * Math.max(0, 1 - available[j][m.id] / need);
          return [{ j, offer, score: score + (i === j ? 2 : 0) }];
        })
        .sort((a, b) => a.score - b.score);
      return { ...m, sources };
    });
    const qty = Math.min(
      goal,
      ...inputs.map((m) =>
        Math.floor(
          (m.sources.reduce((s, x) => s + available[x.j][m.id], 0) +
            (e.firms[i].book.stock[m.id]?.[0] ?? 0)) /
            m.count,
        ),
      ),
    );
    let spend = 0,
      quality = 0,
      parts = 0;
    for (const m of inputs) {
      let needed = qty * m.count;
      const b = e.firms[i].book;
      const stored = Math.min(needed, b.stock[m.id]?.[0] ?? 0);
      if (stored) {
        spend += take(b, m.id, stored);
        available[i][m.id] = Math.max(0, available[i][m.id] - stored);
        parts += stored;
        quality += stored * g.items[m.id].q;
        needed -= stored;
      }
      for (const { j, offer } of m.sources) {
        const n = Math.min(available[j][m.id], needed);
        if (!n) continue;
        const amount = n * offer.price;
        needed -= n;
        available[j][m.id] -= n;

        parts += n;
        quality += n * offer.quality;
        source(j, m.id, n);
        if (i === j) {
          spend += take(b, m.id, n);
          continue;
        }
        ship(e.firms[j].book, m.id, n, amount, true);
        post(b, A.Inventory, A.Payable, amount);
        spend += amount;
        e.firms[j].sold[m.id] += n;
        const trade = {
          week,
          from: g.companies[j].name,
          to: g.companies[i].name,
          item: m.id,
          qty: n,
          credit: true,
          amount,
        };
        trades.push(trade);
        e.trades.push(trade);
      }
    }
    post(e.firms[i].book, A.Inventory, A.Cash, qty);
    put(e.firms[i].book, id, qty, spend + qty);
    return {
      qty,
      unitCost: qty ? spend / qty + 1 : baseCost(g, id),
      quality: quality / Math.max(1, parts),
    };
  }
  for (const id of intermediate) {
    for (const i of lookup.sellers[id]) {
      manufacture(
        i,
        id,
        Math.max(0, quota(id, i) - (e.firms[i].book.stock[id]?.[0] ?? 0)),
      );
      available[i][id] = e.firms[i].book.stock[id]?.[0] ?? 0;
    }
    materialSupply[id] = available.reduce((s, a) => s + a[id], supplied[id]);
  }
  for (const [id, p] of g.items.entries()) {
    if (p.mat || p.own) continue;
    const previous = e.markets[id];
    const products: Listing[] = [];
    for (const i of lookup.sellers[id]) {
      const f = e.firms[i];
      const old = f.book.stock[id]?.[0] ?? 0;
      const batch = manufacture(i, id, Math.max(0, volumes[i] - old));
      const qty = old + batch.qty;
      const quality = batch.qty ? batch.quality : p.q;
      const unitCost = qty
        ? (f.book.stock[id]?.[1] ?? 0) / qty
        : batch.unitCost;
      const age = (week + 78 + i * 11 + id) % 78;
      const performance = Math.round(0.75 * f.tech + 0.25 * quality);
      const price = Math.max(
        1,
        Math.round(
          (unitCost * 1.38 * 0.47 +
            p.price * 0.38 +
            (previous?.average ?? p.price) * 0.15) *
            (1 + 0.22 * pressure(previous)),
        ),
      );
      products.push({
        name: p.name + " " + (1 + Math.floor((week + 78 + i * 11 + id) / 78)),
        maker: g.companies[i].name,
        price,
        age,
        performance,
        reliability: Math.round((quality + f.tech) / 2),
        brand: 45 + f.plants * 3,
        awareness: 50 + f.plants * 2,
        supply: qty,
        sold: 0,
        bySegment: [0, 0, 0, 0],
        settle: (n) => {
          f.sold[id] += n;
          ship(f.book, id, n, n * price, false);
        },
      });
    }

    function listPlayer(
      item: number,
      supply: number,
      price: number,
      channel: string,
      settle: (n: number) => void,
    ) {
      const x = g.items[item];
      products.push({
        name: x.name,
        maker: channel,
        price,
        age: Math.max(0, week - (x.launched ?? 1)),
        ...productStats(g, x),
        supply,
        sold: 0,
        bySegment: [0, 0, 0, 0],
        settle,
      });
    }
    stores.forEach((u, i) => {
      const t = u.task;
      if (t?.role !== 3) return;
      for (const item of t.list) {
        if (category(g, item) !== id) continue;
        const x = g.items[item];
        const n = Math.min(remaining[item], 3 + Math.floor(skill(g, u) / 12));
        remaining[item] -= n;
        const price = Math.max(
          1,
          Math.round((Math.max(x.price, x.cost ?? 0) * t.rate) / 100),
        );
        listPlayer(item, n, price, g.name + " / " + t.name, (sold) => {
          sell(g, x, sold, sold * price);
          totals[i] += sold * price;
        });
      }
    });
    for (const buyer of resale.get(id) ?? []) {
      const f = e.firms[buyer],
        lot = f.book.stock[id];
      if (!lot) continue;
      const price = Math.max(1, Math.ceil((lot[1] / lot[0]) * 1.2));
      listPlayer(id, lot[0], price, g.companies[buyer].name, (n) => {
        ship(f.book, id, n, price * n, false);
        f.sold[id] += n;
      });
    }
    const supply = products.reduce((s, x) => s + x.supply, 0);
    const tech = Math.max(1, ...products.map((x) => x.performance));
    const season = 1 + 0.14 * Math.cos((2 * Math.PI * (week + id * 5)) / 52);
    const preference = preferences(
      p.group ? groups[p.group as keyof typeof groups].split(" ")[0] : p.name,
      week,
    );
    const elasticity = 0.65 + preference[0] * 2;
    const average = previous?.average ?? p.price;
    const offered =
      products.reduce((s, x) => s + x.price * x.supply, 0) /
      Math.max(1, supply);
    const launches = launchCount.get(p.name) ?? 0;
    const typical = lookup.plants[id] * 3;
    const size = Math.max(
      1,
      Math.round(
        (typical * 0.78 + 5) *
          (e.demand / 100) *
          (1 + tech / 500 + launches * 0.12 + preference[3] * 0.3) *
          Math.pow(p.price / average, 0.2),
      ),
    );
    const demand = Math.round(
      size *
        season *
        Math.pow(
          bound((supply ? offered : average) / p.price, 0.65, 2),
          -elasticity,
        ),
    );
    const m: Market = {
      id,
      size,
      growth: previous ? round(100 * (size / previous.size - 1)) : 0,
      demand,
      supply,
      average,
      elasticity,
      tech,
      season,
      preference,
      products: [],
      history: [],
    };
    allocate(products, demand, m);
    let sold = 0,
      amount = 0;
    for (const { settle, ...x } of products) {
      settle(x.sold);
      sold += x.sold;
      amount += x.price * x.sold;
      m.products.push(x);
    }
    if (sold) m.average = round(amount / sold);
    if (previous) {
      const total = previous.products.reduce((v, x) => v + x.sold, 0);
      const sorted = previous.products.slice().sort((a, b) => b.sold - a.sold);
      const old = new Map(
        sorted.map((x) => [JSON.stringify([x.maker, x.name]), x.sold]),
      );
      const ranks = new Map<number, number>();
      sorted.forEach((x, i) => {
        if (!ranks.has(x.sold)) ranks.set(x.sold, i + 1);
      });
      for (const x of m.products) {
        const n = old.get(JSON.stringify([x.maker, x.name]));
        if (total && n != null) {
          x.previousShare = round((100 * n) / total);
          x.previousRank = ranks.get(n);
        }
      }
    }
    m.history = [...(previous?.history ?? []), m.average].slice(-52);
    e.markets[id] = m;
  }
  stores.forEach((u, i) => {
    u.status = "店頭売上 " + totals[i] + "万円";
  });
  g.items.forEach((p, id) => {
    const prev = e.markets[id];
    if (p.mat) {
      const deals = trades.filter((t) => t.item === id && t.amount);
      const qty = deals.reduce((s, t) => s + t.qty, 0);
      const amount = deals.reduce((s, t) => s + t.amount!, 0);
      const average = qty ? round(amount / qty) : (prev?.average ?? p.price);
      const demand =
        materialDemand[id] +
        deals.filter((t) => t.to === g.name).reduce((s, t) => s + t.qty, 0);
      e.markets[id] = {
        id,
        demand,
        supply: materialSupply[id],
        average,
        size: demand,
        growth: 0,
        elasticity: 1,
        season: 1,
        tech: 60,
        products: [],
        preference: [],
        history: [...(prev?.history ?? []), average].slice(-52),
      };
    }
    const market = e.markets[category(g, id)];
    e.prices[id] = Math.round((100 * market.average) / p.price);
    if (p.qty) {
      const decay = p.mat
        ? 0.002
        : 0.006 + Math.max(0, market.tech - p.q) / 1500;
      const before = carrying(p);
      p.value = Math.max(0, (p.value ?? p.cost ?? p.price) * (1 - decay));
      if (week === g.week) {
        p.book = Math.min(before, Math.round(p.value * p.qty));
        playerPost(g, A.Loss, A.Inventory, before - p.book);
      }
    }
  });
}
