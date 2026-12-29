import type { Game } from "./types";
function build(g: Game, week: number) {
  const ids = new Map(g.companies.map((c, i) => [c.name, i]));
  const categories = new Map(
    g.items.flatMap((p, i) => (p.own ? [] : [[p.name, i] as const])),
  );
  const sellers = g.items.map(() => [] as number[]),
    buyers = g.items.map(() => [] as number[]);
  const staff = g.companies.map(() => ({
    payroll: 0,
    productivity: 0,
    count: 0,
  }));
  for (const [i, f] of g.economy.firms.entries()) {
    for (const id of f.products) sellers[id].push(i);
    for (const id of g.companies[i].buys ?? []) buyers[id].push(i);
  }
  for (const [i, p] of g.economy.profiles.entries()) {
    if (p.employer == null) continue;
    const a = staff[p.employer];
    a.count++;
    a.payroll += g.people[i].salary;
    a.productivity += (g.people[i].skills[p.job] + p.motivation) / 140;
  }
  const sales = new Map<number, { count: number; qty: number }>(),
    relations = new Map<number, number>();
  for (const t of g.economy.trades) {
    if (t.week >= week) continue;
    const key = t.item * g.companies.length;
    const seller = ids.get(t.from);
    if (seller != null) {
      const v = sales.get(key + seller) ?? { count: 0, qty: 0 };
      v.count++;
      v.qty += t.qty;
      sales.set(key + seller, v);
    }
    if (t.from === g.name || t.to === g.name) {
      const id = seller ?? ids.get(t.to);
      if (id != null)
        relations.set(key + id, (relations.get(key + id) ?? 0) + 1);
    }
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
    plants,
    rates,
    ids,
    categories,
    sellers,
    buyers,
    staff,
    sales,
    relations,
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
