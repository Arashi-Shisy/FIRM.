import { publicYenQuote, type Stock } from "./stocks";
import { classifySegments } from "./companySegments";
import { companyFinancialMetrics, compatiblePublicStockCurrency } from "./companyFinancials";
import {
  actualPeriod,
  type ConsensusSnapshot,
  type FiscalPeriod,
} from "./stockOutlook";

export const comparisonMetrics = {
  marketCap: "時価総額",
  sales: "実績売上高",
  operating: "実績営業利益",
  net: "実績純利益",
  margin: "実績営業利益率",
  salesGrowth: "実績売上前年比",
  operatingGrowth: "実績営業利益前年比",
  netGrowth: "実績純利益前年比",
  roe: "ROE",
  roa: "ROA",
  equityRatio: "自己資本比率",
  dividendPayout: "実績配当性向",
  actualPer: "実績52週PER",
  pbr: "公表PBR",
  ebitda: "実績EBITDA",
  evEbitda: "EV/EBITDA",
  cfo: "実績営業CF",
  fcf: "実績FCF",
  forecastSales: "予想売上高",
  forecastOperating: "予想営業利益",
  forecastNet: "予想純利益",
  forecastMargin: "予想営業利益率",
  forecastSalesGrowth: "予想売上成長率",
  forecastNetGrowth: "予想純利益成長率",
  forecastPer: "予想PER",
} as const;
export type ComparisonMetric = keyof typeof comparisonMetrics;
const actualKeys: ComparisonMetric[] = [
  "sales",
  "operating",
  "net",
  "margin",
  "salesGrowth",
  "operatingGrowth",
  "netGrowth",
  "roe",
  "roa",
  "dividendPayout",
  "actualPer",
  "ebitda",
  "evEbitda",
  "cfo",
  "fcf",
];
const balanceKeys: ComparisonMetric[] = ["equityRatio", "pbr", "evEbitda"];
const forecastKeys: ComparisonMetric[] = [
  "forecastSales",
  "forecastOperating",
  "forecastNet",
  "forecastMargin",
  "forecastSalesGrowth",
  "forecastNetGrowth",
  "forecastPer",
];
const periodSame = (a?: FiscalPeriod, b?: FiscalPeriod) =>
  !!a && !!b && a.first === b.first && a.last === b.last;
const ratio = (
  a: number | null | undefined,
  b: number | null | undefined,
  m = 1,
) =>
  a != null && b != null && Number.isFinite(a) && Number.isFinite(b) && b > 0
    ? (a * m) / b
    : null;
const growth = (a: number | undefined, b: number | undefined) =>
  a != null && b != null ? ratio(a - b, b, 100) : null;
const finite = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n);
const known = (s: string) => s !== "不明" && s !== "複合";
const active = (x: Stock, asOf: number) =>
  x.listed &&
  x.issued > x.treasury &&
  Number.isFinite(x.price) &&
  x.price > 0 &&
  !(x.events ?? []).some((e) => e.week <= asOf && e.text === "倒産・売買停止");
