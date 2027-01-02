import { assertMoney, sumMoney, subtractMoney } from "./money";
import { A, assets, equity, closedStatements, type Book } from "./accounting";
import { equipmentCashQuarter } from "./equipmentCash";
import {
  actualPeriod,
  publishedActuals,
  type PublicQuarter,
} from "./stockOutlook";
import { publicYenQuote, type Stock } from "./stocks";
/** Supplemental public facts only; sales, operating and net remain in Outlook.actuals. */
export interface PublicFinancial {
  moneyUnit?: "JPY";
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
  const yen = b.moneyUnit === "JPY";
  if (yen !== (a.moneyUnit === "JPY") || (yen && (a.complete !== true || a.last-a.first !== 12))) return;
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
    (yen && !s.complete) ||
    s.sales !== a.result.sales ||
    s.operating !== a.result.operating ||
    s.net !== a.result.net
  )
    return;
  const equipment = equipmentCashQuarter(b, a.first, a.last);
  if (yen && equipment.acquired !== undefined) {
    if (assertMoney(equipment.acquired) < 0 || assertMoney(equipment.sold!) < 0)
      throw Error("円公表設備現金観測が不正です");
  }
  return {
    ...(yen ? { moneyUnit: "JPY" as const } : {}),
    first: a.first,
    last: a.last,
    published: a.published,
    startAssets: assets(s.start,a.moneyUnit),
    endAssets: assets(s.end,a.moneyUnit),
    startEquity: equity(s.start,a.moneyUnit) || 0,
    endEquity: equity(s.end,a.moneyUnit) || 0,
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
      : { freeCashFlow: yen ? subtractMoney(s.operatingCF, equipment.acquired!) : s.operatingCF - equipment.acquired! }),
  };
}
function safeYenSum(values:readonly number[]) {try{return sumMoney(values);}catch{return undefined;}}
const ratio = (a: number | undefined, b: number | undefined, k = 100) =>
  a != null && b != null && b > 0 ? (a * k) / b : null;
const yoy = (a: number | undefined, b: number | undefined) =>
  a != null && b != null ? ratio(a - b, b) : null;
