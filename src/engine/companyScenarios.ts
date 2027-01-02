import { publicYenQuote, type Stock } from "./stocks";
import { sumMoney } from "./money";
import { compareCompanies } from "./companyComparables";
import { companyFinancialMetrics, validYenFinancial } from "./companyFinancials";
import { publishedActuals, type FiscalPeriod } from "./stockOutlook";
export const scenarioKinds = ["strong", "standard", "weak"] as const;
export type ScenarioKind = (typeof scenarioKinds)[number];
export type ScenarioMethod = "profit" | "fcf";
export interface ScenarioAssumptions {
  initialGrowth: number;
  permanentGrowth: number;
  discountRate: number | null;
  exitPer?: number | null;
}
export type ScenarioOverrides = Partial<
  Record<
    ScenarioMethod,
    Partial<Record<ScenarioKind, Partial<ScenarioAssumptions>>>
  >
>;
export interface ScenarioBasis {
  value?: number;
  period?: FiscalPeriod;
  published?: number;
  label: string;
  growthObserved?: number;
  growthSource: string;
  initialGrowth: number;
  exitPer?: number | null;
  exitPeerCount?: number;
  exitPeerScope?: "同業界・同業態" | "同業界" | "なし";
  reason?: string;
}
const finite = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n);
const clampGrowth = (n: number) => Math.max(-0.2, Math.min(0.2, n));
function growth(n: number | undefined, prior: number | undefined) {
  return finite(n) && finite(prior) && prior > 0
    ? (n - prior) / prior
    : undefined;
}
function growthBasis(raw: number | undefined, label: string) {
  if (!finite(raw))
    return {
      initialGrowth: 0.01,
      growthSource: "初期1%の仮定（公表成長率未観測）",
    };
  return {
    initialGrowth: clampGrowth(raw),
    growthObserved: raw,
    growthSource: label + (Math.abs(raw) > 0.2 ? "（±20%上限）" : ""),
  };
}
function priorFcf(x: Stock, period: FiscalPeriod | undefined, asOf: number) {
  if (!period) return undefined;
  const rows = publishedActuals(x.outlook?.actuals ?? [], asOf).filter(
    (a) => a.first >= period.first && a.last <= period.last,
  );
  let cursor = period.first,
    sum = 0;
  const nativeAmounts:number[]=[];
  for (const a of rows) {
    if (a.first !== cursor) return undefined;
    const f = x.publicFinancials
      ?.filter(
        (p) =>
          p.first === a.first &&
          p.last === a.last &&
          p.published >= a.published &&
          p.published <= asOf && p.moneyUnit===a.moneyUnit &&
          (x.moneyUnit!=="JPY" || validYenFinancial(p)),
      )
      .at(-1);
    if (!finite(f?.freeCashFlow)) return undefined;
    if(x.moneyUnit==="JPY"){nativeAmounts.push(f.freeCashFlow);}
    else sum += f.freeCashFlow;
    cursor = a.last + 1;
  }
  if(cursor!==period.last+1)return undefined;
  if(x.moneyUnit==="JPY"){try{return sumMoney(nativeAmounts);}catch{return undefined;}}
  return sum;
}
/** Basis and default assumptions are recalculated on request; no edits to the game or storage. */
export function companyScenarioDefaults(
  stocks: readonly Stock[],
  id: number,
  asOf: number,
  weeklyRateBasisPoints: number,
) {
  const compare = compareCompanies(stocks, id, asOf),
    x = stocks[id];
  if (!compare || !x) return undefined;
  const f = companyFinancialMetrics(x, asOf),
    t = compare.target,
    forecast = t.forecastPeriod;
  const forwardNet = t.values.forecastNet;
  let profit: ScenarioBasis;
  if (forecast) {
    profit = {
      value: finite(forwardNet) ? forwardNet : undefined,
      period: forecast,
      published: t.forecastPublished,
      label: "公表予想純利益（今後52週）",
      ...growthBasis(
        finite(t.values.forecastNetGrowth)
          ? t.values.forecastNetGrowth / 100
          : undefined,
        "公表予想純利益の直前52週比",
      ),
      exitPer: compare.metrics.forecastPer.median,
      exitPeerCount: compare.metrics.forecastPer.count,
      exitPeerScope: compare.metrics.forecastPer.scope,
    };
    if (!finite(forwardNet) || forwardNet <= 0)
      profit.reason =
        "公表予想純利益が0以下または未観測。実績への置換はしません";
  } else {
    profit = {
      value: f.annual?.net,
      period: f.period,
      published: f.latestQuarter?.published,
      label: "公表実績純利益（連続52週・予想なしの代替）",
      ...growthBasis(
        finite(f.netGrowth) ? f.netGrowth / 100 : undefined,
        "公表実績純利益前年比",
      ),
      exitPer: compare.metrics.actualPer.median,
      exitPeerCount: compare.metrics.actualPer.count,
      exitPeerScope: compare.metrics.actualPer.scope,
    };
    if (!finite(f.annual?.net) || f.annual.net <= 0)
      profit.reason = "公表予想がなく、連続52週実績純利益も0以下または未観測";
  }
  const fcf: ScenarioBasis = {
    value: f.fcf,
    period: f.period,
    published: f.latest?.published,
    label: "公表実績FCF（連続52週・利払後）",
    ...growthBasis(
      growth(f.fcf, priorFcf(x, f.priorPeriod, asOf)),
      "公表FCF前年比",
    ),
  };
  if (!finite(f.fcf) || f.fcf <= 0)
    fcf.reason =
      "連続52週の営業CF・現金設備取得が未観測（非現金再編含む）またはFCFが0以下";
  const annualRate =
    finite(weeklyRateBasisPoints) && weeklyRateBasisPoints >= 0
      ? (1 + weeklyRateBasisPoints / 10000) ** 52 - 1
      : undefined;
  const spreads = { strong: 0.03, standard: 0.05, weak: 0.08 },
    deltas = { strong: 0.05, standard: 0, weak: -0.05 };
  const defaults = (basis: ScenarioBasis, method: ScenarioMethod) =>
    Object.fromEntries(
      scenarioKinds.map((k) => [
        k,
        {
          initialGrowth: clampGrowth(basis.initialGrowth + deltas[k]),
          permanentGrowth: 0.01,
          discountRate: finite(annualRate) ? annualRate + spreads[k] : null,
          ...(method === "profit" ? { exitPer: basis.exitPer ?? null } : {}),
        },
      ]),
    ) as Record<ScenarioKind, ScenarioAssumptions>;
  const native=x.moneyUnit==="JPY",quote=native?publicYenQuote(x,asOf):undefined;
  if(native&&!quote)return undefined;
  const shares = native ? quote!.shares : (x.issued - x.treasury) * (x.lot ?? 1),
    actualPriceYen = native ? quote!.priceYen : (x.price * 10000) / (x.lot ?? 1);
  return {
    ...(native?{moneyUnit:"JPY" as const}:{}),
    profit,
    fcf,
    fcfComponents: {
      cfo: f.cfo,
      capex: f.capex,
      equipmentSold: f.equipmentSold,
    },
    defaults: { profit: defaults(profit, "profit"), fcf: defaults(fcf, "fcf") },
    annualRate: finite(annualRate) ? annualRate : null,
    shares,
    actualPriceYen,
  };
}
export interface ScenarioYear {
  year: number;
  growth: number;
  appliedGrowth?: number;
  amount: number;
  presentValue?: number;
}
export interface ScenarioResult {
  moneyUnit?: "JPY";
  method: ScenarioMethod;
  assumptions: ScenarioAssumptions;
  reason?: string;
  years?: ScenarioYear[];
  terminalValue?: number;
  presentTerminal?: number;
  presentFlows?: number;
  equity?: number;
  sharePriceYen?: number;
  difference?: number;
}
export function evaluateScenario(
  method: ScenarioMethod,
  basis: ScenarioBasis,
  a: ScenarioAssumptions,
  shares: number,
  actualPriceYen: number,
  moneyUnit?: "JPY",
): ScenarioResult {
  const native=moneyUnit==="JPY";
  const invalid = (reason: string) => ({
    ...(native?{moneyUnit:"JPY" as const}:{}),
    method,
    assumptions: { ...a },
    reason,
  });
  if (basis.reason || !finite(basis.value) || basis.value <= 0 || (native&&!Number.isSafeInteger(basis.value)))
    return invalid(basis.reason ?? "公表基準値が0以下または未観測");
  if (
    !finite(a.initialGrowth) ||
    a.initialGrowth < -0.2 ||
    a.initialGrowth > 0.2
  )
    return invalid("初期成長率は−20%〜20%の有限値が必要");
  if (
    !finite(a.permanentGrowth) ||
    a.permanentGrowth < 0 ||
    a.permanentGrowth > 0.02 ||
    a.permanentGrowth <= -1
  )
    return invalid("永久成長率は0〜2%の有限値が必要");
  if (
    !finite(a.discountRate) ||
    a.discountRate <= 0 ||
    a.discountRate <= a.permanentGrowth
  )
    return invalid("割引率は正かつ永久成長率より大きい有限値が必要");
  if (
    shares <= 0 ||
    !finite(shares) ||
    (native&&!Number.isSafeInteger(shares)) ||
    actualPriceYen <= 0 ||
    !finite(actualPriceYen)
  )
    return invalid("流通株数または実株価が不正");
  if (method === "profit" && (!finite(a.exitPer) || a.exitPer <= 0))
    return invalid("適格PERの公表比較が不足。出口PERを手動設定できます");
  const r = a.discountRate,
    years: ScenarioYear[] = [];
  let amount = basis.value,
    presentFlows = 0;
  for (let y = 1; y <= 5; y++) {
    const rate =
      a.initialGrowth + ((a.permanentGrowth - a.initialGrowth) * (y - 1)) / 4;
    const applied = method === "fcf" || y > 1;
    if (applied) amount *= 1 + rate;
    if (!finite(amount) || amount <= 0)
      return invalid("年次推計が非有限または0以下");
    const pv = method === "fcf" ? amount / (1 + r) ** y : undefined;
    const displayAmount=native?Math.round(amount):amount, displayPV=pv==null?undefined:native?Math.round(pv):pv;
    if(native && (!Number.isSafeInteger(displayAmount) || (displayPV!=null&&!Number.isSafeInteger(displayPV))))
      return invalid("円試算金額が安全範囲外");
    if (displayPV != null) {
      if(native){try{presentFlows=sumMoney([presentFlows,displayPV]);}catch{return invalid("円試算金額が安全範囲外");}}
      else presentFlows += displayPV;
    }
    years.push({
      year: y,
      growth: rate,
      ...(applied ? { appliedGrowth: rate } : {}),
      amount:displayAmount,
      ...(displayPV != null ? { presentValue: displayPV } : {}),
    });
  }
  const rawTerminal =
    method === "profit"
      ? amount * a.exitPer!
      : (amount * (1 + a.permanentGrowth)) / (r - a.permanentGrowth);
  const terminalValue=native?Math.round(rawTerminal):rawTerminal;
  const presentTerminal = native?Math.round(rawTerminal/(1+r)**5):terminalValue/(1+r)**5;
  let equity: number;
  if(native){
    if(!Number.isSafeInteger(terminalValue)||!Number.isSafeInteger(presentTerminal))return invalid("円試算金額が安全範囲外");
    try{equity=sumMoney([presentFlows,presentTerminal]);}catch{return invalid("円試算金額が安全範囲外");}
  }else equity=presentFlows+presentTerminal;
  const sharePriceYen = (native?equity:equity * 10000) / shares;
  const difference = ((sharePriceYen - actualPriceYen) * 100) / actualPriceYen;
  if (
    ![
      terminalValue,
      presentTerminal,
      presentFlows,
      equity,
      sharePriceYen,
      difference,
    ].every(Number.isFinite) ||
    equity <= 0 ||
    sharePriceYen <= 0
  )
    return invalid("株主価値の試算が非有限または0以下");
  return {
    ...(native?{moneyUnit:"JPY" as const}:{}),
    method,
    assumptions: { ...a },
    years,
    terminalValue,
    presentTerminal,
    ...(method === "fcf" ? { presentFlows } : {}),
    equity,
    sharePriceYen,
    difference,
  };
}
export function evaluateCompanyScenarios(
  stocks: readonly Stock[],
  id: number,
  asOf: number,
  weeklyRateBasisPoints: number,
  overrides: ScenarioOverrides = {},
) {
  const defaults = companyScenarioDefaults(
    stocks,
    id,
    asOf,
    weeklyRateBasisPoints,
  );
  if (!defaults) return undefined;
  const results = (method: ScenarioMethod) =>
    Object.fromEntries(
      scenarioKinds.map((k) => [
        k,
        evaluateScenario(
          method,
          defaults[method],
          { ...defaults.defaults[method][k], ...overrides[method]?.[k] },
          defaults.shares,
          defaults.actualPriceYen,
          defaults.moneyUnit,
        ),
      ]),
    ) as Record<ScenarioKind, ScenarioResult>;
  return {
    ...defaults,
    results: { profit: results("profit"), fcf: results("fcf") },
  };
}