function snapshot(
  x: Stock,
  asOf: number,
  window?: FiscalPeriod,
): ConsensusSnapshot | undefined {
  return (x.outlook?.consensus ?? [])
    .filter(
      (s) =>
        s.week <= asOf && s.moneyUnit === x.moneyUnit &&
        (x.moneyUnit!=="JPY"||[s.forward.range.median.sales,s.forward.range.median.operating,s.forward.range.median.net].every(Number.isSafeInteger)) &&
        s.forward.last - s.forward.first === 51 &&
        s.forward.last >= asOf &&
        (!window || periodSame(s.forward, window)),
    )
    .reduce<ConsensusSnapshot | undefined>(
      (best, s) => (!best || s.week >= best.week ? s : best),
      undefined,
    );
}
export interface PublicComparisonCompany {
  id: number;
  moneyUnit?: "JPY";
  quoteWeek?: number;
  industry: string;
  business: string;
  actualPeriod?: FiscalPeriod;
  balancePeriod?: FiscalPeriod;
  balancePublished?: number;
  forecastPeriod?: FiscalPeriod;
  forecastPublished?: number;
  values: Partial<Record<ComparisonMetric, number | null>>;
}
type Financials = ReturnType<typeof companyFinancialMetrics>;
function labelsFor(x: Stock, asOf: number) {
  return classifySegments(
    x.publicSegments
      ?.filter((p) => p.published <= asOf && p.last <= p.published && p.moneyUnit===x.moneyUnit)
      .at(-1),
  );
}
function company(
  x: Stock,
  id: number,
  asOf: number,
  forecastWindow?: FiscalPeriod,
  labels = labelsFor(x, asOf),
): {
  data: PublicComparisonCompany;
  financials: Financials;
  forecast?: ConsensusSnapshot;
} {
  const f = companyFinancialMetrics(x, asOf),
    forecast = snapshot(x, asOf, forecastWindow),
    next = forecast?.forward.range.median;
  const forecastPrior = forecast
    ? actualPeriod(
        x.outlook?.actuals ?? [],
        {
          first: forecast.forward.first - 52,
          last: forecast.forward.first - 1,
        },
        asOf,
      )
    : undefined;
  return {
    financials: f,
    forecast,
    data: {
      id,
      ...(x.moneyUnit==="JPY"?{moneyUnit:"JPY" as const,quoteWeek:f.quoteWeek}:{}),
      industry: labels.industry,
      business: labels.business,
      actualPeriod: f.period,
      balancePeriod: f.latest
        ? { first: f.latest.first, last: f.latest.last }
        : undefined,
      balancePublished: f.latest?.published,
      forecastPeriod: forecast
        ? { first: forecast.forward.first, last: forecast.forward.last }
        : undefined,
      forecastPublished: forecast?.week,
      values: {
        marketCap: f.marketCap,
        sales: f.annual?.sales,
        operating: f.annual?.operating,
        net: f.annual?.net,
        margin: f.margin,
        salesGrowth: f.salesGrowth,
        operatingGrowth: f.operatingGrowth,
        netGrowth: f.netGrowth,
        roe: f.roe,
        roa: f.roa,
        equityRatio: f.equityRatio,
        dividendPayout: f.dividendPayout,
        actualPer: ratio(f.marketCap, f.annual?.net),
        pbr: ratio(f.marketCap, f.latest?.endEquity),
        ebitda: f.ebitda,
        evEbitda: f.evEbitda,
        cfo: f.cfo,
        fcf: f.fcf,
        forecastSales: next?.sales,
        forecastOperating: next?.operating,
        forecastNet: next?.net,
        forecastMargin: ratio(next?.operating, next?.sales, 100),
        forecastSalesGrowth: growth(next?.sales, forecastPrior?.sales),
        forecastNetGrowth: growth(next?.net, forecastPrior?.net),
        forecastPer: ratio(f.marketCap, next?.net),
      },
    },
  };
}
export interface ComparableSample {
  id: number;
  value: number;
  forecastPublished?: number;
  balancePublished?: number;
}
export interface PeerMetric {
  metric: ComparisonMetric;
  target: number | null;
  scope: "同業界・同業態" | "同業界" | "なし";
  count: number;
  median: number | null;
  min: number | null;
  max: number | null;
  samples: ComparableSample[];
  reason?: string;
}
function comparablePeriod(
  metric: ComparisonMetric,
  a: PublicComparisonCompany,
  b: PublicComparisonCompany,
) {
  return (
    (!actualKeys.includes(metric) ||
      periodSame(a.actualPeriod, b.actualPeriod)) &&
    (!balanceKeys.includes(metric) ||
      periodSame(a.balancePeriod, b.balancePeriod)) &&
    (!forecastKeys.includes(metric) ||
      periodSame(a.forecastPeriod, b.forecastPeriod))
  );
}
function eligiblePeriod(metric: ComparisonMetric, a: PublicComparisonCompany) {
  return (
    (!actualKeys.includes(metric) || !!a.actualPeriod) &&
    (!balanceKeys.includes(metric) || !!a.balancePeriod) &&
    (!forecastKeys.includes(metric) || !!a.forecastPeriod)
  );
}
function metricComparison(
  metric: ComparisonMetric,
  target: PublicComparisonCompany,
  peers: PublicComparisonCompany[],
): PeerMetric {
  const value = target.values[metric];
  const empty: PeerMetric = {
    metric,
    target: finite(value) ? value : null,
    scope: "なし",
    count: 0,
    median: null,
    min: null,
    max: null,
    samples: [],
  };
  if (!known(target.industry))
    return { ...empty, reason: "公表業界を確定できません" };
  if (!eligiblePeriod(metric, target))
    return { ...empty, reason: "対象企業の比較期間が未観測です" };
  const eligible = peers.filter(
    (p) =>
      p.industry === target.industry &&
      comparablePeriod(metric, target, p) &&
      finite(p.values[metric]),
  );
  const same = known(target.business)
    ? eligible.filter((p) => p.business === target.business)
    : [];
  const scope = same.length >= 3 ? "同業界・同業態" : "同業界";
  const group = same.length >= 3 ? same : eligible;
  const samples = group
    .map((p) => ({
      id: p.id,
      value: p.values[metric]!,
      ...(forecastKeys.includes(metric)
        ? { forecastPublished: p.forecastPublished }
        : {}),
      ...(balanceKeys.includes(metric)
        ? { balancePublished: p.balancePublished }
        : {}),
    }))
    .sort((a, b) => a.value - b.value || a.id - b.id);
  if (samples.length < 3)
    return {
      ...empty,
      scope,
      count: samples.length,
      samples,
      reason: "同期間の有効な他社3社未満",
    };
  const i = Math.floor(samples.length / 2),
    median =
      samples.length % 2
        ? samples[i].value
        : samples[i - 1].value / 2 + samples[i].value / 2;
  return {
    ...empty,
    scope,
    count: samples.length,
    median,
    min: samples[0].value,
    max: samples.at(-1)!.value,
    samples,
  };
}
export type RelativeMethod =
  "予想PER" | "実績52週PER（参考）" | "公表PBR" | "EV/EBITDA";
