import { shopUnits } from "./retailDemand";
import type { Company } from "./business";
import { capacity } from "./catalog";
import { estimate, operatingCost } from "./facilities";
import { indexFor } from "./indexes";
import { preparing, strategy } from "./lifecycle";
import type { Management } from "./management";
import { npcLaunchDecision, shouldStageNPCLaunch } from "./npcLaunch";
import { canTrade, tradeStaffing } from "./partners";
import { productionPlan } from "./planning";
import { lines, pack } from "./portfolio";
import { availableCash, weeklyFixed } from "./workforce";

// Only new assignments opt in. Re-entry can follow a previous generation.
export function developmentLaunch(
  c: Company,
  item: number,
  beforeFounding: boolean,
  spare: number,
  fixed = weeklyFixed(c),
) {
  const g = c.state,
    x = g.items[item];
  if (beforeFounding) return {};
  let predecessor: number | undefined;
  for (const [id, p] of g.items.entries())
    if (p.own && p.category === x.name && !preparing(p)) predecessor = id;
  return {
    ...(predecessor == null ? {} : { predecessor }),
    ...(shouldStageNPCLaunch(x, beforeFounding, spare, fixed)
      ? { prepareLaunch: true }
      : {}),
  };
}

export function reviewLaunches(c: Company, m: Management, reserve: number) {
  const g = c.state;
  if (c.controller !== "policy") return;
  const pending = new Set<number>();
  for (const u of g.units) {
    const t = u.task ?? u.vacancy;
    if (!t || (t.role !== 1 && t.role !== 2 && t.role !== 3)) continue;
    const ids =
      t.role === 3
        ? t.list
        : t.role === 1
          ? [t.item]
          : lines(t)
              .filter((r) => !r.buy)
              .map((r) => r.item);
    for (const id of ids)
      if (preparing(g.items[id]) && g.items[id].life!.launch!.scheduled == null)
        pending.add(id);
  }
  if (!pending.size) return;
  const lookup = indexFor(g);
  const plan = productionPlan(g, lookup.contracts[c.id], c.id);
  const fixed = weeklyFixed(c);
  const spare = availableCash(c, reserve);
  for (const item of pending) {
    const p = g.items[item],
      market = lookup.categories.get(p.category!)!;
    let salesCapacity = 0;
    for (const [u, slots] of plan.shops) {
      const t = u.task;
      if (t?.role === 3 && t.list.includes(item))
        salesCapacity += shopUnits(g.items, t.list, slots).get(item) ?? 0;
    }
    for (const u of g.units) {
      if (u.role !== 2 || !u.ids.length) continue;
      for (const t of lines(u.task))
        if (
          !t.buy &&
          t.item === item &&
          t.company !== c.id &&
          canTrade(g, item, t.company, false) &&
          tradeStaffing(g, market, t.company, false).candidates
        )
          salesCapacity += t.count;
    }
    const planned = plan.planned.get(item) ?? 0;
    const cash = Math.max(0, g.cash - plan.reservedCash - fixed);
    const producible = Math.min(
      planned,
      capacity(g, p),
      Math.floor(cash / operatingCost(p)),
    );
    const decision = npcLaunchDecision(p, g.week, {
      salesCapacity,
      producible,
      cashHeadroom: spare,
      weeklyFixed: fixed,
      openingCost: planned ? planned * estimate(g, item, planned).direct : 0,
    });
    if (decision.action === "schedule") {
      strategy(
        g,
        { type: "product", item, action: "schedule", week: decision.week },
        c.id,
      );
      if (decision.announce)
        strategy(g, { type: "product", item, action: "announce" }, c.id);
      for (const { task } of g.units)
        if (task?.role === 1 && task.item === item)
          task.stock = Math.min(task.stock ?? Infinity, decision.stockTarget);
    } else if (decision.action === "blocked") {
      const entry = m.entry;
      if (entry && entry.stage !== "営業中") {
        entry.reason =
          decision.reason === "供給不足" ? "調達困難" : decision.reason;
        continue; // The entry review owns any rebuilding and equipment changes.
      }
      if (decision.reason === "販路不足") {
        const store = [...plan.shops].find(
          ([u, n]) =>
            u.task?.role === 3 &&
            !u.task.list.includes(item) &&
            u.task.list.length < Math.min(n, 3),
        )?.[0].task;
        if (store?.role === 3) {
          store.list.push(item);
          continue;
        }
      }
      // Ordinary quarterly staffing can still fill vacancies during the first quarter.
      if (g.week % 13 || g.week - p.life!.launch!.completed < 13) continue;
      // Drop only the stalled expansion's assignments. Keep the SKU and its lots.
      for (const u of g.units) {
        const t = u.task ?? u.vacancy;
        if (!t) continue;
        if (t.role === 3 && t.list.includes(item)) {
          t.list = t.list.filter((id) => id !== item);
          if (t.list.length) continue;
        } else if (t.role === 2 && lines(t).some((r) => r.item === item)) {
          const rest = pack(lines(t).filter((r) => r.item !== item));
          if (u.task) u.task = rest;
          else u.vacancy = rest ?? undefined;
          continue;
        } else if (t.role !== 1 || t.item !== item) continue;
        u.task = null;
        delete u.vacancy;
      }
      const f = g.economy.firms[c.id];
      if (!c.output.has(market))
        g.companies[c.id].makes = f.products = f.products.filter(
          (id) => id !== market,
        );
      m.events.push({
        week: g.week,
        text: decision.reason + "のため事業計画を見直し",
        market,
      });
    }
  }
}
