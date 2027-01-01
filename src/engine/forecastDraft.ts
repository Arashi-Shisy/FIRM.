import { productionPlan, type Plan } from "./planning";
import { activitySpending } from "./activitySpending";
import type { Game } from "./types";
import { A, earnings, type Book } from "./accounting";
import { fiscalPeriod, type FinancialResult } from "./stockOutlook";

// Private management run-rate scenario. Do not use this function in analyst
// estimates or publish its result automatically. Open-week deltas are excluded.
export function privateGuidanceDraft(
  book: Book | undefined,
  week: number,
  founded: number,
) {
  const period = fiscalPeriod(week, founded);
  const rows = (book?.weeks ?? []).filter((r) => r[A.Count + 1] < week);
  const recent = rows.slice(-13);
  const elapsed = rows.filter(
    (r) => r[A.Count] >= period.first && r[A.Count + 1] <= period.last,
  );
  const sum = (r: number[][]): FinancialResult =>
    r.reduce(
      (v, row) => {
        const e = earnings(row);
        return {
          sales: v.sales + e.sales,
          operating: v.operating + e.operating,
          net: v.net + e.net,
        };
      },
      { sales: 0, operating: 0, net: 0 },
    );
  const actual = sum(elapsed),
    rate = sum(recent);
  const remaining = Math.max(0, period.last - week + 1);
  const sampleWeeks = recent.reduce(
    (v, r) => v + r[A.Count + 1] - r[A.Count] + 1,
    0,
  );
  const expected = sampleWeeks
    ? {
        sales: Math.max(
          0,
          Math.round(actual.sales + (rate.sales / sampleWeeks) * remaining),
        ),
        operating: Math.round(
          actual.operating + (rate.operating / sampleWeeks) * remaining,
        ),
        net: Math.round(actual.net + (rate.net / sampleWeeks) * remaining),
      }
    : undefined;
  return { ...period, actual, remaining, sampleWeeks, expected };
}

// Accrual scenario. Inventory purchases and loan principal are not expenses.
export function plannedGuidance(
  g: Game,
  founded: number,
  plan: Plan = productionPlan(g),
  staff?: number[],
  strategy?: string,
) {
  const sample = privateGuidanceDraft(g.book, g.week, founded);
  const recent = (g.book?.weeks ?? [])
    .filter((r) => r[A.Count + 1] < g.week)
    .slice(-13);
  const total = (a: A) => recent.reduce((v, d) => v + d[a], 0);
  const revenue = -total(A.Sales);
  const rate = revenue / Math.max(1, sample.sampleWeeks);
  let contracts = 0,
    capacity = 0,
    cost = 0;
  const company = g.controlledId ?? g.companies.length;
  for (const d of g.economy.contracts)
    if (
      d.seller === company &&
      (d.status === "active" || d.status === "pending")
    )
      contracts += d.count * (d.price ?? 0);
  for (const [i, n] of plan.planned) {
    const p = g.items[i];
    capacity += n * p.price;
    cost += n * (p.cost ?? p.value ?? p.price);
  }
  for (const unit of plan.shops.keys()) {
    const counts = plan.storeUnits.get(unit)!;
    const t = unit.task;
    if (t?.role !== 3) continue;
    for (const i of t.list) {
      const p = g.items[i];
      if (p.own) continue;
      const qty = counts.get(i) ?? 0;
      capacity += (qty * p.price * t.rate) / 100;
      cost += qty * (p.value ?? p.cost ?? p.price);
    }
  }
  const utilization =
    strategy === "成長投資" ? 0.75 : strategy === "堅実経営" ? 0.5 : 0.6;
  const sales = Math.max(
    contracts,
    rate * 0.75 + capacity * utilization * 0.25,
  );
  const ratio =
    revenue > 0 ? total(A.Cost) / revenue : capacity ? cost / capacity : 1;
  const wages = staff
    ? staff.reduce((v, i) => v + g.people[i].salary, 0)
    : g.people.reduce((v, p) => v + (p.hired ? p.salary : 0), 0);
  const dep = (g.book?.equipment ?? []).reduce(
    (v, [amount, life]) => v + (life ? amount / life : 0),
    0,
  );
  const fees = activitySpending(g);
  const operating =
    sales * (1 - ratio) -
    wages -
    plan.maintenance -
    dep -
    fees.research -
    fees.recruiting -
    fees.advertising;
  const ordinary =
    operating -
    Math.ceil((g.debt * (g.economy.rate - 3 * g.economy.bank)) / 10000);
  const net = ordinary - Math.max(0, Math.floor(ordinary * 0.2));
  const project = (key: keyof FinancialResult, n: number) =>
    Math.round(sample.actual[key] + sample.remaining * n) || 0;
  return {
    ...sample,
    expected: {
      sales: project("sales", sales),
      operating: project("operating", operating),
      net: project("net", net),
    },
  };
}
