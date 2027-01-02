import { sumMoney, assertMoney } from "./money";
// Published financial forecasts, in whole 万円 for the whole issuer (not per share).
// This module does not read Game, non-public books, or the operating RNG.
export interface FinancialResult {
  sales: number;
  operating: number;
  net: number;
}
export interface FiscalPeriod {
  first: number;
  last: number;
}
export interface PublicQuarter extends FiscalPeriod {
  /** Missing marker denotes legacy whole 万円. */
  moneyUnit?: "JPY";
  complete?: true;
  published: number;
  result: FinancialResult;
}
export interface CompanyGuidance extends FiscalPeriod {
  moneyUnit?: "JPY";
  published: number;
  result: FinancialResult;
}
export interface ForecastRange {
  median: FinancialResult;
  low: FinancialResult;
  high: FinancialResult;
}
export interface ConsensusSnapshot {
  moneyUnit?: "JPY";
  week: number;
  analysts: number;
  quarter: FiscalPeriod & { range: ForecastRange };
  fiscal?: FiscalPeriod & { range: ForecastRange };
  forward: FiscalPeriod & { range: ForecastRange };
}
export interface GuidanceReview {
  moneyUnit?: "JPY";
  week: number;
  score: number;
  accuracy: number;
  lateRevision: number;
}
export interface EarningsSurprise {
  moneyUnit?: "JPY";
  week: number;
  first: number;
  last: number;
  expectedWeek: number;
  expected: FinancialResult;
  actual: FinancialResult;
  difference: FinancialResult;
  // Signed bounded response signal, not a stock return.
  signal: number;
}
export interface StockOutlook {
  actuals: PublicQuarter[];
  guidance: CompanyGuidance[];
  consensus: ConsensusSnapshot[];
  reviews: GuidanceReview[];
  surprises: EarningsSurprise[];
}
const keys = ["sales", "operating", "net"] as const;
type Metric = (typeof keys)[number];
const empty = (): FinancialResult => ({ sales: 0, operating: 0, net: 0 });
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const map = (f: (k: Metric) => number): FinancialResult => ({
  sales: f("sales"),
  operating: f("operating"),
  net: f("net"),
});
// JSON serializes negative zero as 0. Canonicalize every forecast before storage.
const whole = (value: number) => (Object.is(value, -0) ? 0 : value);
const rounded = (r: FinancialResult, yen = false) => map((k) => {
  const n = whole(Math.round(r[k]));
  return yen ? assertMoney(n) : n;
});
function sameUnit(a: {moneyUnit?: "JPY"}, b: {moneyUnit?: "JPY"}) {
  return a.moneyUnit === b.moneyUnit;
}
function checkedMidpoint(a:number,b:number) {
  const n=BigInt(assertMoney(a))+BigInt(assertMoney(b));
  return assertMoney(Number(n>=0n ? (n+1n)/2n : n/2n));
}
export function fiscalPeriod(week: number, founded = -Infinity): FiscalPeriod {
  const first = Math.floor((week - 1) / 52) * 52 + 1;
  return { first: Math.max(first, founded), last: first + 51 };
}
export function emptyOutlook(): StockOutlook {
  return {
    actuals: [],
    guidance: [],
    consensus: [],
    reviews: [],
    surprises: [],
  };
}
export function publishedActuals(rows: readonly PublicQuarter[], asOf: number) {
  return rows
    .filter(
      (r) => r.published <= asOf && r.last <= r.published && r.last >= r.first &&
        (r.moneyUnit !== "JPY" || (r.complete === true && r.last-r.first === 12 &&
          (r.first-1)%13 === 0 && keys.every(k=>Number.isSafeInteger(r.result[k])) && r.result.sales >= 0)),
    )
    .slice()
    .sort((a, b) => a.first - b.first || a.published - b.published);
}
// A complete period only. Gaps, overlap, or unpublished quarters are not replaced by zero.
export function actualPeriod(
  rows: readonly PublicQuarter[],
  period: FiscalPeriod,
  asOf: number,
): FinancialResult | undefined {
  // Detect mixed native units before filtering incomplete/invalid yen snapshots.
  // An invalid yen fact must never make legacy-only coverage appear complete.
  const raw = rows.filter(r=>r.published<=asOf && r.last<=r.published &&
    r.first>=period.first && r.last<=period.last);
  const yen = raw.some(r=>r.moneyUnit === "JPY");
  if (yen && raw.some(r=>r.moneyUnit !== "JPY")) return;
  const relevant = publishedActuals(rows, asOf).filter(
    (r) => r.first >= period.first && r.last <= period.last,
  );
  let next = period.first;
  const result = empty();
  for (const r of relevant) {
    if (r.first !== next) return;
    if (!yen) for (const k of keys) result[k] += r.result[k];
    next = r.last + 1;
  }
  if (next !== period.last + 1) return undefined;
  if(yen){try{return map(k=>sumMoney(relevant.map(r=>assertMoney(r.result[k]))));}catch{return undefined;}}
  return result;
}
export function guidanceAt(
  rows: readonly CompanyGuidance[],
  period: FiscalPeriod,
  asOf: number,
  moneyUnit?: "JPY",
) {
  return rows
    .filter(
      (r) =>
        r.first === period.first &&
        r.last === period.last &&
        r.published <= asOf &&
        r.moneyUnit === moneyUnit,
    )
    .reduce<CompanyGuidance | undefined>(
      (best, r) => (!best || r.published >= best.published ? r : best),
      undefined,
    );
}
export function validGuidance(r: CompanyGuidance) {
  return (
    Number.isSafeInteger(r.first) &&
    Number.isSafeInteger(r.last) &&
    Number.isSafeInteger(r.published) &&
    r.first <= r.published &&
    r.published <= r.last &&
    r.last - r.first < 52 &&
    r.last % 52 === 0 &&
    r.result.sales >= 0 &&
    keys.every((k) => Number.isSafeInteger(r.result[k]))
  );
}
// Immutable append, at most one public guidance revision per fiscal period and week.
export function recordGuidance(
  state: StockOutlook,
  row: CompanyGuidance,
): StockOutlook {
  if (!validGuidance(row) ||
      [...state.actuals,...state.guidance,...state.consensus,...state.surprises,...state.reviews].some(r=>!sameUnit(r,row)))
    throw Error("公表予想の対象期間・金額または単位が不正です");
  // A later same-week revision replaces that week's public record, not history.
  return {
    ...state,
    guidance: [
      ...state.guidance.filter(
        (r) =>
          !(
            r.published === row.published &&
            r.last === row.last &&
            r.first === row.first
          ),
      ),
      { ...row, result: map((k) => whole(row.result[k])) },
    ],
  };
}
function stableUnit(
  seed: number,
  issuer: number,
  analyst: number,
  salt: number,
) {
  let n =
    seed ^
    Math.imul(issuer + 1, 0x9e3779b1) ^
    Math.imul(analyst + 1, 0x85ebca6b) ^
    salt;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function range(rows: FinancialResult[], yen = false): ForecastRange {
  const sorted = (k: Metric) => rows.map((r) => r[k]).sort((a, b) => a - b);
  return {
    median: map((k) => {
      const v = sorted(k),
        i = Math.floor(v.length / 2);
      return yen ? (v.length%2 ? assertMoney(v[i]) : checkedMidpoint(v[i-1],v[i])) :
        whole(Math.round(v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2));
    }),
    low: map((k) => sorted(k)[0]),
    high: map((k) => sorted(k).at(-1)!),
  };
}
function sum(rows: readonly FinancialResult[], yen = false) {
  return map((k) => yen ? sumMoney(rows.map(r=>r[k])) : rows.reduce((n, r) => n + r[k], 0));
}
export interface ConsensusInput {
  moneyUnit?: "JPY";
  week: number; // information available through this week
  seed: number;
  issuer: number;
  analysts: number;
  actuals: readonly PublicQuarter[];
  guidance?: readonly CompanyGuidance[];
  trust?: number; // 0..100, neutral 50
  founded?: number;
  beforeClose?: boolean;
  clarity?: number;
  sectorGrowth?: number; // optional public quarterly sales growth signal (ratio)
}
// 3..8 virtual analysts with stable bias; no per-investor x per-issuer scan.
// Quarter and next 52 weeks are only estimated from information published at asOf.
export function estimateConsensus(input: ConsensusInput): ConsensusSnapshot | undefined {
  const visible = [...input.actuals,...(input.guidance??[])].filter(r=>r.published<=input.week);
  if (visible.some(r=>!sameUnit(r,input))) return undefined;
  if (input.moneyUnit === "JPY") {
    if (!Number.isSafeInteger(input.week) || !Number.isSafeInteger(input.seed) ||
        !Number.isSafeInteger(input.issuer) || !Number.isSafeInteger(input.analysts) ||
        input.analysts<3 || input.analysts>8 || visible.some(r=>!keys.every(k=>Number.isSafeInteger(r.result[k])) ||
        r.result.sales<0)) return undefined;
    try { return estimateConsensusCore(input); }
    catch { return undefined; } // Unsupported range, not a false-valued forecast.
  }
  return estimateConsensusCore(input);
}
function estimateConsensusCore(
  input: ConsensusInput,
): ConsensusSnapshot | undefined {
  const yen = input.moneyUnit === "JPY";
  const { week, seed, issuer } = input;
  const actuals = publishedActuals(input.actuals, week);
  const last = actuals.at(-1);

  const quarterLast =
    (Math.floor((week - Number(!!input.beforeClose)) / 13) + 1) * 13;
  const fiscal = fiscalPeriod(quarterLast, input.founded);
  const guidance = guidanceAt(input.guidance ?? [], fiscal, week,input.moneyUnit);
  if (!last) return;
  const sample = actuals.slice(-4);
  const covered = sample.reduce((n, r) => n + r.last - r.first + 1, 0);
  const baseline = map(
    (k) => (sum(sample.map((r) => r.result),yen)[k] / covered) * 13,
  );
  const recent = map(
    (k) => (last.result[k] * 13) / (last.last - last.first + 1),
  );
  const prior = sample.at(-2);
  const prevSales =
    prior && prior.last + 1 === last.first
      ? (prior.result.sales * 13) / (prior.last - prior.first + 1)
      : 0;
  const growth =
    prevSales > 0 ? clamp(recent.sales / prevSales - 1, -0.18, 0.18) : 0;
  // Only publish a fiscal estimate if the elapsed portion is actually public.
  const fiscalElapsed = Math.min(fiscal.last, quarterLast - 13);
  const ytd =
    fiscalElapsed < fiscal.first
      ? empty()
      : actualPeriod(
          actuals,
          { first: fiscal.first, last: fiscalElapsed },
          week,
        );
  const analysts = clamp(Math.round(input.analysts), 3, 8);
  const quarterFirst = Math.max(quarterLast - 12, fiscal.first);
  const stub = (quarterLast - quarterFirst + 1) / 13;
  const dispersion = 1 - 0.2 * clamp(input.clarity ?? 0, 0, 1);
  const quarters: FinancialResult[] = [],
    years: FinancialResult[] = [],
    forwards: FinancialResult[] = [];
  for (let j = 0; j < analysts; j++) {
    const bias = (stableUnit(seed, issuer, j, 37) - 0.5) * 0.16 * dispersion;
    const marginBias =
      (stableUnit(seed, issuer, j, 97) - 0.5) * 0.06 * dispersion;
    const weight = guidance
      ? (0.15 + (0.5 * clamp(input.trust ?? 50, 0, 100)) / 100) *
        (ytd ? 1 : 0.5)
      : 0;
    const parts: FinancialResult[] = [];
    for (let q = 0; q < 4; q++) {
      const end = quarterLast + 13 * q;
      const expectedSales = Math.max(
        0,
        (baseline.sales * 0.45 + recent.sales * 0.55) *
          (1 +
            growth * 0.65 +
            clamp(input.sectorGrowth ?? 0, -0.12, 0.12) * 0.35 +
            bias) *
          (1 + growth * 0.25 * q),
      );
      const projected = {
        sales: expectedSales,
        operating:
          baseline.operating * 0.45 +
          recent.operating * 0.55 +
          (expectedSales - recent.sales) * 0.25 +
          marginBias * expectedSales,
        net:
          baseline.net * 0.45 +
          recent.net * 0.55 +
          (expectedSales - recent.sales) * 0.2 +
          marginBias * expectedSales,
      };
      // Guidance applies only to the same fiscal period and remaining quarters.
      if (weight && end <= fiscal.last && guidance) {
        const remaining = (fiscal.last - quarterLast) / 13 + stub;
        const blended = map(
          (k) =>
            projected[k] * (1 - weight) +
            (ytd
              ? (guidance.result[k] - ytd[k]) / remaining
              : (guidance.result[k] * 13) / (fiscal.last - fiscal.first + 1)) *
              weight,
        );
        blended.sales = Math.max(0, blended.sales);
        parts.push(rounded(blended,yen));
      } else parts.push(rounded(projected,yen));
    }
    forwards.push(sum(parts,yen));
    if (stub < 1) parts[0] = rounded(map(k=>parts[0][k]*stub),yen);
    quarters.push(parts[0]);
    if (ytd)
      years.push(
        sum([ytd, ...parts.slice(0, (fiscal.last - quarterLast) / 13 + 1)],yen),
      );
  }
  return {
    ...(yen ? {moneyUnit:"JPY" as const} : {}),
    week,
    analysts,
    quarter: {
      first: quarterFirst,
      last: quarterLast,
      range: range(quarters,yen),
    },
    ...(years.length ? { fiscal: { ...fiscal, range: range(years,yen) } } : {}),
    forward: {
      first: quarterFirst,
      last: quarterFirst + 51,
      range: range(forwards,yen),
    },
  };
}
export function surpriseFor(
  actual: PublicQuarter,
  history: readonly ConsensusSnapshot[],
): EarningsSurprise | undefined {
  // Freeze the latest estimate available before publication for exactly this quarter.
  const forecast = history
    .filter(
      (r) =>
        r.week < actual.published &&
        sameUnit(r,actual) &&
        r.quarter.first === actual.first &&
        r.quarter.last === actual.last,
    )
    .reduce<ConsensusSnapshot | undefined>(
      (best, r) => (!best || r.week > best.week ? r : best),
      undefined,
    );
  if (!forecast) return;
  const expected = forecast.quarter.range.median;
  let difference: FinancialResult;
  try {
    difference = map(k=>actual.moneyUnit==="JPY" ? sumMoney([actual.result[k],-expected[k]]) : actual.result[k]-expected[k]);
  } catch { return; }
  const scale = Math.max(1, Math.abs(expected.net), expected.sales * 0.05);
  return {
    ...(actual.moneyUnit === "JPY" ? {moneyUnit:"JPY" as const} : {}),
    week: actual.published,
    first: actual.first,
    last: actual.last,
    expectedWeek: forecast.week,
    expected: { ...expected },
    actual: { ...actual.result },
    difference,
    signal: Math.tanh(difference.net / scale),
  };
}
export function reviewGuidance(
  actual: FinancialResult,
  period: FiscalPeriod,
  rows: readonly CompanyGuidance[],
  prior = 50,
  moneyUnit?: "JPY",
): GuidanceReview | undefined {
  const revisions = rows
    .filter(
      (r) =>
        r.first === period.first &&
        r.last === period.last &&
        r.published <= period.last &&
        r.moneyUnit === moneyUnit,
    )
    .slice()
    .sort((a, b) => a.published - b.published);
  const last = revisions.at(-1);
  if (!last) return;
  const tolerance = Math.max(1, actual.sales * 0.05, Math.abs(last.result.net));
  const salesError =
    Math.abs(actual.sales - last.result.sales) /
    Math.max(1, actual.sales, last.result.sales);
  const netError = Math.abs(actual.net - last.result.net) / tolerance;
  const accuracy = 100 * (1 - clamp(0.4 * salesError + 0.6 * netError, 0, 1));
  // Meaningful revisions only in the final 4 weeks incur a penalty; direction is irrelevant.
  let lateRevision = 0;
  for (let i = 1; i < revisions.length; i++)
    if (period.last - revisions[i].published < 4)
      lateRevision +=
        clamp(
          Math.abs(revisions[i].result.net - revisions[i - 1].result.net) /
            tolerance,
          0,
          1,
        ) * 15;
  lateRevision = Math.min(25, lateRevision);
  const score = Math.round(
    clamp(prior * 0.8 + (accuracy - lateRevision) * 0.2, 0, 100),
  );
  return {
    ...(moneyUnit === "JPY" ? {moneyUnit:"JPY" as const} : {}),
    week: period.last,
    score,
    accuracy: Math.round(accuracy),
    lateRevision: Math.round(lateRevision),
  };
}
// Call on a genuinely published quarter only, not from restore or a UI render.
// Idempotent per reported quarter; current pricing and operating RNG are untouched.
export function recordPublicQuarter(
  state: StockOutlook | undefined,
  actual: PublicQuarter,
  input: Omit<ConsensusInput, "actuals" | "guidance" | "trust" | "week">,
): StockOutlook {
  const old = state ?? emptyOutlook();
  const yen=actual.moneyUnit==="JPY";
  if (!sameUnit(actual,input) ||
      [...old.actuals,...old.guidance,...old.consensus,...old.surprises,...old.reviews].some(r=>!sameUnit(r,actual)))
    throw Error("公表実績と予想の金額単位が不一致です");
  if (yen && publishedActuals([actual],actual.published).length !== 1)
    throw Error("円公表実績が不完全です");
  if (
    old.actuals.some((r) => r.first === actual.first && r.last === actual.last)
  )
    return old;
  const surprise = surpriseFor(actual, old.consensus);
  const actuals = [...old.actuals, actual];
  const fiscal = fiscalPeriod(actual.last, input.founded);
  let annual: FinancialResult | undefined;
  if (actual.last === fiscal.last) {
    if (yen) { try { annual=actualPeriod(actuals,fiscal,actual.published); } catch { /* unavailable */ } }
    else annual=actualPeriod(actuals,fiscal,actual.published);
  }
  const review = annual
    ? reviewGuidance(
        annual,
        fiscal,
        old.guidance,
        old.reviews.at(-1)?.score ?? 50,
        actual.moneyUnit,
      )
    : undefined;
  const reviews = review ? [...old.reviews, review] : old.reviews;
  const snapshot = estimateConsensus({
    ...input,
    week: actual.published,
    actuals,
    guidance: old.guidance,
    trust: reviews.at(-1)?.score,
  });
  return {
    ...old,
    actuals,
    reviews,
    surprises: surprise ? [...old.surprises, surprise] : old.surprises,
    consensus: snapshot
      ? appendConsensus(old.consensus, snapshot)
      : old.consensus,
  };
}
export function predictedValuation(
  price: number,
  outstanding: number,
  snapshot: ConsensusSnapshot | undefined,
  moneyUnit?: "JPY",
) {
  const eps =
    snapshot && snapshot.moneyUnit === moneyUnit && outstanding > 0 &&
    (moneyUnit!=="JPY"||(Number.isSafeInteger(price)&&price>0&&Number.isSafeInteger(outstanding)&&
      Number.isSafeInteger(snapshot.forward.range.median.net)))
      ? snapshot.forward.range.median.net / outstanding
      : null;
  return { eps, per: eps != null && eps > 0 ? price / eps : null };
}

export function appendConsensus(
  history: ConsensusSnapshot[],
  row: ConsensusSnapshot,
) {
  if (history.some(r=>!sameUnit(r,row))) throw Error("公表コンセンサスの金額単位が不一致です");
  return [
    ...history.filter(
      (r) => r.week !== row.week || r.quarter.last !== row.quarter.last,
    ),
    row,
  ];
}
