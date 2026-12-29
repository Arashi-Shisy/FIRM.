import { staffSnapshot, weeklyNews } from "./news";
import { cashPlan, earnings } from "./accounting";
import { markets } from "./economy";
import { careers } from "./careers";
import type { Game } from "./types";
import { random } from "./catalog";
export function advance(g: Game) {
  if (g.book?.failed) throw Error("倒産した会社です");
  const { wages, interest } = cashPlan(g);
  const active = g.units.filter((u) => u.task && u.ids.length);
  markets(g, g.week);
  const row = g.book!.weeks.at(-1)!;
  const { net, sales } = earnings(row);
  for (const c of g.companies)
    c.rate = Math.min(110, Math.max(90, c.rate + random(g, 7) - 3));
  for (const p of g.people)
    if (p.hired) p.previousSkills = p.skills.slice();
    else if (p.previousSkills) delete p.previousSkills;
  const staff = staffSnapshot(g);
  const events = careers(g);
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
