import { requirePlayableMoneyWorld } from "./money";
import { A, earnings } from "./accounting";
import {
  equityRelationship,
  ownershipGraph,
  subsidiaries,
  ultimateParent,
  votingRatio,
  type OwnershipGraph,
} from "./ownership";
import type { Game } from "./types";
import type { Stock } from "./stocks";

export type GroupAccess =
  "home" | "supervise" | "directEligible" | "external" | "inactive";
export interface GroupAuthority {
  access: GroupAccess;
  /** Structural ownership path, from the player company to the target. */
  path: number[];
  /** Each edge must be 100%, not just the last edge. */
  fullyOwned: boolean;
  effectiveStake: number;
  maySupervise: boolean;
  mayDirect: boolean;
}

/** Eligibility only. Do not use controlledId as the source of player authority.
 * No company switching, appointment or other command is enabled by this API.
 * A stopped company or a stopped intermediate parent cannot grant authority.
 */
export function groupAuthority(
  stocks: readonly Stock[],
  graph: OwnershipGraph,
  home: number,
  target: number,
  stopped: ReadonlySet<number> = new Set(),
): GroupAuthority {
  const none: GroupAuthority = {
    access: "external",
    path: [],
    fullyOwned: false,
    effectiveStake: 0,
    maySupervise: false,
    mayDirect: false,
  };
  if (!stocks[home] || !stocks[target] || ultimateParent(graph, home) == null)
    return none;
  const path = [target],
    seen = new Set(path);
  let cursor = target,
    effectiveStake = 1,
    fullyOwned = true;
  while (cursor !== home) {
    const parent = graph.parent.get(cursor);
    if (parent == null || seen.has(parent) || !stocks[parent]) return none;
    const ratio = votingRatio(stocks[cursor], parent);
    if (ratio <= 0.5 || ratio > 1) return none;
    effectiveStake *= ratio;
    fullyOwned &&= equityRelationship(stocks[cursor], parent) === "完全子会社";
    seen.add(parent);
    path.push(parent);
    cursor = parent;
  }
  path.reverse();
  const active = !path.some((id) => stopped.has(id));
  return {
    access: !active
      ? "inactive"
      : target === home
        ? "home"
        : fullyOwned
          ? "directEligible"
          : "supervise",
    path,
    fullyOwned,
    effectiveStake,
    maySupervise: active,
    mayDirect: active && fullyOwned,
  };
}

export interface GroupCompany {
  id: number;
  name: string;
  parent?: number;
  directStake: number;
  authority: GroupAuthority;
  listed: boolean;
  stopped: boolean;
  ceo?: string;
  employees?: number;
  cash?: number;
  lastSales?: number;
  lastNet?: number;
}
export interface GroupInvestment {
  holder: number;
  target: number;
  stake: number;
  relationship: ReturnType<typeof equityRelationship>;
  listed: boolean;
  report?: Stock["report"];
}

/** Read-only projection of current ownership. No saved copy of the group graph,
 * no consolidated totals; current-company statements are not combined.
 * Minority holdings only expose already-published stock reports.
 */
export function groupSnapshot(g: Game) {
  requirePlayableMoneyWorld(g);
  const home = g.companies.length,
    stocks = g.economy.exchange ?? [];
  const graph = ownershipGraph(stocks);
  const stopped = new Set(
    g.economy.firms.flatMap((f, i) => (f.book.failed == null ? [] : [i])),
  );
  if (g.book?.failed != null) stopped.add(home);
  const ids = stocks[home] ? [home, ...subsidiaries(graph, home)] : [];
  const companySet = new Set(ids);
  const employees = new Map<number, number>();
  // One traversal, even at 500 companies. CEO is shown separately.
  for (const [i, p] of g.people.entries()) {
    const profile = g.economy.profiles[i];
    const id = p.hired ? home : profile?.employer;
    if (id != null && companySet.has(id) && profile?.executive == null)
      employees.set(id, (employees.get(id) ?? 0) + 1);
  }
  const companies: GroupCompany[] = ids.map((id) => {
    const f = g.economy.firms[id];
    const authority = groupAuthority(stocks, graph, home, id, stopped);
    const parent = id === home ? undefined : graph.parent.get(id);
    const book = id === home ? g.book : f?.book;
    const row = book?.weeks.at(-1);
    const result =
      row &&
      row[A.Count] === g.week - 1 &&
      row[A.Count + 1] === g.week - 1 &&
      g.week > 1
        ? earnings(row)
        : undefined;
    const visible = authority.maySupervise || id === home;
    return {
      id,
      name: id === home ? g.name : g.companies[id].name,
      parent,
      directStake: parent == null ? 1 : votingRatio(stocks[id], parent),
      authority,
      listed: stocks[id].listed,
      stopped: stopped.has(id),
      ceo: id === home ? "プレイヤー" : f?.ceo.name,
      ...(visible
        ? {
            employees: employees.get(id) ?? 0,
            cash: id === home ? g.cash : book?.balance[A.Cash],
            lastSales: result?.sales,
            lastNet: result?.net,
          }
        : {}),
    };
  });
  const investments: GroupInvestment[] = [];
  // Include minority stakes held by any group company without aggregating
  // them into fictional control, even where the target is also in this group.
  for (const holder of ids) {
    for (const target of graph.investments.get(holder) ?? []) {
      if (graph.parent.get(target) === holder) continue;
      const x = stocks[target];
      investments.push({
        holder,
        target,
        stake: votingRatio(x, holder),
        relationship: equityRelationship(x, holder),
        listed: x.listed,
        report: x.listed && x.report ? { ...x.report } : undefined,
      });
    }
  }
  return { home, companies, investments };
}
