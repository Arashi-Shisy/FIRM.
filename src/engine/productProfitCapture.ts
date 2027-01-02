import type { YenProductionMaterial } from "./yenProduction";
import type { YenObservationPatch } from "./yenTradeObservations";
import type { YenSaleObservation } from "./yenTransactions";
import type { Game, Task, Unit, Item } from "./types";
import { isTrade } from "./types";
import { lines } from "./portfolio";
import { keyFor } from "./facilities";
import { facilityDepreciation } from "./accounting";
import type { Plan } from "./planning";
import {
  type ProductProfitBook,
  type ProfitEntries,
  type ProfitTarget,
  type ProductFlows,
  newProductProfitBook,
  itemTarget,
  projectTarget,
  recordProfit,
  allocateProfitField,
  reconcileProfit,
  appendProfitWeek,
  transferProfitTarget,
  recordProfitFlow,
  remapProfitTargets,
} from "./productProfit";

type DevelopmentTask = Extract<Task, { role: 0 }>;
export interface ProfitProject {
  id: number;
  label: string;
  categoryItem: number;
  started: number; // first observed week, not a fabricated original start date
  priorWork: boolean;
  status: "active" | "complete" | "closed";
  closed?: number;
  sku?: number;
  archivedSku?: number;
}
export interface ProductProfitState {
  owner: string;
  nextProject: number;
  projects: Record<number, ProfitProject>;
  history: ProductProfitBook;
  archived?: Record<
    number,
    { label: string; category?: string; priorSku: number; week: number }
  >;
  nextArchived?: number;
}
interface Capture {
  week: number;
  owner: string;
  state: ProductProfitState;
  entries: ProfitEntries;
  maintenance: number;
  flows: ProductFlows;
}
// Created only for explicitly observed directly managed companies. No save
// copying into other firms, no RNG, no policy input, no additional journal posts.
const captures = new WeakMap<Game, Capture>();
function project(g: Game, t: DevelopmentTask, c: Capture) {
  if (t.profitProject?.owner === c.owner) {
    const previous = c.state.projects[t.profitProject.id];
    if (previous?.status === "active") return previous;
  }
  const id = c.state.nextProject++;
  const item = g.items[t.item];
  const p: ProfitProject = {
    id,
    label: t.name ?? item?.name ?? "開発案件",
    categoryItem: t.item,
    started: c.week,
    priorWork: (t.progress ?? 0) > 0 || (t.project?.cost ?? 0) > 0,
    status: "active",
  };
  c.state.projects[id] = p;
  t.profitProject = { owner: c.owner, id };
  return p;
}
const weightsForItems = (g: Game, items: number[]) =>
  items
    .filter((i) => Number.isSafeInteger(i) && !!g.items[i])
    .map((i) => ({ target: itemTarget(i), weight: 1 }));