export interface RelativeValue {
  moneyUnit?: "JPY";
  method: RelativeMethod;
  peer: PeerMetric;
  currentPriceYen: number | null;
  reference?: number | null;
  low?: number | null;
  high?: number | null;
  equity?: number;
  equityLow?: number;
  equityHigh?: number;
  difference?: number | null;
  reason?: string;
}
function relative(
  method: RelativeMethod,
  peer: PeerMetric,
  currentPriceYen: number | null,
  shares: number,
  base: number | undefined,
  offset = 0,
  native = false,
): RelativeValue {
  const common = {...(native?{moneyUnit:"JPY" as const}:{}), method, peer, currentPriceYen };
  if (!finite(base) || base <= 0)
    return { ...common, reason: "対象企業の公表分母が未観測または0以下" };
  if (peer.median == null || peer.min == null || peer.max == null)
    return { ...common, reason: peer.reason ?? "有効な比較倍率が不足" };
  if (!Number.isFinite(shares) || shares <= 0)
    return { ...common, reason: "流通株式数が不正です" };
  const implied = (multiple: number) => native ? Math.round(base*multiple+offset) : base * multiple + offset;
  const equity = implied(peer.median),
    equityLow = implied(peer.min),
    equityHigh = implied(peer.max);
  if (![equity, equityLow, equityHigh].every(native?Number.isSafeInteger:Number.isFinite))
    return { ...common, reason: native?"円株主価値の試算が安全範囲外":"算出した株主価値が非有限" };
  const yen = (v: number) =>
    v > 0 && Number.isFinite(v) ? (native?v:v * 10000) / shares : null;
  const reference = yen(equity),
    low = yen(equityLow),
    high = yen(equityHigh);
  return {
    ...common,
    equity,
    equityLow,
    equityHigh,
    reference,
    low,
    high,
    difference:
      reference != null && currentPriceYen != null
        ? ratio(reference - currentPriceYen, currentPriceYen, 100)
        : null,
    ...(reference == null
      ? { reason: "算出した株主価値が0以下（株価は未算出）" }
      : {}),
  };
}
/** Inputs are public stock records only. No Game, Book, private company info or RNG. */
export function compareCompanies(
  stocks: readonly Stock[],
  id: number,
  asOf: number,
) {
  const issuer = stocks[id];
  if (!issuer || !active(issuer, asOf) || !compatiblePublicStockCurrency(issuer,asOf)) return undefined;
  const target = company(issuer, id, asOf);
  const peers = known(target.data.industry)
    ? stocks.flatMap((x, i) => {
        if (i === id || !active(x, asOf) || x.moneyUnit!==issuer.moneyUnit || !compatiblePublicStockCurrency(x,asOf)) return [];
        const labels = labelsFor(x, asOf);
        return labels.industry === target.data.industry
          ? [company(x, i, asOf, target.data.forecastPeriod, labels).data]
          : [];
      })
    : [];
  const metrics = Object.fromEntries(
    (Object.keys(comparisonMetrics) as ComparisonMetric[]).map((k) => [
      k,
      metricComparison(k, target.data, peers),
    ]),
  ) as Record<ComparisonMetric, PeerMetric>;
  const native=issuer.moneyUnit==="JPY",quote=native?publicYenQuote(issuer,asOf):undefined;
  const allShares = native ? quote?.shares??0 : (issuer.issued - issuer.treasury) * (issuer.lot ?? 1),
    currentPriceYen = native ? quote?.priceYen??null : ratio(issuer.price * 10000, issuer.lot ?? 1);
  const f = target.financials,
    next = target.forecast?.forward.range.median;
  const references = [
    relative(
      "予想PER",
      metrics.forecastPer,
      currentPriceYen,
      allShares,
      next?.net,0,native,
    ),
    relative(
      "実績52週PER（参考）",
      metrics.actualPer,
      currentPriceYen,
      allShares,
      f.annual?.net,0,native,
    ),
    relative(
      "公表PBR",
      metrics.pbr,
      currentPriceYen,
      allShares,
      f.latest?.endEquity,0,native,
    ),
    relative(
      "EV/EBITDA",
      metrics.evEbitda,
      currentPriceYen,
      allShares,
      f.latest ? f.ebitda : undefined,
      f.latest ? f.latest.cash - f.latest.debt : 0,native,
    ),
  ];
  return {
    target: target.data,
    peers: peers
      .filter(
        (p) =>
          known(target.data.industry) && p.industry === target.data.industry,
      )
      .map((p) => ({
        ...p,
        values: Object.fromEntries(
          (Object.keys(comparisonMetrics) as ComparisonMetric[]).map((k) => [
            k,
            comparablePeriod(k, target.data, p) && finite(p.values[k])
              ? p.values[k]
              : null,
          ]),
        ),
      })),
    metrics,
    references,
  };
}
