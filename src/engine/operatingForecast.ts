import type { Game } from "./types";
import { loadPoints, tradePoints } from "./types";
import { inputQty, skill } from "./catalog";
import { operatingCost } from "./facilities";
import { productionPlan } from "./planning";
import { negotiate } from "./exchange";
import { canTrade, tradeStaffing } from "./partners";

// A funding scenario, not the actual weekly simulation. Do not mutate state,
// use RNG, or hide funding requirements merely because the company lacks cash.
export function operatingForecast(g: Game, excludeUnit?: number) {
  const scope =
    excludeUnit == null
      ? g
      : {
          ...g,
          units: g.units.map((u, i) =>
            i === excludeUnit ? { ...u, ids: [], task: null } : u,
          ),
        };
  const units = scope.units;
  let operating = 0,
    spotOut = 0,
    spotCreditOut = 0;
  let unquotedItems = 0;
  if (
    !units.some(
      (u) => u.ids.length && (u.task?.role === 1 || u.task?.role === 6),
    )
  )
    return { operating, spotOut, spotCreditOut, unquotedItems };

  const plan = productionPlan(scope);
  const made = new Map<number, number>();
  for (const [id, n] of plan.planned) {
    const p = scope.items[id];
    operating += n * operatingCost(p);
    const category = p.own
      ? scope.items.findIndex((x) => !x.own && x.name === p.category)
      : id;
    if (category < 0) continue;
    // Output reserved for wholesale contracts is not available for own inputs.
    const supplied = n - (plan.sales.get(id) ?? 0);
    made.set(category, (made.get(category) ?? 0) + supplied);
  }
  const remaining = new Map<number, number>();
  const attempted = new Set<string>();
  for (const u of units) {
    const t = u.task;
    if (t?.role !== 6 || !t.buy || !u.ids.length) continue;
    const deal = t.contractId
      ? g.economy.contracts.find((d) => d.id === t.contractId)
      : undefined;
    if (t.contractId && deal?.status !== "active" && deal?.status !== "pending")
      continue;
    if (t.count === (deal?.count ?? 0)) continue;
    const id = t.item;
    if (remaining.get(id) == null) {
      remaining.set(
        id,
        Math.max(
          0,
          (plan.needs.get(id) ?? 0) -
            inputQty(scope, id) -
            (plan.buys.get(id) ?? 0) -
            (made.get(id) ?? 0),
        ),
      );
    }
    let left = Math.min(t.count - (deal?.count ?? 0), remaining.get(id)!);
    if (left <= 0) continue;
    let points =
      tradePoints(skill(scope, u)) - (deal ? loadPoints.contract : 0);
    for (const company of deal
      ? [...(t.backups ?? []), t.company]
      : [t.company, ...(t.backups ?? [])]) {
      if (!left || points < loadPoints.spot) break;
      if (
        company === (g.controlledId ?? g.companies.length) ||
        !canTrade(scope, id, company, true)
      )
        continue;
      const key = company + "/" + id;
      if (attempted.has(key)) continue;
      attempted.add(key);
      points -= loadPoints.spot;
      if (!tradeStaffing(scope, id, company, true).candidates) continue;
      const q = negotiate(
        scope,
        { ...t, company, count: left },
        skill(scope, u),
      );
      if (!q.accepted || (t.priceLimit != null && q.price > t.priceLimit))
        continue;
      const n = Math.min(left, q.capacity);
      if (!n) continue;
      if (t.credit) spotCreditOut += n * q.price;
      else spotOut += n * q.price;
      left -= n;
      remaining.set(id, remaining.get(id)! - n);
    }
  }
  unquotedItems = [...remaining.values()].filter((n) => n > 0).length;
  return { operating, spotOut, spotCreditOut, unquotedItems };
}