function unitWeights(
  g: Game,
  u: Unit,
  c: Capture,
): { target: ProfitTarget; weight: number }[] {
  const t = u.task;
  if (!t) return []; // vacant/idle staff is a common or unused capacity cost
  if (t.role === 0)
    return t.done
      ? []
      : [{ target: projectTarget(project(g, t, c).id), weight: 1 }];
  if (t.role === 1) return weightsForItems(g, [t.item]);
  // Each assigned trade line is a management workload, independent of the
  // incomparable physical unit counts, money, actual sales or missed orders.
  if (isTrade(t))
    return weightsForItems(
      g,
      lines(t).map((x) => x.item),
    );
  // Store's shared capacity is apportioned by actual configured assortment,
  // not sales (a poorly selling item still consumes assigned shelf capacity).
  if (t.role === 3) return weightsForItems(g, [...new Set(t.list)]);
  if (t.role === 5 && t.mode === 0 && (t.elapsed ?? 0) < (t.duration ?? 13))
    return weightsForItems(g, [t.item]);
  return []; // recruitment, corporate advertising, IR, and management
}
export function beginProductProfitWeek(
  g: Game,
  week: number,
  employees: readonly number[],
  owner: string,
) {
  if (captures.has(g)) throw Error("採算観測を同じ週に開始できません");
  const state = (g.productProfit ??= {
    owner,
    nextProject: 1,
    projects: {},
    history: newProductProfitBook(week),
  });
  if (state.owner !== owner) throw Error("採算の帰属企業が異なります");
  const c: Capture = {
    week,
    owner,
    state,
    entries: {},
    maintenance: 0,
    flows: {},
  };
  captures.set(g, c);
  const active = new Set<number>();
  const staff = new Set(employees),
    allocated = new Set<number>();
  for (const u of g.units) {
    const t = u.task;
    if (t?.role === 0 && !t.done) active.add(project(g, t, c).id);
    if (!u.ids.length) continue;
    const weights = unitWeights(g, u, c);
    let wages = 0;
    for (const i of u.ids) {
      if (!staff.has(i) || allocated.has(i)) continue;
      allocated.add(i);
      wages += g.people[i].salary;
    }
    if (wages) allocateProfitField(c.entries, "wages", wages, weights);
  }
  for (const p of Object.values(state.projects))
    if (p.status === "active" && !active.has(p.id)) {
      p.status = "closed";
      p.closed = week;
    }
}
export function recordProjectResearch(
  g: Game,
  t: DevelopmentTask,
  actual: number,
) {
  const c = captures.get(g);
  if (!c || !actual) return;
  recordProfit(c.entries, projectTarget(project(g, t, c).id), {
    research: actual,
  });
}
export function recordProductAdvertisement(
  g: Game,
  sku: number,
  actual: number,
) {
  const c = captures.get(g);
  if (c && actual) recordProfit(c.entries, itemTarget(sku), { ads: actual });
}
export function recordProfitMaintenance(g: Game, actual: number) {
  const c = captures.get(g);
  if (c) c.maintenance += actual;
}
// Use actual lots and the existing plan's assigned capacity before production
// runs. The lot fixed costs persist when sold quantity is zero. Unreserved
// capacity stays in common, including a completely unused facility.
export function allocateProfitFacilities(g: Game, plan: Plan) {
  const c = captures.get(g);
  if (!c) return;
  type Weight = { target: ProfitTarget; weight: number };
  const weights = (u: Unit, capacity: number, vacancy = false): Weight[] => {
    const t = u.task ?? (vacancy ? u.vacancy : undefined);
    if (t?.role === 1 && g.items[t.item])
      return [{ target: itemTarget(t.item), weight: capacity }];
    if (t?.role !== 3) return [];
    const items = [...new Set(t.list)].filter((i) => !!g.items[i]);
    return items.map((i) => ({
      target: itemTarget(i),
      weight: capacity / items.length,
    }));
  };
  const split = (
    fee: number,
    depreciation: number,
    capacity: number,
    rows: Weight[],
  ) => {
    const assigned = rows.reduce((sum, r) => sum + r.weight, 0);
    const idle = Math.max(0, capacity - assigned);
    allocateProfitField(c.entries, "maintenance", fee, rows, idle);
    allocateProfitField(c.entries, "depreciation", depreciation, rows, idle);
  };
  const lots = g.book?.equipment ?? [];
  const taken = new Set<number>();
  for (const [u, indices] of plan.facilities.assigned)
    for (const index of indices) {
      if (taken.has(index)) continue;
      const lot = lots[index],
        s = lot?.[2];
      if (!s) continue;
      taken.add(index);
      split(
        s.fee,
        facilityDepreciation(lot),
        s.capacity,
        weights(u, s.capacity, true),
      );
    }
  const pools = new Map<
    string,
    { capacity: number; fee: number; depreciation: number }
  >();
  for (const [i, lot] of lots.entries()) {
    const s = lot[2];
    if (!s || taken.has(i)) continue; // legacy/untyped depreciation remains common
    const pool = pools.get(s.key) ?? { capacity: 0, fee: 0, depreciation: 0 };
    pool.capacity += s.capacity;
    pool.fee += s.fee;
    pool.depreciation += facilityDepreciation(lot);
    pools.set(s.key, pool);
  }
  const by = new Map<string, Weight[]>();
  for (const u of g.units) {
    if (plan.facilities.assigned.has(u)) continue;
    const key = keyFor(g, u.task);
    if (!key || !pools.has(key)) continue;
    const granted = plan.points.get(u) ?? plan.shops.get(u) ?? 0;
    if (!granted) continue;
    const rows = by.get(key) ?? [];
    rows.push(...weights(u, granted));
    by.set(key, rows);
  }
  for (const [key, p] of pools)
    split(p.fee, p.depreciation, p.capacity, by.get(key) ?? []);
}

