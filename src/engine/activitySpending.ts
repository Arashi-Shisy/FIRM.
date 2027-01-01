import { skill } from "./catalog";
import { forecast } from "./design";
import { available } from "./lifecycle";
import { finished, releases } from "./publicity";
import type { Game } from "./types";

// A budget, not a payment: assume all currently assigned eligible activities
// are funded. The execution engine can still pause them if cash is insufficient.
export function activitySpending(
  g: Game,
  excludeUnit?: number,
  include?: ReadonlySet<number>,
) {
  let research = 0,
    advertising = 0,
    recruiting = 0,
    ir = false;
  if (g.book?.failed != null) return { research, advertising, recruiting };
  for (const [index, u] of g.units.entries()) {
    if (index === excludeUnit || !u.ids.length || !u.task) continue;
    const t = u.task;
    const counted = !include || include.has(index);
    if (t.role === 0) {
      const p = g.items[t.item];
      if (t.done || !p || !available(p, t)) continue;
      const spec = forecast(g, t, skill(g, u), u.ids.length);
      if (p.own && spec.q === p.q && spec.efficiency <= (p.efficiency ?? 1))
        continue;
      if (counted) research += spec.fee;
    } else if (t.role === 4) {
      if (counted && t.campaign && !t.campaign.result)
        recruiting += t.campaign.mode === 2 ? 4 : 2;
    } else if (t.role === 5) {
      if (finished(t)) continue;
      if (t.mode === 0) {
        const p = g.items[t.item];
        if (!p || !available(p, t)) continue;
      }
      if (t.mode === 2) {
        // IR executes at most once per company per week, in unit order.
        if (
          ir ||
          g.economy.announcement ||
          !releases(g).some((event) => event.key === t.message)
        )
          continue;
        ir = true;
      }
      if (counted) advertising += t.budget ?? 5;
    }
  }
  return { research, advertising, recruiting };
}
