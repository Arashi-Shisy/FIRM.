import { requirePlayableMoneyWorld } from "./money";
import {closeYenGroup} from "./yenConsolidation";
import { A, assets, liabilities, earnings, type Book } from "./accounting";
import { ownershipGraph, subsidiaries, votingRatio } from "./ownership";
import { ledger } from "./groupControl";
import type { Game } from "./types";
export interface GroupReport {
  moneyUnit?: "JPY";
  exits?: import("./groupControl").GroupState["exits"];
  absorption?: import("./yenAbsorption").YenAbsorption;
  formationNoncash?: import("./groupControl").GroupState["formationNoncash"];
  week: number;
  sales: number;
  net: number;
  operating: number;
  minorityProfit: number;
  cash: number;
  assets: number;
  liabilities: number;
  equity: number;
  minority: number;
  goodwill: number;
  operatingCF: number;
  investingCF: number;
  financingCF: number;
  internalSales: number;
  deferred: number;
  loans: number;
  credit: number;
  income: number;
}
const book = (g: Game, id: number) => g.economy.firms[id]?.book ?? g.book!;
const netAssets = (b: Book) => assets(b.balance) - liabilities(b.balance);
export function syncGroup(g: Game, legacy = false) {
  requirePlayableMoneyWorld(g);
  const stocks = g.economy.exchange!,
    graph = ownershipGraph(stocks),
    home = g.companies.length;
  const ids = subsidiaries(graph, home);
  if (!ids.length && !g.group) return;
  const ls = ledger(g);
  const scopeParent = (id: number) => id === home || ids.includes(id);
  for (const key of Object.keys(ls.basis))
    if (!ids.includes(+key)) {
      const old = ls.basis[+key],
        b = book(g, +key);
      if (!g.economy.firms[+key].business?.absorbed) {
        if (old.week !== g.week)
          ls.exitCash = (ls.exitCash ?? 0) + b.balance[A.Cash];
        if (scopeParent(old.parent))
          ls.exitGain =
            (ls.exitGain ?? 0) +
            old.cost -
            old.goodwill -
            Math.round(netAssets(b) * old.ratio);
      }
      delete ls.basis[+key];
      for (const p of Object.values(g.economy.firms[+key].business!.inventory))
        delete p.deferred;
    }
  for (const id of ids) {
    const parent = graph.parent.get(id)!,
      x = stocks[id],
      cost = x.holders[parent].cost,
      ratio = votingRatio(x, parent),
      b = book(g, id),
      net = netAssets(b);
    const old = ls.basis[id],
      realized = x.holders[parent].realized;
    if (!old) {
      ls.basis[id] = {
        parent,
        week: g.week,
        net,
        cost,
        ratio,
        realized,
        goodwill: legacy ? 0 : cost - Math.round(net * ratio),
        opening: b.delta.slice(),
        ...(legacy ? { legacy: true } : {}),
      };
    } else {
      // Retaining control makes a stake change an equity transaction.
      if (old.parent === parent && old.ratio !== ratio && cost !== old.cost) {
        const gain = realized - old.realized;
        ls.exitGain = (ls.exitGain ?? 0) - gain;
        ls.minorityCash = (ls.minorityCash ?? 0) + old.cost - cost + gain;
      }
      old.parent = parent;
      old.cost = cost;
      old.ratio = ratio;
      old.realized = realized;
    }
  }
}
function movement(b: Book, w: number, opening?: number[]) {
  const d = b.weeks.at(-1);
  return d?.[A.Count] === w
    ? d.map((v, i) => v - (opening?.[i] ?? 0))
    : (Array(A.Count).fill(0) as number[]);
}
function flow(d: number[]) {
  const pl = earnings(d);
  return {
    operatingCF:
      pl.net +
      d[A.Gain] +
      d[A.Disposal] +
      d[A.Income] +
      d[A.Depreciation] -
      d[A.Receivable] -
      d[A.Inventory] -
      d[A.Payable] -
      d[A.Unpaid],
    investingCF:
      -d[A.Plant] -
      d[A.Depreciation] -
      d[A.Securities] -
      d[A.Gain] -
      d[A.Disposal] -
      d[A.Income],
    financingCF:
      -d[A.Loan] - d[A.Capital] - d[A.Dividend] - d[A.Treasury] - d[A.Retained],
  };
}
// Include operations up to the merger even though the closed company will
// no longer participate in this week's standalone close.
export function absorbPeriod(g: Game, id: number) {
  requirePlayableMoneyWorld(g);
  const ls = ledger(g),
    entry = ls.basis[id],
    b = book(g, id);
  if (!entry) return;
  const first = entry.week === g.week;
  const d = b.delta.map((v, i) => v - (first ? entry.opening[i] : 0)),
    cf = flow(d),
    p = earnings(d);
  const skip = (ls.noncash ??= { operating: 0, investing: 0, financing: 0 });
  skip.operating -= cf.operatingCF;
  skip.investing -=
    cf.investingCF +
    (first && !entry.legacy ? b.balance[A.Cash] - d[A.Cash] : 0);
  skip.financing -= cf.financingCF;
  const pl = (ls.absorbedPL ??= { sales: 0, operating: 0, net: 0 });
  pl.sales += p.sales;
  pl.operating += p.operating;
  pl.net += p.net;
  ls.mergedGoodwill = (ls.mergedGoodwill ?? 0) + entry.goodwill;
}
export function standalone(
  g: Game,
  id: number,
  week = g.week - 1,
): GroupReport {
  requirePlayableMoneyWorld(g);
  const b = book(g, id),
    d = movement(b, week),
    p = earnings(d);
  return {
    week,
    sales: p.sales,
    net: p.net,
    operating: p.operating,
    minorityProfit: 0,
    cash: b.balance[A.Cash],
    assets: assets(b.balance),
    liabilities: liabilities(b.balance),
    equity: netAssets(b),
    minority: 0,
    goodwill: 0,
    ...flow(d),
    internalSales: 0,
    deferred: 0,
    loans: 0,
    credit: 0,
    income: 0,
  };
}
export function closeGroup(g: Game, w: number) {
  if(g.moneyUnit==="JPY")return closeYenGroup(g,w);
  requirePlayableMoneyWorld(g);
  const ls = g.group;
  if (
    !ls ||
    w < 1 ||
    (!ls.rows.length && !Object.keys(ls.basis).length && !ls.noncash)
  )
    return;
  const home = g.companies.length,
    report = standalone(g, home, w);

  if (ls.absorbedPL) {
    report.sales += ls.absorbedPL.sales;
    report.operating += ls.absorbedPL.operating;
    report.net += ls.absorbedPL.net;
    delete ls.absorbedPL;
  }
  report.goodwill = ls.mergedGoodwill ?? 0;
  report.assets += report.goodwill;
  const scope = new Set([home, ...Object.keys(ls.basis).map(Number)]);
  const graph = ownershipGraph(g.economy.exchange!);
  const stakes = new Map([[home, 1]]);
  let acquired = 0;
  for (const id of subsidiaries(graph, home)) {
    const entry = ls.basis[id];
    if (!entry) continue;
    const b = book(g, id),
      first = entry.week === w,
      d = movement(b, w, first ? entry.opening : undefined),
      p = earnings(d),
      cf = flow(d);
    const share = entry.ratio * (stakes.get(entry.parent) ?? 1);
    stakes.set(id, share);
    if (first && !entry.legacy) acquired += b.balance[A.Cash] - d[A.Cash];
    report.sales += p.sales;
    report.net += p.net;
    report.operating += p.operating;
    report.cash += b.balance[A.Cash];
    report.assets += assets(b.balance) + entry.goodwill;
    report.goodwill += entry.goodwill;
    report.liabilities += liabilities(b.balance);
    report.minority += Math.round(netAssets(b) * (1 - share));
    report.minorityProfit += Math.round(p.net * (1 - share));
    report.operatingCF += cf.operatingCF;
    report.investingCF += cf.investingCF;
    report.financingCF += cf.financingCF;
    for (const [key, h] of Object.entries(g.economy.exchange![id].holders))
      if (scope.has(+key)) {
        report.assets -= h.cost;
        report.minority -= Math.round(h.cost * (1 - (stakes.get(+key) ?? 1)));
      }
  }
  for (const id of scope) {
    const items =
      id === home
        ? g.items
        : Object.values(g.economy.firms[id].business!.inventory);
    for (const p of items) report.deferred += p?.deferred ?? 0;
  }
  report.loans = ls.loans.reduce(
    (n, l) => n + (scope.has(l.from) && scope.has(l.to) ? l.amount : 0),
    0,
  );
  report.assets -= report.loans + ls.credit + report.deferred;
  report.liabilities -= report.loans + ls.credit;
  report.equity = report.assets - report.liabilities - report.minority;
  report.internalSales = ls.sales;
  report.credit = ls.credit;
  report.income = ls.income;
  report.sales -= ls.sales;
  const margin = report.deferred - ls.previousMargin;
  report.operating -= margin;
  report.net -= ls.income + margin;
  const internalCapital = ls.capital ?? 0;
  report.financingCF += ls.income - internalCapital + (ls.minorityCash ?? 0);
  report.investingCF +=
    acquired - ls.income + internalCapital - (ls.minorityCash ?? 0);
  report.investingCF -= ls.exitCash ?? 0;
  report.net += ls.exitGain ?? 0;
  if (ls.noncash) {
    report.operatingCF -= ls.noncash.operating;
    report.investingCF -= ls.noncash.investing;
    report.financingCF -= ls.noncash.financing;
    delete ls.noncash;
  }
  ls.exitCash = ls.exitGain = ls.minorityCash = 0;
  ls.rows.push(report);
  ls.previousMargin = report.deferred;
  ls.sales = ls.credit = ls.income = ls.capital = 0;
}
