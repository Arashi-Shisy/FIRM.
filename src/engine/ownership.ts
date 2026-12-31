import type { Stock } from "./stocks";

export type EquityRelationship =
  "なし" | "投資先" | "関連会社" | "子会社" | "完全子会社";

export function votingRatio(stock: Stock, holder: number) {
  const n = stock.issued - stock.treasury;
  return n > 0 ? (stock.holders[holder]?.qty ?? 0) / n : 0;
}
export function equityRelationship(
  stock: Stock,
  holder: number,
): EquityRelationship {
  const n = stock.issued - stock.treasury,
    q = stock.holders[holder]?.qty ?? 0;
  if (n <= 0 || q <= 0) return "なし";
  if (q === n) return "完全子会社";
  if (q * 2 > n) return "子会社";
  if (q * 5 >= n) return "関連会社";
  return "投資先";
}

export interface OwnershipGraph {
  // Direct corporate holdings only; founder and financial investor holdings
  // are separate in Stock and must not be duplicated here.
  investments: Map<number, number[]>;
  parent: Map<number, number>;
  children: Map<number, number[]>;
}
/**
 * Derive from actual outstanding shares whenever ownership changes.
 * Corporate group identity must not become a second mutable ownership ledger.
 */
export function ownershipGraph(stocks: readonly Stock[]): OwnershipGraph {
  const investments = new Map<number, number[]>(),
    parent = new Map<number, number>(),
    children = new Map<number, number[]>();
  for (const [target, x] of stocks.entries()) {
    for (const [key, h] of Object.entries(x.holders)) {
      const buyer = Number(key);
      if (
        !Number.isInteger(buyer) ||
        buyer < 0 ||
        buyer >= stocks.length ||
        buyer === target ||
        h.qty <= 0
      )
        continue;
      let list = investments.get(buyer);
      if (!list) investments.set(buyer, (list = []));
      list.push(target);
      if (h.qty * 2 <= x.issued - x.treasury || x.issued <= x.treasury)
        continue;
      // An invalid ledger cannot create an arbitrary parent relationship.
      if (parent.has(target))
        throw Error("議決権の過半数を持つ企業が複数あります");
      parent.set(target, buyer);
      let subs = children.get(buyer);
      if (!subs) children.set(buyer, (subs = []));
      subs.push(target);
    }
  }
  return { investments, parent, children };
}
/** Prevent direct or indirect circular corporate holdings before any new
 * corporate acquisition. Self buybacks belong to the treasury-share path.
 * Includes minority edges (conservative game policy, not a legal rule).
 */
export function wouldCreateOwnershipCycle(
  graph: OwnershipGraph,
  buyer: number,
  target: number,
) {
  if (buyer === target) return true;
  const seen = new Set<number>(),
    pending = [target];
  while (pending.length) {
    const id = pending.pop()!;
    if (id === buyer) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    pending.push(...(graph.investments.get(id) ?? []));
  }
  return false;
}
// Undefined for pre-existing corrupt circular control; callers must reject
// or explicitly repair such a ledger, not invent a parent.
export function ultimateParent(
  graph: OwnershipGraph,
  company: number,
): number | undefined {
  const seen = new Set<number>();
  let current = company;
  while (graph.parent.has(current)) {
    if (seen.has(current)) return;
    seen.add(current);
    current = graph.parent.get(current)!;
  }
  return current;
}
export function subsidiaries(graph: OwnershipGraph, company: number) {
  const seen = new Set<number>([company]),
    pending = [...(graph.children.get(company) ?? [])],
    result: number[] = [];
  while (pending.length) {
    const id = pending.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    pending.push(...(graph.children.get(id) ?? []));
  }
  return result;
}
// Economic indirect stake is distinct from control: a 60%-owned parent
// with 60% of a subsidiary gives its own parent 36% economic exposure.
export function controlledChainStake(
  stocks: readonly Stock[],
  graph: OwnershipGraph,
  ancestor: number,
  target: number,
): number {
  if (ancestor === target) return 1;
  const seen = new Set<number>();
  let cursor = target,
    stake = 1;
  while (graph.parent.has(cursor)) {
    if (seen.has(cursor)) return 0;
    seen.add(cursor);
    const p = graph.parent.get(cursor)!;
    stake *= votingRatio(stocks[cursor], p);
    if (p === ancestor) return stake;
    cursor = p;
  }
  return 0;
}
