import { closeVoluntarily } from "./closure";
import { recruitingRound } from "./recruitment";
import { staffSnapshot, weeklyNews } from "./news";
import { cashPlan, earnings } from "./accounting";
import { markets } from "./economy";
import { careers } from "./careers";
import type { Game } from "./types";
import { incorporate } from "./startups";
import { reviewExecutives } from "./executives";
export function advance(g: Game) {
  if (g.book?.failed) throw Error("倒産した会社です");
  for (const [id, f] of g.economy.firms.entries())
    if (f.business?.management?.entry?.closing) closeVoluntarily(g, id);
  incorporate(g);
  const { wages, interest } = cashPlan(g);
  const active = g.units.filter((u) => u.task && u.ids.length);
  markets(g, g.week);
  const row = g.book!.weeks.at(-1)!;
  const { net, sales } = earnings(row);
  for (const p of g.people)
    if (p.hired) p.previousSkills = p.skills.slice();
    else if (p.previousSkills) delete p.previousSkills;
  const staff = staffSnapshot(g);
  const events = careers(g);
  reviewExecutives(g);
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
