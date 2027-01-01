import { tradeViews } from "./portfolio";
import { materials } from "./catalog";
import { preparing } from "./lifecycle";
import type { Game } from "./types";
function build(g: Game, week: number) {
  const ids = new Map(g.companies.map((c, i) => [c.name, i]));
  const categories = new Map(
    g.items.flatMap((p, i) => (p.own ? [] : [[p.name, i] as const])),
  );
  const sellers = g.items.map(() => [] as number[]),
    buyers = g.items.map(() => [] as number[]);
  const pipeline = g.items.map(() => 0),
    opportunity = g.items.map(() => 0);
  const staff = g.companies.map(() => ({
    payroll: 0,
    productivity: 0,
    count: 0,
  }));
  for (const [i, f] of g.economy.firms.entries()) {
    if (f.book.failed != null) continue;
    const project = f.business?.management?.project;
    if (project) pipeline[project.market] += 1;
    const outputs = new Set<number>();
    for (const u of tradeViews(f.business?.units ?? [])) {
      const task = u.task ?? u.vacancy;
      if (task?.role !== 1 && task?.role !== 2) continue;
      const product = f.business!.inventory[task.item];
      if (preparing(product)) continue;
      outputs.add(
        product?.own ? categories.get(product.category!)! : task.item,
      );
    }
    for (const id of outputs) sellers[id].push(i);
    for (const id of g.companies[i].buys ?? []) buyers[id].push(i);
  }
  for (const [i, p] of g.economy.profiles.entries()) {
    if (p.employer == null) continue;
    const a = staff[p.employer];
    a.count++;
    a.payroll += g.people[i].salary;
    a.productivity += (g.people[i].skills[p.job] + p.motivation) / 140;
  }
  // Convert uncovered consumer demand and feasible project starts into indicative BOM lots.
  // These do not create orders, cash flows, capacity or actual market demand.
  function inputs(id: number, qty: number) {
    if (qty <= 0) return;
    for (const part of materials(g.items[id])) {
      const n = part.count * qty;
      opportunity[part.id] += n;
      if (!sellers[part.id].length) inputs(part.id, n);
    }
  }
  for (const [id, m] of (g.economy.markets ?? []).entries()) {
    const p = g.items[id];
    if (!m || !p || p.own) continue;
    if (p.mat) {
      opportunity[id] += m.material?.unmet ?? 0;
      continue;
    }
    const gap = Math.max(0, m.demand - m.supply);
    inputs(id, Math.min(gap, Math.ceil(gap * 0.2) + pipeline[id] * 6));
  }
  // Only observed company/item pairs. The trade ledger retains thirteen weeks.
  const volumes = new Map<string, Map<number, number>>();
  const contracts = g.companies.map(() => [] as Game["economy"]["contracts"]);
  const performance = new Map<string, { due: number; done: number }>();
  for (const d of g.economy.contracts ?? []) {
    if (d.status === "pending" || d.status === "active") {
      contracts[d.seller]?.push(d);
      contracts[d.buyer]?.push(d);
    }
    if (!d.due) continue;
    for (const key of [
      "s/" + d.seller + "/" + d.item,
      "b/" + d.buyer + "/" + d.item,
    ]) {
      const v = performance.get(key) ?? { due: 0, done: 0 };
      v.due += d.due;
      v.done += d.delivered;
      performance.set(key, v);
    }
  }
  const sales = new Map<number, { count: number; qty: number }>(),
    relations = new Map<string, number>();
  const regulars = new Map<
    string,
    { last: number; weeks: number; qty: number }
  >();
  for (const t of g.economy.trades) {
    if (t.week >= week) continue;
    const key = t.item * g.companies.length;
    const seller = ids.get(t.from);
    const buyer = ids.get(t.to);
    const category =
      g.items[t.item]?.own && seller == null
        ? (categories.get(g.items[t.item].category!) ?? t.item)
        : t.item;
    if (t.week >= week - 13)
      for (const key of [
        "s/" + seller + "/" + category,
        "b/" + buyer + "/" + category,
      ]) {
        const weeks = volumes.get(key) ?? new Map<number, number>();
        weeks.set(t.week, (weeks.get(t.week) ?? 0) + t.qty);
        volumes.set(key, weeks);
      }
    if (seller != null) {
      const v = sales.get(key + seller) ?? { count: 0, qty: 0 };
      v.count++;
      v.qty += t.qty;
      sales.set(key + seller, v);
    }
    const pair = relationKey(t.from, t.to, t.item);
    if (!t.contractId && t.qty > 0 && t.week >= week - 13) {
      const key = customerKey(
        seller ?? g.companies.length,
        buyer ?? g.companies.length,
        category,
      );
      const r = regulars.get(key) ?? { last: -Infinity, weeks: 0, qty: 0 };
      if (r.last !== t.week) r.weeks++;
      r.last = t.week;
      r.qty += t.qty;
      regulars.set(key, r);
    }
    relations.set(pair, (relations.get(pair) ?? 0) + 1);
  }
  const plants = sellers.map((list) =>
    list.reduce((s, i) => s + g.economy.firms[i].plants, 0),
  );
  const rates = sellers.map((list) =>
    list
      .slice()
      .sort((a, b) => g.companies[a].rate - g.companies[b].rate)
      .slice(0, 2),
  );
  return {
    pipeline,
    opportunity,
    performance,
    volumes,
    contracts,
    plants,
    rates,
    ids,
    categories,
    sellers,
    buyers,
    staff,
    sales,
    relations,
    regulars,
    week,
  };
}
const cache = new WeakMap<Game, ReturnType<typeof build>>();
export function indexFor(g: Game, week = g.week) {
  const found = cache.get(g);
  if (found?.week === week) return found;
  const data = build(g, week);
  cache.set(g, data);
  return data;
}
export function invalidateIndex(g: Game) {
  cache.delete(g);
}
export function shareIndex(g: Game, index: ReturnType<typeof build>) {
  cache.set(g, index);
}
export const relationKey = (a: string, b: string, item: number) =>
  JSON.stringify(a < b ? [a, b, item] : [b, a, item]);

export const customerKey = (seller: number, buyer: number, item: number) =>
  seller + "/" + buyer + "/" + item;
