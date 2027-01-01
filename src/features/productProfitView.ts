import type { Game } from "../engine/types";
import { isTrade } from "../engine/types";
import { lines } from "../engine/portfolio";
import {
  addProfit,
  contributionProfit,
  emptyProfit,
  itemTarget,
  profitFields,
  sumProfitWeeks,
  type ProfitAmounts,
  type ProfitPeriod,
  type ProfitTarget,
  type ProductFlow,
} from "../engine/productProfit";

export function profitBookFor(g: Game) {
  const home = g.companies.length,
    id = g.controlledId ?? home;
  if (id !== home && !g.economy.firms[id]?.business?.direct) return undefined;
  const owner = id === home ? "home" : `firm:${id}`;
  return g.productProfit?.owner === owner ? g.productProfit : undefined;
}

function handledItems(g: Game) {
  const held = new Set<number>();
  for (const [id, p] of g.items.entries())
    if (p.own || (p.qty ?? 0) > 0) held.add(id);
  for (const u of g.units) {
    const t = u.task ?? u.vacancy;
    if (!t) continue;
    if (isTrade(t)) for (const r of lines(t)) held.add(r.item);
    else if (t.role === 3) for (const id of t.list) held.add(id);
    else if (t.role === 0 || t.role === 1 || (t.role === 5 && t.mode === 0))
      held.add(t.item);
  }
  return held;
}
export function canViewProductProfit(g: Game, id: number) {
  const home = g.companies.length,
    current = g.controlledId ?? home;
  if (
    !g.items[id] ||
    (current !== home && !g.economy.firms[current]?.business?.direct)
  )
    return false;
  const b = profitBookFor(g)?.history.total;
  return (
    handledItems(g).has(id) ||
    !!b?.entries[itemTarget(id)] ||
    !!b?.flows?.[itemTarget(id)]
  );
}

// Periods are calendar windows ending at the previous completed game week,
// not the latest N observations. Gaps caused by old saves or relinquished
// direct management are not filled with synthetic zero results.
export function selectedProfitPeriod(
  g: Game,
  weeks: number,
): ProfitPeriod | null {
  const b = profitBookFor(g)?.history;
  if (!b?.total.coveredWeeks) return null;
  if (weeks === 0) return b.total;
  const end = g.week - 1;
  return sumProfitWeeks(
    b.weeks.filter((w) => w.week >= end - weeks + 1 && w.week <= end),
  );
}
export type ProfitViewRow = {
  key: ProfitTarget | "common";
  name: string;
  kind: string;
  note?: string;
  item?: number;
  amounts?: ProfitAmounts;
  flow?: ProductFlow;
};
export function profitRows(g: Game, p: ProfitPeriod | null): ProfitViewRow[] {
  const s = profitBookFor(g),
    total = s?.history.total;
  const keys = new Set<ProfitTarget>();
  for (const id of handledItems(g)) if (g.items[id]) keys.add(itemTarget(id));
  for (const target of [
    ...Object.keys(total?.entries ?? {}),
    ...Object.keys(total?.flows ?? {}),
  ])
    keys.add(target as ProfitTarget);
  for (const x of Object.values(s?.projects ?? {}))
    if (x.status !== "complete") keys.add(`project:${x.id}`);
  for (const id of Object.keys(s?.archived ?? {}))
    keys.add(`archived:${Number(id)}`);
  const rows: ProfitViewRow[] = [];
  for (const key of keys) {
    const [kind, idText] = key.split(":");
    const id = Number(idText);
    const flow = p?.flows?.[key];
    // Sparse nonzero amounts are omitted by the engine; an actual physical
    // observation with no posted P&L can establish zero. No observation at
    // all cannot establish zero, even if an item is currently in inventory.
    const amounts = p?.entries[key] ?? (flow ? emptyProfit() : undefined);
    if (kind === "item") {
      const product = g.items[id];
      if (!product) continue;
      rows.push({
        key,
        name: product.name,
        kind: product.own
          ? "自社製品"
          : product.component
            ? "部品"
            : product.mat
              ? "素材"
              : "仕入品",
        item: id,
        amounts,
        flow,
      });
    } else if (kind === "project") {
      const project = s?.projects[id];
      if (!project || project.status === "complete") continue;
      rows.push({
        key,
        name: project.label,
        kind: project.status === "closed" ? "中止・終了案件" : "開発中案件",
        note: `観測開始：通算${project.started}週${project.priorWork ? "（以前の費用は未観測）" : ""}${project.closed != null ? `／終了：${project.closed}週` : ""}`,
        amounts,
        flow,
      });
    } else if (kind === "archived") {
      const old = s?.archived?.[id];
      if (!old) continue;
      rows.push({
        key,
        name: old.label,
        kind: "移管前アーカイブ",
        note: `通算${old.week}週に移管・旧会社の実績`,
        amounts,
        flow,
      });
    }
  }
  return [
    ...rows,
    {
      key: "common",
      name: "全社共通・未配賦",
      kind: "共通費",
      amounts: p?.common,
    },
  ];
}
export function profitReconciliation(p: ProfitPeriod) {
  const assigned = emptyProfit();
  for (const a of Object.values(p.entries)) if (a) addProfit(assigned, a);
  const allocated = contributionProfit(assigned),
    common = contributionProfit(p.common),
    operating = contributionProfit(p.company);
  const difference = operating - allocated - common;
  const unbalanced = profitFields.some(
    (field) => p.company[field] !== assigned[field] + p.common[field],
  );
  return {
    allocated,
    common,
    operating,
    difference,
    warning: unbalanced || !!p.discrepancies?.length,
  };
}
