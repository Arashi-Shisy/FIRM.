import { requirePlayableMoneyWorld } from "./money";
import { shopUnits, demandRoom, type Assortment } from "./retailDemand";
import type { ProductSelection } from "./productSelection";
import { saleable } from "./lifecycle";
import { productionCoefficient } from "./productionCoefficients";
import { tradeViews } from "./portfolio";
import { materials } from "./catalog";
import {
  holdings,
  loadFor,
  laborOutput,
  keyFor,
  upkeep,
  facilityAllocation,
} from "./facilities";
import type { Contract } from "./contracts";
import type { Game, Unit } from "./types";
import { A } from "./accounting";

export function productionPlan(
  g: Game,
  deals: Contract[] = g.economy.contracts,
  company = g.controlledId ?? g.companies.length,
) {
  requirePlayableMoneyWorld(g);
  const pools = holdings(g.book),
    shops = new Map<Unit, number>();
  const demand = new Map<string, number>(),
    sales = new Map<number, number>(),
    buys = new Map<number, number>();
  let reservedCash = 0;
  for (const d of deals) {
    if (
      (d.status !== "active" && d.status !== "pending") ||
      (d.seller !== company && d.buyer !== company)
    )
      continue;
    if (d.buyer === company) reservedCash += d.count * (d.price ?? 0);
    const map = d.seller === company ? sales : buys,
      key = d.seller === company ? d.sku : d.item;
    map.set(key, (map.get(key) ?? 0) + d.count);
  }
  const facilities = facilityAllocation(g);
  for (const indices of facilities.assigned.values()) {
    const s = indices.length ? g.book?.equipment[indices[0]]?.[2] : undefined;
    if (s) pools.get(s.key)!.capacity -= s.capacity;
  }
  const loads = new Map<Unit, number>();
  for (const u of g.units) {
    const key = keyFor(g, u.task);
    if (!key) continue;
    const n = loadFor(g, u);
    loads.set(u, n);
    if (!facilities.assigned.has(u))
      demand.set(key, (demand.get(key) ?? 0) + n);
  }
  function allocate(u: Unit) {
    const assigned = facilities.assigned.get(u);
    if (assigned)
      return Math.min(
        loads.get(u) ?? 0,
        assigned.reduce(
          (n, i) => n + (g.book?.equipment[i]?.[2]?.capacity ?? 0),
          0,
        ),
      );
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
  const points = new Map<Unit, number>(),
    output = new Map<Unit, number>();
  const limits = new Map<Unit, number>(),
    capacity = new Map<number, number>();
  const needs = new Map<number, number>(),
    planned = new Map<number, number>();
  const add = (id: number, n: number) =>
    needs.set(id, (needs.get(id) ?? 0) + n);
  const assortment: Assortment = new Map();
  const storeUnits = new Map<Unit, Map<number, number>>();
  const incoming = deals.filter(
    (d) =>
      d.buyer === company && (d.status === "pending" || d.status === "active"),
  );
  for (const u of g.units) {
    const t = u.task;
    if (!u.ids.length || !t) continue;
    if (t.role === 1) {
      const pt = allocate(u),
        item = g.items[t.item];
      const cap = Math.min(
        t.target ?? Infinity,
        laborOutput(g, u, item),
        Math.floor(pt * productionCoefficient(item)),
      );
      points.set(u, pt);
      output.set(u, cap);
      limits.set(u, cap);
      capacity.set(t.item, (capacity.get(t.item) ?? 0) + cap);
    } else if (t.role === 3) {
      const slots = allocate(u);
      shops.set(u, slots);
      const active = t.list.filter((id) => saleable(g.items[id]));
      const qty = shopUnits(g.items, active, slots);
      storeUnits.set(u, qty);
      for (const [id, count] of qty) {
        if (g.items[id].own) continue;
        add(id, count);
        const filters = t.selections?.[id];
        if (filters?.length) {
          const rows = assortment.get(id) ?? [];
          rows.push({ count, filters });
          assortment.set(id, rows);
        }
      }
    }
  }
  // Plan downstream lines first so contracted output pulls inputs through the chain.
  const depths = new Map<number, number>();
  function depth(id: number): number {
    const found = depths.get(id);
    if (found != null) return found;
    const d =
      1 + Math.max(0, ...materials(g.items[id]).map((m) => depth(m.id)));
    depths.set(id, d);
    return d;
  }
  const sequence = [...limits];
  // Auto replenishment follows actual downstream consumption, including in-house BOMs.
  const targets = new Map<number, number>();
  const routes = new Map<number, number>();
  for (const u of tradeViews(g.units)) {
    const t = u.task;
    if (t?.role === 2 && u.ids.length)
      routes.set(t.item, (routes.get(t.item) ?? 0) + t.count);
  }
  sequence.sort(([a], [b]) => depth(b.task!.item!) - depth(a.task!.item!));
  for (const [u, cap] of sequence) {
    const t = u.task!;
    if (t.role !== 1) continue;
    const x = g.items[t.item],
      prior = planned.get(t.item) ?? 0;
    const peak = capacity.get(t.item)!;
    const demand =
      (needs.get(t.item) ?? 0) +
      Math.max(routes.get(t.item) ?? 0, sales.get(t.item) ?? 0);
    const normal = Math.ceil(peak / Math.max(1, productionCoefficient(x)));
    const automatic = Math.min(
      peak,
      Math.max(normal, demand, x.weekly?.sold ?? 0),
    );
    // Limit startup stock for high-volume lines until orders justify a second batch.
    const stockGoal =
      productionCoefficient(x) > 1 && t.target == null
        ? Math.max(
            normal,
            2 * Math.max(x.weekly?.sold ?? 0, needs.get(t.item) ?? 0),
            demand,
          )
        : 2 * automatic;
    const ceiling =
      t.stock === 0
        ? 0
        : Math.max(
            t.stock ?? stockGoal,
            (sales.get(t.item) ?? 0) +
              (sales.size ? (needs.get(t.item) ?? 0) : 0),
          );
    targets.set(t.item, Math.max(targets.get(t.item) ?? 0, ceiling));
    const n = Math.max(0, Math.min(cap, ceiling - (x.qty ?? 0) - prior));
    planned.set(t.item, prior + n);
    limits.set(u, n);
    for (const m of materials(x)) add(m.id, n * m.count);
  }
  const internal = new Map(needs);
  const resale = new Map<number, number>();
  const units = tradeViews(g.units);
  const purchasing = new Set(
    units.flatMap((u) =>
      u.task?.role === 6 && u.ids.length ? [u.task.item] : [],
    ),
  );
  for (const u of units) {
    const t = u.task;
    if (
      t?.role === 2 &&
      u.ids.length &&
      !capacity.has(t.item) &&
      !g.items[t.item].own &&
      purchasing.has(t.item)
    )
      resale.set(t.item, (resale.get(t.item) ?? 0) + t.count);
  }
  for (const [id, n] of sales)
    if (!capacity.has(id)) resale.set(id, Math.max(n, resale.get(id) ?? 0));
  for (const [id, n] of resale) add(id, n);
  const safety = new Map<number, number>();
  const standalone = new Map<number, number>();
  for (const u of units) {
    const t = u.task;
    if (!u.ids.length || t?.role !== 6 || !t.buy) continue;
    if (t.safety != null) {
      const level =
        t.safety === "auto"
          ? Math.ceil((needs.get(t.item) ?? t.count) / 2)
          : t.safety;
      safety.set(t.item, Math.max(safety.get(t.item) ?? 0, level));
    } else if (!standalone.has(t.item)) standalone.set(t.item, t.count);
  }
  for (const [id, n] of standalone)
    if (!needs.has(id) && !safety.has(id)) add(id, n);
  const consumption = new Map(needs);
  for (const [id, n] of safety) add(id, n);
  for (const [id, n] of buys) needs.set(id, Math.max(n, needs.get(id) ?? 0));
  const orders = new Map<number, number>();
  const ordered = new Map<
    number,
    { count: number; selection?: ProductSelection }[]
  >();
  const assigned = new Map(
    deals
      .filter(
        (d) =>
          d.buyer === company &&
          (d.status === "pending" || d.status === "active"),
      )
      .map((d) => [d.id, d.count]),
  );
  for (const u of units) {
    const t = u.task;
    if (!u.ids.length || t?.role !== 6 || !t.buy) continue;
    const id = t.item;
    const total = needs.get(id) ?? 0;
    const prior = orders.get(id) ?? 0;
    const promises = ordered.get(id) ?? [];
    const room = Math.min(
      demandRoom(g, id, total, assortment, incoming) - prior,
      demandRoom(
        g,
        id,
        total,
        assortment,
        incoming,
        t.selection,
        false,
        promises,
      ),
    );
    const price = g.economy.markets[id]?.average ?? g.items[id].price;
    const count = Math.max(
      0,
      Math.min(
        room,
        Math.floor(Math.max(0, g.cash - reservedCash) / price) - prior,
        t.count - (assigned.get(t.contractId ?? -1) ?? 0),
      ),
    );
    if (count && assortment.has(id)) {
      promises.push({ count, selection: t.selection });
      ordered.set(id, promises);
    }
    orders.set(id, prior + count);
  }
  return {
    facilities,
    points,
    output,
    targets,
    routes,
    safety,
    // 設備・人員に配分された週産能力（在庫目標による制限前）。表示にも使用する。
    capacity,
    consumption,
    limits,
    planned,
    reservedCash,
    pendingBuys: new Map(buys),
    pendingSales: new Map(sales),
    needs,
    internal,
    resale,
    maintenance: upkeep(g.book),
    orders,
    shops,
    storeUnits,
    assortment,
    incoming,
    sales,
    buys,
  };
}
export type Plan = ReturnType<typeof productionPlan>;
export function purchaseRoom(
  g: Game,
  plan: Plan,
  id: number,
  price: number,
  selection?: ProductSelection,
) {
  const cash =
    g.cash -
    plan.reservedCash +
    (g.book?.balance[A.Payable] ?? 0) +
    (g.book?.balance[A.Receivable] ?? 0);
  return Math.max(
    0,
    Math.min(
      demandRoom(
        g,
        id,
        plan.needs.get(id) ?? 0,
        plan.assortment,
        plan.incoming,
        selection,
      ),
      Math.floor(cash / price),
    ),
  );
}
