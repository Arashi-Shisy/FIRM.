import { advertisingFee, recruitmentFee } from "./activityCosts";
import { addMoney, resolveMoneyUnit } from "./money";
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
  const yen = resolveMoneyUnit(g.moneyUnit) === "JPY";
  if (yen !== (resolveMoneyUnit(g.book?.moneyUnit) === "JPY"))
    throw Error("活動予測と帳簿の金額単位が不一致です");
  const add = (a: number, b: number) => yen ? addMoney(a, b) : a + b;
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
      if (counted) research = add(research, spec.fee);
    } else if (t.role === 4) {
      if (counted && t.campaign && !t.campaign.result)
        recruiting = add(recruiting, recruitmentFee(t.campaign.mode, g.moneyUnit));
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
      if (counted) advertising = add(advertising, advertisingFee(t.budget, g.moneyUnit));
    }
  }
  return { research, advertising, recruiting };
}