export function validYenFinancial(r:PublicFinancial) {
  if(r.moneyUnit!=="JPY")return false;
  const numeric=[r.first,r.last,r.published,r.startAssets,r.endAssets,r.startEquity,r.endEquity,r.cash,r.debt,
    r.depreciation,r.dividend,r.operatingCF];
  if(!numeric.every(Number.isSafeInteger)||r.first<1||r.last-r.first!==12||(r.first-1)%13!==0||
      [r.startAssets,r.endAssets,r.cash,r.debt,r.depreciation,r.dividend].some(n=>n<0))return false;
  // Equity and operating/free CF can be negative. Absent optional cash-flow
  // evidence is not equivalent to zero acquisition or disposal.
  if((r.equipmentAcquired===undefined)!==(r.equipmentSold===undefined))return false;
  if(r.equipmentAcquired!==undefined &&
      (![r.equipmentAcquired,r.equipmentSold].every(Number.isSafeInteger)||r.equipmentAcquired<0||r.equipmentSold!<0))return false;
  if(r.freeCashFlow!==undefined){
    if(!Number.isSafeInteger(r.freeCashFlow)||r.equipmentAcquired===undefined||r.cashFlowUnknown)return false;
    try{if(subtractMoney(r.operatingCF,r.equipmentAcquired)!==r.freeCashFlow)return false;}catch{return false;}
  }
  return true;
}
function currentFinancials(x: Stock, asOf: number) {
  return (x.publicFinancials ?? [])
    .filter(
      (r) => r.published <= asOf && r.last <= r.published && r.last >= r.first &&
        (r.moneyUnit!=="JPY" || validYenFinancial(r)),
    )
    .slice()
    .sort((a, b) => a.last - b.last || a.published - b.published);
}
/** Until native share pricing is connected, prevent all mixed-unit comparisons. */
export function hasYenPublicFinancials(x: Stock, asOf: number) {
  return x.listed && ([...(x.outlook?.actuals??[]),...(x.publicFinancials??[])].some(
    r=>r.moneyUnit==="JPY" && r.published<=asOf && r.last<=r.published));
}
export function compatiblePublicStockCurrency(x:Stock,asOf:number) {
  const rows=[...(x.outlook?.actuals??[]),...(x.publicFinancials??[]),...(x.publicSegments??[]),...(x.outlook?.guidance??[])]
    .filter(r=>r.published<=asOf);
  const estimates=(x.outlook?.consensus??[]).filter(r=>r.week<=asOf);
  return [...rows,...estimates].every(r=>r.moneyUnit===x.moneyUnit);
}
/** Compare issuers using only public snapshots available at the stated date. */
export function companyFinancialMetrics(x: Stock, asOf: number) {
  const visible = x.listed ? publishedActuals(x.outlook?.actuals ?? [], asOf) : [];
  const yen = x.moneyUnit==="JPY" || hasYenPublicFinancials(x,asOf);
  const compatible = compatiblePublicStockCurrency(x,asOf);
  const actuals = yen && visible.some(r=>r.moneyUnit !== "JPY") ? [] : visible;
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
        (f.moneyUnit === "JPY") === yen && actuals.some(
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
      ? yen ? safeYenSum(supplementary.map(r=>r[key]!)) : supplementary.reduce((s, r) => s + r[key]!, 0)
      : undefined;
  const depreciation = sum("depreciation"),
    dividend = sum("dividend"),
    cfo = sum("operatingCF"),
    capex = sum("equipmentAcquired"),
    equipmentSold = sum("equipmentSold"),
    fcf = sum("freeCashFlow");
  const ebitda =
    annual && depreciation != null
      ? yen ? safeYenSum([annual.operating, depreciation]) : annual.operating + depreciation
      : undefined;
  const quote=yen&&compatible ? publicYenQuote(x,asOf) : undefined;
  const marketCap =
    yen ? quote?.marketCap : x.listed && x.issued > x.treasury
      ? (x.issued - x.treasury) * x.price
      : undefined;
  let ev: number|undefined;
  if(latest && marketCap!=null){
    if(yen){try {ev=sumMoney([marketCap,latest.debt,-latest.cash]);} catch{/* unavailable */}}
    else ev=marketCap+latest.debt-latest.cash;
  }
  const recentForecast=yen&&compatible ? x.outlook?.consensus.filter(r=>r.moneyUnit==="JPY" && r.week<=asOf &&
    r.forward.last-r.forward.first===51 && r.forward.last>=asOf && Number.isSafeInteger(r.forward.range.median.net)).at(-1):undefined;
  const earningsPerUnit=quote&&annual ? annual.net/quote.units : null;
  const bookPerUnit=quote&&latest ? latest.endEquity/quote.units : null;
  const forwardEarningsPerUnit=quote&&recentForecast ? recentForecast.forward.range.median.net/quote.units : null;
  return {
    ...(yen ? { moneyUnit:"JPY" as const, quoteWeek:quote?.week,
      eps:earningsPerUnit,bps:bookPerUnit,forecastEps:forwardEarningsPerUnit,
      epsPerTradingUnit:earningsPerUnit,bpsPerTradingUnit:bookPerUnit,forecastEpsPerTradingUnit:forwardEarningsPerUnit,
      epsPerShare:earningsPerUnit==null?null:earningsPerUnit/(x.lot??1),
      bpsPerShare:bookPerUnit==null?null:bookPerUnit/(x.lot??1),
      forecastEpsPerShare:forwardEarningsPerUnit==null?null:forwardEarningsPerUnit/(x.lot??1),
      per:earningsPerUnit!=null && earningsPerUnit>0 && quote ? quote.lotPrice/earningsPerUnit : null,
      pbr:bookPerUnit!=null && bookPerUnit>0 && quote ? quote.lotPrice/bookPerUnit : null,
      forecastPer:forwardEarningsPerUnit!=null && forwardEarningsPerUnit>0 && quote ? quote.lotPrice/forwardEarningsPerUnit : null,
      yield:ratio(dividend,marketCap)
    } : {}),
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
      first && end ? (yen ? first.startEquity/2+end.endEquity/2 : (first.startEquity + end.endEquity) / 2) : undefined,
    ),
    roa: ratio(
      annual?.net,
      first && end ? (yen ? first.startAssets/2+end.endAssets/2 : (first.startAssets + end.endAssets) / 2) : undefined,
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
