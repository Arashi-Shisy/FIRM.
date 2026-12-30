import { materials, skill, inputQty } from "./catalog";
import { holdings, loadFor, keyFor, upkeep } from "./facilities";
import type { Contract } from "./contracts";
import type { Game, Unit } from "./types";
import { A } from "./accounting";

export function productionPlan(
  g: Game,
  deals: Contract[] = g.economy.contracts,
  company = g.companies.length,
) {
  const pools = holdings(g.book),
    shops = new Map<Unit, number>();
  const demand = new Map<string, number>(),
    sales = new Map<number, number>(),
    buys = new Map<number, number>();
  for (const d of deals) {
    if (
      (d.status !== "active" && d.status !== "pending") ||
      (d.seller !== company && d.buyer !== company)
    )
      continue;
    const map = d.seller === company ? sales : buys,
      key = d.seller === company ? d.sku : d.item;
    map.set(key, (map.get(key) ?? 0) + d.count);
  }
  const loads = new Map<Unit, number>();
  for (const u of g.units) {
    const key = keyFor(g, u.task);
    if (!key) continue;
    const n = loadFor(g, u);
    loads.set(u, n);
    demand.set(key, (demand.get(key) ?? 0) + n);
  }
  function allocate(u: Unit) {
    const key = keyFor(g, u.task)!,
      pool = pools.get(key),
      total = demand.get(key) ?? 0,
      n = loads.get(u) ?? 0;
    if (!pool || !total) return 0;
    const granted = Math.min(n, Math.round((pool.capacity * n) / total));
    pool.capacity -= granted;
    demand.set(key, total - n);
    return granted;
  }
  const limits = new Map<Unit, number>(),
    capacity = new Map<number, number>();
  const needs = new Map<number, number>(),
    planned = new Map<number, number>();
  const add = (id: number, n: number) =>
    needs.set(id, (needs.get(id) ?? 0) + n);
  for (const u of g.units) {
    const t = u.task;
    if (!u.ids.length || !t) continue;
    if (t.role === 1) {
      const cap = allocate(u);
      limits.set(u, cap);
      capacity.set(t.item, (capacity.get(t.item) ?? 0) + cap);
    } else if (t.role === 3) {
      const slots = allocate(u);
      shops.set(u, slots);
      for (const id of t.list) {
        const x = g.items[id];
        if (!x.own && x.life?.salesEnd == null)
          add(
            id,
            Math.min(
              slots,
              Math.max(5, Math.ceil((x.weekly?.sold ?? 0) * 1.5)),
            ),
          );
      }
    }
  }
  for (const [u, cap] of limits) {
    const t = u.task!;
    if (t.role !== 1) continue;
    const x = g.items[t.item],
      prior = planned.get(t.item) ?? 0;
    const ceiling =
      t.stock === 0
        ? 0
        : Math.max(
            t.stock ?? 2 * capacity.get(t.item)!,
            sales.get(t.item) ?? 0,
          );
    const n = Math.max(0, Math.min(cap, ceiling - (x.qty ?? 0) - prior));
    planned.set(t.item, prior + n);
    limits.set(u, n);
    for (const m of materials(x)) add(m.id, n * m.count);
  }
  for (const [id, n] of sales) if (!capacity.has(id)) add(id, n);
  // A standalone purchase assignment can build a reserve even before a line opens.
  for (const u of g.units) {
    const t = u.task;
    if (t?.role === 2 && t.buy && u.ids.length && !needs.has(t.item))
      add(t.item, t.count);
  }
  for (const [id, n] of buys) if (!needs.has(id)) add(id, n);
  const orders = new Map<number, number>();
  for (const u of g.units) {
    const t = u.task;
    if (!u.ids.length || t?.role !== 2 || !t.buy || !g.items[t.item].mat)
      continue;
    const id = t.item;
    const room = Math.max(0, (needs.get(id) ?? 0) - (g.items[id].qty ?? 0));
    const price = g.economy.markets[id]?.average ?? g.items[id].price;
    orders.set(
      id,
      Math.min(
        room,
        Math.floor(Math.max(0, g.cash) / price),
        (orders.get(id) ?? 0) +
          Math.min(t.count, 3 + Math.floor(skill(g, u) / 12)),
      ),
    );
  }
  return {
    limits,
    needs,
    maintenance: upkeep(g.book),
    orders,
    shops,
    sales,
    buys,
  };
}
export type Plan = ReturnType<typeof productionPlan>;
export function purchaseRoom(g: Game, plan: Plan, id: number, price: number) {
  const cash =
    g.cash + g.book!.balance[A.Payable] + g.book!.balance[A.Receivable];
  return Math.max(
    0,
    Math.min(
      (plan.needs.get(id) ?? 0) - inputQty(g, id),
      Math.floor(cash / price),
    ),
  );
}
