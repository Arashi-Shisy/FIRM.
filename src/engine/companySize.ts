import type { Business } from "./business";
import type { Unit } from "./types";

export const sizeLabels = [
  "零細企業",
  "中小企業",
  "中堅企業",
  "大企業",
] as const;
export type SizeTier = 0 | 1 | 2 | 3;
export interface SizeReview {
  week: number;
  tier: SizeTier;
  employees: number;
  activeUnits: number;
  annualSales?: number; // Actual 52 consecutive closed weeks, 万円.
}

const thresholds = [10, 30, 50] as const;

// Staff is the primary criterion. Exceptionally productive firms near a
// boundary can qualify from actual annual turnover and staffed operations.
export function sizeTier(
  employees: number,
  activeUnits: number,
  annualSales?: number,
): SizeTier {
  let tier: SizeTier = 0;
  for (const [i, floor] of thresholds.entries()) {
    if (
      employees >= floor ||
      (employees >= Math.ceil(floor * 0.8) &&
        activeUnits >= Math.ceil(floor / 2) &&
        annualSales != null &&
        annualSales >= floor * 4000)
    )
      tier = (i + 1) as SizeTier;
  }
  return tier;
}
type SalesWeek = { week: number; sales: number };
export function measureSize(
  week: number,
  employees: number,
  units: readonly Unit[],
  history: readonly SalesWeek[],
): SizeReview {
  const activeUnits = units.filter(
    (u) => u.ids.length && (u.task || u.inbound != null),
  ).length;
  const rows = history.slice(-52);
  const complete =
    rows.length === 52 &&
    rows.every((r, i) => r.week === week - 51 + i && Number.isFinite(r.sales));
  const annualSales = complete
    ? rows.reduce((n, row) => n + row.sales, 0)
    : undefined;
  return {
    week,
    tier: sizeTier(employees, activeUnits, annualSales),
    employees,
    activeUnits,
    ...(annualSales == null ? {} : { annualSales }),
  };
}

// An old save may not have a review. Read its currently observably recorded
// staffing and closing history without manufacturing a historical event.
export function observedSize(
  week: number,
  employees: number,
  business: Pick<Business, "units" | "sizeReview"> | undefined,
  history: readonly SalesWeek[],
): SizeReview {
  return (
    business?.sizeReview ??
    measureSize(week, employees, business?.units ?? [], history)
  );
}

// The stored operating seed scale is independent of this descriptive tier.
// No capital, capacity, wages, recruitment, contracts or RNG are modified.
export function reviewSize(
  business: Business,
  week: number,
  employees: number,
  history: readonly SalesWeek[],
) {
  if (week < 0 || week % 13 !== 0) return;
  if (business.sizeReview && business.sizeReview.week >= week) return;
  const previous = business.sizeReview;
  const next = measureSize(week, employees, business.units, history);
  business.sizeReview = next;
  if (previous && previous.tier !== next.tier && business.management) {
    const label = sizeLabels[next.tier];
    business.management.events.push({
      week,
      text:
        "企業規模が" +
        sizeLabels[previous.tier] +
        "から" +
        label +
        (next.tier > previous.tier ? "へ成長" : "へ縮小") +
        "。従業員" +
        next.employees +
        "名、稼働ユニット" +
        next.activeUnits +
        "件",
    });
  }
}
