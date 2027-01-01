import type { Game, Task, Unit } from "./types";
import { isTrade } from "./types";
import { lines } from "./portfolio";
import {
  type ProductProfitBook, type ProfitEntries, type ProfitTarget,
  newProductProfitBook, itemTarget, projectTarget, recordProfit,
  allocateProfitField, reconcileProfit, appendProfitWeek, transferProfitTarget,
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
}
export interface ProductProfitState {
  owner: string;
  nextProject: number;
  projects: Record<number, ProfitProject>;
  history: ProductProfitBook;
}
interface Capture {
  week: number;
  owner: string;
  state: ProductProfitState;
  entries: ProfitEntries;
  maintenance: number;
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
  const p: ProfitProject = { id, label: t.name ?? item?.name ?? "開発案件",
    categoryItem: t.item, started: c.week,
    priorWork: (t.progress ?? 0) > 0 || (t.project?.cost ?? 0) > 0,
    status: "active" };
  c.state.projects[id] = p;
  t.profitProject = { owner: c.owner, id };
  return p;
}
const weightsForItems = (g: Game, items: number[]) =>
  items.filter(i => Number.isSafeInteger(i) && !!g.items[i])
    .map(i => ({ target: itemTarget(i), weight: 1 }));
function unitWeights(g: Game, u: Unit, c: Capture): { target: ProfitTarget; weight: number }[] {
  const t = u.task;
  if (!t) return []; // vacant/idle staff is a common or unused capacity cost
  if (t.role === 0) return t.done ? [] : [{ target: projectTarget(project(g,t,c).id), weight: 1 }];
  if (t.role === 1) return weightsForItems(g,[t.item]);
  // Each assigned trade line is a management workload, independent of the
  // incomparable physical unit counts, money, actual sales or missed orders.
  if (isTrade(t)) return weightsForItems(g,lines(t).map(x=>x.item));
  // Store's shared capacity is apportioned by actual configured assortment,
  // not sales (a poorly selling item still consumes assigned shelf capacity).
  if (t.role === 3) return weightsForItems(g,[...new Set(t.list)]);
  if (t.role === 5 && t.mode === 0 &&
      (t.elapsed ?? 0) < (t.duration ?? 13)) return weightsForItems(g,[t.item]);
  return []; // recruitment, corporate advertising, IR, and management
}
export function beginProductProfitWeek(
  g: Game, week: number, employees: readonly number[], owner: string,
) {
  if (captures.has(g)) throw Error("採算観測を同じ週に開始できません");
  const state = (g.productProfit ??= {
    owner, nextProject: 1, projects: {}, history: newProductProfitBook(week),
  });
  if (state.owner !== owner) throw Error("採算の帰属企業が異なります");
  const c: Capture = { week, owner, state, entries: {}, maintenance: 0 };
  captures.set(g, c);
  const active = new Set<number>();
  const staff = new Set(employees), allocated = new Set<number>();
  for (const u of g.units) {
    const t = u.task;
    if (t?.role === 0 && !t.done) active.add(project(g,t,c).id);
    if (!u.ids.length) continue;
    const weights = unitWeights(g,u,c);
    let wages = 0;
    for (const i of u.ids) {
      if (!staff.has(i) || allocated.has(i)) continue;
      allocated.add(i);
      wages += g.people[i].salary;
    }
    if (wages) allocateProfitField(c.entries,"wages",wages,weights);
  }
  for (const p of Object.values(state.projects))
    if (p.status === "active" && !active.has(p.id)) {
      p.status = "closed"; p.closed = week;
    }
}
export function recordProjectResearch(g: Game, t: DevelopmentTask, actual: number) {
  const c = captures.get(g); if (!c || !actual) return;
  recordProfit(c.entries, projectTarget(project(g,t,c).id), {research:actual});
}
export function recordProductAdvertisement(g: Game, sku: number, actual: number) {
  const c = captures.get(g); if (c && actual) recordProfit(c.entries,itemTarget(sku),{ads:actual});
}
export function recordProfitMaintenance(g: Game, actual: number) {
  const c = captures.get(g); if (c) c.maintenance += actual;
}
export function finishProfitProject(g: Game, t: DevelopmentTask, sku: number) {
  const c = captures.get(g); if (!c) return;
  const p = project(g,t,c);
  const from = projectTarget(p.id), to = itemTarget(sku);
  const row = c.entries[from];
  if (row) { recordProfit(c.entries,to,row); delete c.entries[from]; }
  transferProfitTarget(c.state.history,from,to);
  p.status = "complete"; p.closed = c.week; p.sku = sku;
}
export function finishProductProfitWeek(g: Game, ledger: number[], week: number) {
  const c = captures.get(g); if (!c) return;
  if (c.week !== week) throw Error("採算の観測週が不一致です");
  // All locally held items, including trade-only inventory and internally
  // consumed components. The accounting sale ledger defines actual revenue.
  for (const [sku, p] of g.items.entries()) {
    const w = p.weekly;
    if (w?.sold) recordProfit(c.entries,itemTarget(sku),{sales:w.revenue,cost:w.cost??0});
  }
  appendProfitWeek(c.state.history,reconcileProfit(ledger,c.entries,week,c.maintenance));
  captures.delete(g);
}
