import { requirePlayableMoneyWorld } from "./money";
import { planDelegation } from "./commands";
import { consumerMarketMetrics } from "./marketDiagnostics";
import { closeVoluntarily } from "./closure";
import { recruitingRound } from "./recruitment";
import { staffSnapshot, weeklyNews } from "./news";
import { cashPlan, earnings } from "./accounting";
import { markets } from "./economy";
import { careers } from "./careers";
import type { Game } from "./types";
import { incorporate } from "./startups";
import { reviewExecutives } from "./executives";
function beginWeek(g: Game) {
  for (const [id, f] of g.economy.firms.entries())
    if (f.business?.management?.entry?.closing) closeVoluntarily(g, id);
  incorporate(g);
}
function personnelRound(g: Game) {
  const events = careers(g);
  reviewExecutives(g);
  return events;
}
export function prepareMarkets(g: Game, progress?: (week: number) => void) {
  requirePlayableMoneyWorld(g);
  for (let w = 1; w <= 104; w++) {
    beginWeek(g);
    markets(g, g.week, true, true);
    personnelRound(g);
    g.week++;
    recruitingRound(g);
    progress?.(w);
    if (w < 52 || w % 13) continue;
    const rows = g.economy.markets
      .filter((m) => m && !m.material)
      .map(consumerMarketMetrics);
    const total = rows.reduce((n, m) => n + m.demand, 0);
    const supply = rows.reduce((n, m) => n + m.supply, 0);
    const competitive = rows.filter((m) => m.knownProducers >= 2);
    const active = g.economy.firms.filter((f) => f.history.at(-1)?.sales);
    if (
      supply >= total * 0.82 &&
      competitive.length >= rows.length * 0.65 &&
      active.length >= g.companies.length * 0.65
    )
      break;
  }
}
export function advance(g: Game) {
  requirePlayableMoneyWorld(g);
  if (g.book?.failed) throw Error("倒産した会社です");
  beginWeek(g);
  const { wages, interest } = cashPlan(g);
  const active = g.units.filter((u) => u.task && u.ids.length);
  markets(g, g.week);
  const row = g.book!.weeks.at(-1)!;
  const { net, sales } = earnings(row);
  for (const p of g.people)
    if (p.hired) p.previousSkills = p.skills.slice();
    else if (p.previousSkills) delete p.previousSkills;
  const staff = staffSnapshot(g);
  const events = personnelRound(g);
  if (g.history.length >= 104) g.history.splice(0, g.history.length - 103);
  g.history.push({
    week: g.week++,
    cash: g.cash,
    sales,
    wages,
    interest,
    net,
    accrual: true,
    staff: g.people.filter((p) => p.hired).length,
    units: g.units.length,
    brand: g.brand,
    stock: g.stock,
    log: active.map((u) => u.name + "　" + u.status).concat(events),
  });
  recruitingRound(g);
  planDelegation(g);
  weeklyNews(g, staff);
}
export function nextWeek(state: Game): Game {
  const draft = {
    ...structuredClone({ ...state, history: [] }),
    history: [...state.history],
  };
  advance(draft);
  return draft;
}
