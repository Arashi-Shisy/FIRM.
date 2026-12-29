import { materials, skill, inputQty } from "./catalog";
import { throughput } from "./design";
import type { Game, Unit } from "./types";
import { A } from "./accounting";

export function equipmentFor(g: Game, candidate?: Unit) {
  const lines = g.units.filter(
    (u) =>
      u.ids.length &&
      (u === candidate ||
        (u.task?.role === 1 && u.task.target !== 0 && u.task.stock !== 0)),
  );
  const machines = new Map<Unit, number>();
  for (let i = 0; lines.length && i < (g.book?.equipment.length ?? 0); i++) {
    const u = lines[i % lines.length];
    machines.set(u, (machines.get(u) ?? 0) + 1);
  }
  return machines;
}

export function productionPlan(g: Game) {
  const machines = equipmentFor(g);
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
      const cap = throughput(
        g.items[t.item],
        skill(g, u),
        machines.get(u) ?? 0,
      );
      limits.set(u, Math.min(cap, t.target ?? cap));
      capacity.set(t.item, (capacity.get(t.item) ?? 0) + cap);
    } else if (t.role === 3) {
      for (const id of t.list) {
        const x = g.items[id];
        if (!x.own && x.life?.salesEnd == null)
          add(id, Math.max(5, Math.ceil((x.weekly?.sold ?? 0) * 1.5)));
      }
    }
  }
  for (const [u, cap] of limits) {
    const t = u.task!;
    if (t.role !== 1) continue;
    const x = g.items[t.item],
      prior = planned.get(t.item) ?? 0;
    const ceiling = t.stock ?? 2 * capacity.get(t.item)!;
    const n = Math.max(0, Math.min(cap, ceiling - (x.qty ?? 0) - prior));
    planned.set(t.item, prior + n);
    limits.set(u, n);
    for (const m of materials(x)) add(m.id, n * m.count);
  }
  // A standalone purchase assignment can build a reserve even before a line opens.
  for (const u of g.units) {
    const t = u.task;
    if (t?.role === 2 && t.buy && u.ids.length && !needs.has(t.item))
      add(t.item, t.count);
  }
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
  let maintenance = 0;
  for (const [u, n] of machines) if (limits.get(u)) maintenance += n;
  return { limits, needs, maintenance, orders };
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
