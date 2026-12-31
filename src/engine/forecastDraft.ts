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