export function finishProfitProject(g: Game, t: DevelopmentTask, sku: number) {
  const c = captures.get(g);
  if (!c) return;
  const p = project(g, t, c);
  const from = projectTarget(p.id),
    to = itemTarget(sku);
  const row = c.entries[from];
  if (row) {
    recordProfit(c.entries, to, row);
    delete c.entries[from];
  }
  transferProfitTarget(c.state.history, from, to);
  p.status = "complete";
  p.closed = c.week;
  p.sku = sku;
}
export function recordProfitSale(
  g: Game,
  sku: number,
  channel: "wholesale" | "retail",
  qty: number,
  sales: number,
  cost: number,
) {
  const c = captures.get(g);
  if (!c || !qty) return;
  recordProfitFlow(
    c.flows,
    itemTarget(sku),
    channel === "wholesale"
      ? { wholesaleQty: qty, wholesaleSales: sales, wholesaleCost: cost }
      : { retailQty: qty, retailSales: sales, retailCost: cost },
  );
}
// Prepare only the affected SKU flow. Neither the WeakMap nor the source
// row may be written until all parties and observers have passed validation.
export function prepareProfitYenSale(
  g: Game, event: YenSaleObservation,
): YenObservationPatch | undefined {
  if (g.moneyUnit !== "JPY" || g.book?.moneyUnit !== "JPY") throw Error("円会計の採算観測ではありません");
  const c = captures.get(g);
  if (!c) return;
  if (c.week !== g.week) throw Error("採算の観測週が不一致です");
  const key = itemTarget(event.sku), prior = c.flows[key];
  const previous = { ...prior }, draft: ProductFlows = { [key]: { ...prior } };
  recordProfitFlow(draft, key, event.channel === "wholesale"
    ? { wholesaleQty: event.quantity, wholesaleSales: event.amount, wholesaleCost: event.cost }
    : { retailQty: event.quantity, retailSales: event.amount, retailCost: event.cost });
  return {
    check() {
      if (captures.get(g) !== c || c.week !== g.week ||
          c.flows[key] !== prior ||
          Object.keys(prior ?? {}).length !== Object.keys(previous).length ||
          Object.entries(previous).some(([k, v]) => prior?.[k as keyof typeof previous] !== v))
        throw Error("採算の取引観測計画が古くなりました");
    },
    apply() { if (draft[key]) c.flows[key] = draft[key]; },
  };
}
export function prepareProfitYenProduction(
  g: Game, output: number, materials: readonly YenProductionMaterial[],
): YenObservationPatch | undefined {
  if (g.moneyUnit !== "JPY" || g.book?.moneyUnit !== "JPY") throw Error("円会計の採算観測ではありません");
  const c = captures.get(g);
  if (!c) return;
  if (c.week !== g.week) throw Error("採算の観測週が不一致です");
  const draft: ProductFlows = {}, prior: ProductFlows = {}, snapshots: ProductFlows = {};
  const touch = (key: ProfitTarget) => {
    if (!Object.hasOwn(draft, key)) {
      prior[key] = c.flows[key];
      snapshots[key] = { ...c.flows[key] };
      draft[key] = { ...c.flows[key] };
    }
  };
  const target = itemTarget(output);
  for (const row of materials) {
    const source = itemTarget(row.sku);
    touch(source); touch(target);
    recordProfitFlow(draft, source, { internalUsedQty: row.quantity, internalUsedCost: row.cost });
    recordProfitFlow(draft, target, { materialInputCost: row.cost });
  }
  return {
    check() {
      if (captures.get(g) !== c || c.week !== g.week) throw Error("採算の生産観測計画が古くなりました");
      for (const [k, previous] of Object.entries(snapshots)) {
        const key = k as ProfitTarget, live = c.flows[key];
        if (live !== prior[key] || Object.keys(live ?? {}).length !== Object.keys(previous ?? {}).length ||
            Object.entries(previous ?? {}).some(([f,v]) => live?.[f as keyof NonNullable<typeof live>] !== v))
          throw Error("採算の生産観測計画が古くなりました");
      }
    },
    apply() {
      for (const key of Object.keys(draft) as ProfitTarget[])
        if (draft[key]) c.flows[key] = draft[key];
    },
  };
}
export function recordProfitMaterial(
  g: Game,
  output: number,
  source: number,
  qty: number,
  cost: number,
) {
  const c = captures.get(g);
  if (!c || !qty) return;
  recordProfitFlow(c.flows, itemTarget(source), {
    internalUsedQty: qty,
    internalUsedCost: cost,
  });
  recordProfitFlow(c.flows, itemTarget(output), { materialInputCost: cost });
}
// The transferring company's historical P&L stays with it. Archive removed
// SKU identity/label locally; retained SKU indices shift atomically. A new
// destination SKU starts its own observations, even if it reuses an old index.
export function remapProductProfitAfterReorganization(
  state: ProductProfitState | undefined,
  previous: readonly Item[],
  moved: ReadonlyMap<number, number>,
  kept: ReadonlyMap<number, number>,
  retainedUnits: readonly Unit[],
  week: number,
  absorbed = false,
) {
  if (!state) return;
  const keys = new Map<ProfitTarget, ProfitTarget>();
  const archive = (sku: number) => {
    const key = itemTarget(sku);
    const old = keys.get(key);
    if (old?.startsWith("archived:")) return Number(old.slice(9));
    const id = state.nextArchived ?? 1;
    state.nextArchived = id + 1;
    const item = previous[sku];
    (state.archived ??= {})[id] = {
      label: item?.name ?? "移管品目",
      ...(item?.category ? { category: item.category } : {}),
      priorSku: sku,
      week,
    };
    keys.set(key, `archived:${id}`);
    return id;
  };
  const seen = new Set<number>();
  for (const period of [
    ...state.history.weeks,
    ...state.history.quarters,
    state.history.total,
  ])
    for (const key of [
      ...Object.keys(period.entries),
      ...Object.keys(period.flows ?? {}),
    ])
      if (key.startsWith("item:")) seen.add(Number(key.slice(5)));
  for (const p of Object.values(state.projects))
    if (p.sku != null) seen.add(p.sku);
  for (const sku of seen) {
    if (moved.has(sku) || absorbed) archive(sku);
    else if (kept.has(sku))
      keys.set(itemTarget(sku), itemTarget(kept.get(sku)!));
  }
  remapProfitTargets(state.history, keys);
  const active = new Set(
    retainedUnits.flatMap((u) => {
      const t = u.task ?? u.vacancy;
      return t?.role === 0 && !t.done && t.profitProject?.owner === state.owner
        ? [t.profitProject.id]
        : [];
    }),
  );
  for (const p of Object.values(state.projects)) {
    if (p.sku != null) {
      if (moved.has(p.sku) || absorbed) {
        p.archivedSku = archive(p.sku);
        delete p.sku;
      } else if (kept.has(p.sku)) p.sku = kept.get(p.sku)!;
    }
    if (p.status === "active" && !active.has(p.id)) {
      p.status = "closed";
      p.closed = week;
    }
  }
}
export function finishProductProfitWeek(
  g: Game,
  ledger: number[],
  week: number,
) {
  const c = captures.get(g);
  if (!c) return;
  if (c.week !== week) throw Error("採算の観測週が不一致です");
  // All locally held items, including trade-only inventory and internally
  // consumed components. The accounting sale ledger defines actual revenue.
  for (const [sku, p] of g.items.entries()) {
    const w = p.weekly;
    if (w?.sold) {
      const key = itemTarget(sku),
        flow = c.flows[key] ?? {};
      recordProfit(c.entries, key, { sales: w.revenue, cost: w.cost ?? 0 });
      recordProfitFlow(c.flows, key, {
        otherSoldQty: w.sold - (flow.wholesaleQty ?? 0) - (flow.retailQty ?? 0),
        otherSales:
          w.revenue - (flow.wholesaleSales ?? 0) - (flow.retailSales ?? 0),
        otherCost:
          (w.cost ?? 0) - (flow.wholesaleCost ?? 0) - (flow.retailCost ?? 0),
      });
    }
    if (w?.made)
      recordProfitFlow(c.flows, itemTarget(sku), { producedQty: w.made });
  }
  appendProfitWeek(c.state.history, {
    ...reconcileProfit(ledger, c.entries, week, c.maintenance),
    flows: c.flows,
  });
  captures.delete(g);
}
