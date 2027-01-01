import { A, assets, equity, closedStatements, type Book } from "./accounting";
import { equipmentCashQuarter } from "./equipmentCash";
import {
  actualPeriod,
  publishedActuals,
  type PublicQuarter,
} from "./stockOutlook";
import type { Stock } from "./stocks";
/** Supplemental public facts only; sales, operating and net remain in Outlook.actuals. */
export interface PublicFinancial {
  first: number;
  last: number;
  published: number;
  startAssets: number;
  endAssets: number;
  startEquity: number;
  endEquity: number;
  cash: number;
  debt: number;
  depreciation: number;
  dividend: number;
  operatingCF: number;
  equipmentAcquired?: number;
  equipmentSold?: number;
  freeCashFlow?: number;
  cashFlowUnknown?: "未観測" | "非現金再編";
}
/** IPO and regular release read precisely the actual closed book period. */
export function publicFinancialQuarter(
  b: Book,
  a: PublicQuarter,
): PublicFinancial | undefined {
  if (a.first < 1 || a.last < a.first || a.last > a.published) return;
  let s: ReturnType<typeof closedStatements>[number] | undefined;
  try {
    s = closedStatements(b, 13).find(
      (r) => r.first === a.first && r.last === a.last,
    );
  } catch {
    return undefined;
  }
  if (
    !s ||
    s.sales !== a.result.sales ||
    s.operating !== a.result.operating ||
    s.net !== a.result.net
  )
    return;
  const equipment = equipmentCashQuarter(b, a.first, a.last);
  return {
    first: a.first,
    last: a.last,
    published: a.published,
    startAssets: assets(s.start),
    endAssets: assets(s.end),
    startEquity: equity(s.start) || 0,
    endEquity: equity(s.end) || 0,
    cash: s.end[A.Cash],
    debt: -s.end[A.Loan] || 0,
    depreciation: s.d[A.Depreciation],
    dividend: s.d[A.Dividend],
    operatingCF: s.operatingCF,
    ...(equipment.acquired != null
      ? { equipmentAcquired: equipment.acquired, equipmentSold: equipment.sold }
      : {}),
    ...(equipment.unknown
      ? { cashFlowUnknown: equipment.unknown }
      : { freeCashFlow: s.operatingCF - equipment.acquired! }),
  };
}
const ratio = (a: number | undefined, b: number | undefined, k = 100) =>
  a != null && b != null && b > 0 ? (a * k) / b : null;
const yoy = (a: number | undefined, b: number | undefined) =>
  a != null && b != null ? ratio(a - b, b) : null;
function currentFinancials(x: Stock, asOf: number) {
  return (x.publicFinancials ?? [])
    .filter(
      (r) => r.published <= asOf && r.last <= r.published && r.last >= r.first,
    )
    .slice()
    .sort((a, b) => a.last - b.last || a.published - b.published);
}
/** Compare issuers using only public snapshots available at the stated date. */
export function companyFinancialMetrics(x: Stock, asOf: number) {
  const actuals = x.listed
    ? publishedActuals(x.outlook?.actuals ?? [], asOf)
    : [];
  const recent = actuals.at(-1),
    last = recent?.last;
  const period = last == null ? undefined : { first: last - 51, last };
  const priorPeriod =
    last == null ? undefined : { first: last - 103, last: last - 52 };
  const annual = period ? actualPeriod(actuals, period, asOf) : undefined;
  const prior = priorPeriod
    ? actualPeriod(actuals, priorPeriod, asOf)
    : undefined;
  const financials = x.listed
    ? currentFinancials(x, asOf).filter((f) =>
        actuals.some(
          (a) =>
            a.first === f.first &&
            a.last === f.last &&
            f.published >= a.published,
        ),
      )
    : [];
  const latest = financials.at(-1);
  const rows =
    annual && period
      ? actuals
          .filter((r) => r.first >= period.first && r.last <= period.last)
          .map((a) =>
            financials.findLast(
              (f) =>
                f.first === a.first &&
                f.last === a.last &&
                f.published >= a.published,
            ),
          )
      : [];
  const supplementary =
    rows.length && rows.every((r): r is PublicFinancial => !!r)
      ? (rows as PublicFinancial[])
      : undefined;
  const first = supplementary?.[0],
    end = supplementary?.at(-1);
  const sum = (
    key:
      | "depreciation"
      | "dividend"
      | "operatingCF"
      | "equipmentAcquired"
      | "equipmentSold"
      | "freeCashFlow",
  ) =>
    supplementary?.every((r) => r[key] != null)
      ? supplementary.reduce((s, r) => s + r[key]!, 0)
      : undefined;
  const depreciation = sum("depreciation"),
    dividend = sum("dividend"),
    cfo = sum("operatingCF"),
    capex = sum("equipmentAcquired"),
    equipmentSold = sum("equipmentSold"),
    fcf = sum("freeCashFlow");
  const ebitda =
    annual && depreciation != null
      ? annual.operating + depreciation
      : undefined;
  const marketCap =
    x.listed && x.issued > x.treasury
      ? (x.issued - x.treasury) * x.price
      : undefined;
  const ev =
    latest && marketCap != null
      ? marketCap + latest.debt - latest.cash
      : undefined;
  return {
    period: annual ? period : undefined,
    priorPeriod: prior ? priorPeriod : undefined,
    annual,
    prior,
    latest,
    latestQuarter: recent,
    quarterMargin: ratio(recent?.result.operating, recent?.result.sales),
    margin: ratio(annual?.operating, annual?.sales),
    roe: ratio(
      annual?.net,
      first && end ? (first.startEquity + end.endEquity) / 2 : undefined,
    ),
    roa: ratio(
      annual?.net,
      first && end ? (first.startAssets + end.endAssets) / 2 : undefined,
    ),
    equityRatio: ratio(latest?.endEquity, latest?.endAssets),
    salesGrowth: yoy(annual?.sales, prior?.sales),
    operatingGrowth: yoy(annual?.operating, prior?.operating),
    netGrowth: yoy(annual?.net, prior?.net),
    dividend,
    dividendPayout: ratio(dividend, annual?.net),
    depreciation,
    cfo,
    capex,
    equipmentSold,
    fcf,
    ebitda,
    marketCap,
    ev,
    evEbitda: ev != null && ev > 0 ? ratio(ev, ebitda, 1) : null,
  };
}
