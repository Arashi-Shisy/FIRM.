import { relationKey } from "./indexes";
import type { Company } from "./business";
import { A, carrying, liabilities, sell, playerPost } from "./accounting";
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
  ref?: import("./lifecycle").Ref;
  efficiency?: number;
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
  closes?: [number, number][];
  quantities?: [week: number, demand: number, supply: number][];
  quarterVolumes?: [week: number, demand: number, supply: number][];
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
    indexFor(g, week).relations.get(
      relationKey(g.name, g.companies[t.company].name, t.item),
    ) ?? 0;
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

export function productStats(g: Pick<Game, "brand">, x: Item) {
  const reach = Math.min(1, (x.life?.total[2] ?? 0) / 100);
  const reputation = reach * bound(((x.quality ?? x.q) - 60) / 5, -8, 8);
  return {
    performance: x.q,
    reliability: Math.round(x.quality ?? x.q),
    brand: x.own ? Math.round(bound(g.brand + reputation, 0, 100)) : 60,
    awareness: Math.min(100, 35 + (x.ad ?? 0) * 2 + g.brand * 0.3),
  };
}
export function clearMarkets(g: Game, week: number, all: Company[]) {
  const e = g.economy,
    lookup = indexFor(g, week);
  const listings = g.items.map(() => [] as Listing[]);
  const materialDemand = g.items.map(() => 0),
    materialSupply = g.items.map(() => 0);
  const launchCount = new Map<string, number>();
  const revenues = new Map<import("./types").Unit, number>();
  const trades = e.trades.filter((t) => t.week === week);
  for (const c of all) {
    const a = c.state;
    if (a.book?.failed != null) continue;
    const remaining = a.items.map((x) => x.qty ?? 0);
    for (const x of a.items)
      if (x.category && x.launched === week)
        launchCount.set(x.category, (launchCount.get(x.category) ?? 0) + 1);
    for (const [id, x] of a.items.entries())
      if (x.mat) materialSupply[id] += x.qty ?? 0;
    for (const u of a.units) {
      const t = u.task;
      if (!u.ids.length || !t) continue;
      if (
        t.role === 2 &&
        t.buy &&
        a.items[t.item].mat &&
        u.status !== "在庫充足"
      )
        materialDemand[t.item] += Math.min(
          t.count,
          3 + Math.floor(skill(a, u) / 12),
        );
      if (t.role !== 3) continue;
      revenues.set(u, 0);
      const cap = 3 + Math.floor(skill(a, u) / 12);
      for (const item of t.list) {
        const x = a.items[item],
          id = category(a, item);
        if (x.life?.salesEnd != null) continue;
        let n = Math.min(remaining[item], cap);
        let offset = (x.qty ?? 0) - remaining[item];
        remaining[item] -= n;
        const lots = x.origins ?? [];
        const parts: { ref?: import("./lifecycle").Ref; count: number }[] = [];
        for (const lot of lots) {
          if (n <= 0) break;
          if (offset >= lot.qty) {
            offset -= lot.qty;
            continue;
          }
          const count = Math.min(n, lot.qty - offset);
          parts.push({ ref: { company: lot.company, sku: lot.sku }, count });
          n -= count;
          offset = 0;
        }
        if (n || !parts.length)
          parts.push({
            count: n,
            ...(x.own ? { ref: { company: c.id, sku: item } } : {}),
          });
        for (const { ref, count } of parts) {
          const producer = ref ? all[ref.company]?.state : undefined;
          const model = (ref ? producer?.items[ref.sku] : undefined) ?? x;
          const price =
            x.life?.price ??
            Math.max(
              1,
              Math.round((Math.max(model.price, x.cost ?? 0) * t.rate) / 100),
            );
          listings[id].push({
            ...(ref ? { ref } : {}),
            ...(model.efficiency ? { efficiency: model.efficiency } : {}),
            name: model.name,
            maker: a.name + " / " + t.name,
            price,
            age: Math.max(0, week - (model.launched ?? 1)),
            ...productStats(producer ?? a, model),
            supply: count,
            sold: 0,
            bySegment: [0, 0, 0, 0],
            settle: (sold) => {
              sell(a, x, sold, sold * price, false, ref ?? null);
              revenues.set(u, revenues.get(u)! + sold * price);
            },
          });
        }
      }
    }
  }
  for (const [id, p] of g.items.entries()) {
    if (p.own || p.mat) continue;
    const previous = e.markets[id],
      products = listings[id];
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
    m.closes = previous?.closes ?? [];
    m.quantities = previous?.quantities;
    m.quarterVolumes = previous?.quarterVolumes;
    e.markets[id] = m;
  }
  for (const [u, amount] of revenues) u.status = "店頭売上 " + amount + "万円";
  g.items.forEach((p, id) => {
    const prev = e.markets[id];
    if (p.mat) {
      const deals = trades.filter((t) => t.item === id && t.amount);
      const qty = deals.reduce((s, t) => s + t.qty, 0);
      const amount = deals.reduce((s, t) => s + t.amount!, 0);
      const average = qty ? round(amount / qty) : (prev?.average ?? p.price);
      const demand = materialDemand[id];
      materialSupply[id] += qty;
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
        closes: prev?.closes ?? [],
        quantities: prev?.quantities,
        quarterVolumes: prev?.quarterVolumes,
      };
    }
    const market = e.markets[category(g, id)];
    if (!p.own) {
      const recent = (market.quantities ??= []);
      recent.push([week, market.demand, market.supply]);
      if (recent.length > 52) recent.shift();
      if (week % 13 === 0) {
        market.closes!.push([week, market.average]);
        const rows = recent.slice(-13);
        if (rows.length === 13 && rows[0][0] === week - 12)
          (market.quarterVolumes ??= []).push([
            week,
            rows.reduce((sum, r) => sum + r[1], 0),
            rows.reduce((sum, r) => sum + r[2], 0),
          ]);
      }
    }
    e.prices[id] = Math.round((100 * market.average) / p.price);
  });
  for (const c of all) {
    const a = c.state;
    if (a.book?.failed) continue;
    for (const [id, p] of a.items.entries())
      if (p.qty) {
        const market = e.markets[category(a, id)];
        const decay = p.mat
          ? 0.002
          : 0.006 + Math.max(0, market.tech - p.q) / 1500;
        const before = carrying(p);
        p.value = Math.max(0, (p.value ?? p.cost ?? p.price) * (1 - decay));
        {
          p.book = Math.min(before, Math.round(p.value * p.qty));
          playerPost(a, A.Loss, A.Inventory, before - p.book);
        }
      }
  }
}
