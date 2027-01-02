import type { Game } from "./types";
import {publicYenQuote,type Stock} from "./stocks";
import {companyFinancialMetrics,compatiblePublicStockCurrency} from "./companyFinancials";
import {publishedActuals,type FinancialResult} from "./stockOutlook";
import {addMoney,subtractMoney,sumMoney,assertMoney} from "./money";
import { fairStockPrice,fairYenStockPrice,boundedYenQuote,yenStockAmount,type YenStockTerms } from "./stockPricing";
import { personNamePool, executiveNameGender } from "./personNaming";

export type InvestorStyle = "割安" | "成長" | "配当" | "順張り" | "分散";
export interface InvestorProfile {
  kind: "機関" | "個人";
  style: InvestorStyle;
  risk: number; // 0..1
  reserve: number; // fraction of net assets held in cash
  maxPosition: number; // fraction of net assets per issuer
  targetHoldings: number;
  horizon: number; // weeks between portfolio reviews, not an enforced lock
  activity: number; // probability of a review in an ordinary week
}
export interface Investor {
  name: string;
  budget: number; // cash, 万円
  shares: number; // legacy mirror of the player's fund holding, not a second ledger
  profile?: InvestorProfile;
}

const styles: InvestorStyle[] = ["割安", "成長", "配当", "順張り", "分散"];
const fundNames = [
  "星浜キャピタル",
  "翠川資産運用",
  "ノヴァ投資顧問",
  "東雲アセット",
  "黎央投資",
  "セレナファンド",
  "若波キャピタル",
  "瑞峰投資顧問",
  "ミライ資産運用",
  "風杜アセット",
  "アルタ投資",
  "黎明ファンド",
  "白凪キャピタル",
  "青嶺資産運用",
  "奏葉投資",
  "オルビスアセット",
  "明瀬ファンド",
  "朝霧キャピタル",
  "紫苑投資顧問",
  "澪央アセット",
];
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));
// Stateless, independent from Game.seed's operating RNG stream.
function hash(seed: number, ...keys: number[]) {
  let x = seed >>> 0;
  for (const k of keys) {
    x = Math.imul(x ^ k, 0x9e3779b1);
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    x = (x ^ (x >>> 16)) >>> 0;
  }
  return x;
}
const unit = (seed: number, ...keys: number[]) => hash(seed, ...keys) / 2 ** 32;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

export function investorCounts(companies: number) {
  return {
    institutional: Math.max(3, Math.round(companies * 0.04)),
    individual: Math.max(3, Math.round(companies * 0.6)),
  };
}
const preferences: Record<
  InvestorStyle,
  { risk: number; horizon: number; reserve: number }
> = {
  割安: { risk: 0.44, horizon: 13, reserve: 0.18 },
  成長: { risk: 0.76, horizon: 13, reserve: 0.12 },
  配当: { risk: 0.28, horizon: 26, reserve: 0.2 },
  順張り: { risk: 0.68, horizon: 2, reserve: 0.12 },
  分散: { risk: 0.39, horizon: 13, reserve: 0.15 },
};
export function investorProfile(
  seed: number,
  ordinal: number,
  kind: InvestorProfile["kind"],
): InvestorProfile {
  const institutional = kind === "機関";
  const salt = institutional ? 17 : 31;
  const style =
    styles[(ordinal + (hash(seed, salt) % styles.length)) % styles.length];
  const base = preferences[style],
    r = unit(seed, salt, ordinal, 1);
  const horizon = base.horizon;
  const holdings = institutional
    ? 10 + Math.floor(unit(seed, salt, ordinal, 2) * 21)
    : 3 + Math.floor(unit(seed, salt, ordinal, 2) * 8);
  return {
    kind,
    style,
    risk: clamp(base.risk + (r - 0.5) * 0.24, 0.1, 0.95),
    reserve: clamp(base.reserve + (r - 0.5) * 0.08, 0.08, 0.3),
    maxPosition: institutional
      ? style === "分散"
        ? 0.1
        : 0.18
      : style === "分散"
        ? 0.25
        : 0.4,
    targetHoldings:
      style === "分散" ? Math.max(holdings, institutional ? 25 : 8) : holdings,
    horizon,
    activity: clamp(
      (institutional ? 0.36 : 0.2) + 0.7 / horizon + (r - 0.5) * 0.1,
      0.1,
      0.9,
    ),
  };
}

export interface InvestorUniverse {
  investors: Investor[];
  funds: number[][]; // one row per exchange entry, investor indices are stable
  cashDelta: number; // explicit outside-investor cash entering/leaving the seed
}

/**
 * Pure preparation, not an automatic migration. For a new world, call once
 * after initializeStocks and before the first auction. Never seed a live save.
 * Restore appends investors only; every prior holding, cash and index survives.
 * The caller must commit investors AND funds atomically.
 */
export function prepareInvestorUniverse(
  g: Game,
  mode: "seed" | "restore",
): InvestorUniverse {
  const stocks = g.economy.exchange!;
  if(g.moneyUnit==="JPY"||stocks.some(x=>x.moneyUnit==="JPY"))throw Error("円投資家の初期配分は未接続です");
  const old = g.economy.investors;
  if (stocks.some((x) => x.funds.length !== old.length))
    throw Error("株主数と投資家数が一致しません");
  // One-time migration. New company formation must not mint new investor
  // endowments on every subsequent load.
  if (old.length && old.every((v) => v.profile))
    return {
      investors: old.map((v) => ({ ...v, profile: { ...v.profile! } })),
      funds: stocks.map((x) => x.funds.slice()),
      cashDelta: 0,
    };
  const target = investorCounts(g.worldSize ?? g.companies.length);
  const size =
    old.length +
    Math.max(
      0,
      target.institutional -
        old.filter((v) => v.profile?.kind !== "個人").length,
    ) +
    Math.max(
      0,
      target.individual - old.filter((v) => v.profile?.kind === "個人").length,
    );
  const seed = g.seed;
  // Seed redistribution is safe only on an untouched opening stock ledger.
  const canSeed =
    mode === "seed" &&
    !old.some((v) => v.profile) &&
    stocks.every(
      (x) =>
        !x.bars.length &&
        !x.archive?.length &&
        !x.report &&
        !Object.keys(x.holders).length &&
        !x.treasury &&
        !x.events.length &&
        !x.payouts.length,
    );
  if (mode === "seed" && !canSeed && !old.every((v) => v.profile))
    throw Error("既存の株式・取引履歴を初期配分することはできません");
  const listed = stocks.filter((x) => x.listed);
  const floatValue = sum(
    listed.map((x) => Math.max(1, x.price) * sum(x.funds)),
  );
  const prices = listed.map((x) => Math.max(1, x.price)).sort((a, b) => a - b);
  const affordablePrice = prices[Math.floor(prices.length / 4)] ?? 1;
  const investors: Investor[] = [];
  const used = new Set(old.map((v) => v.name));
  // Lightweight individuals have names but are not employee/executive NPCs.
  const personalName = personNamePool([
    ...used,
    ...g.people.map((p) => p.name),
    ...g.economy.firms.map((f) => f.ceo.name),
  ]);
  let institutions = 0,
    individuals = 0;
  for (const v of old) {
    const kind = v.profile?.kind ?? "機関";
    const i = kind === "機関" ? institutions++ : individuals++;
    investors.push({
      ...v,
      profile: v.profile ? { ...v.profile } : investorProfile(seed, i, kind),
    });
  }
  function append(kind: InvestorProfile["kind"], i: number) {
    const institutional = kind === "機関";
    let name = institutional
      ? fundNames[i % fundNames.length]
      : personalName(seed, i, executiveNameGender(seed, i));
    while (used.has(name)) name += institutional ? "・運用" : "・個人";
    used.add(name);
    const profile = investorProfile(seed, i, kind);
    const weight = 0.5 + unit(seed, i, institutional ? 71 : 73) * 1.5;
    // Size is tied to the existing public float and typical lot cost. The
    // additional cash is external investor endowment, not corporate income.
    const base =
      (floatValue * (institutional ? 0.55 : 0.18)) /
      Math.max(1, institutional ? target.institutional : target.individual);
    const budget = Math.ceil(
      Math.max(affordablePrice * (institutional ? 8 : 2), base * weight),
    );
    investors.push({ name, budget, shares: 0, profile });
  }
  for (; institutions < target.institutional; institutions++)
    append("機関", institutions);
  for (; individuals < target.individual; individuals++)
    append("個人", individuals);
  if (investors.length !== size) throw Error("投資家構成の計算が一致しません");
  const funds = stocks.map((x) => [
    ...x.funds,
    ...Array(investors.length - old.length).fill(0),
  ]);
  if (canSeed) {
    // Distribute only EXISTING public float. No shares issued or bought from
    // an issuer. Use rotating investors and integer lots; founder/treasury/
    // corporate holdings are untouched. Institutional 70%, retail 30%.
    const institutional = investors.flatMap((v, i) =>
      v.profile!.kind === "機関" ? [i] : [],
    );
    const individual = investors.flatMap((v, i) =>
      v.profile!.kind === "個人" ? [i] : [],
    );
    let fundCursor = hash(seed, 101) % institutional.length;
    let retailCursor = hash(seed, 103) % individual.length;
    for (const [id, x] of stocks.entries()) {
      const row = funds[id],
        available = sum(row);
      if (!x.listed || !available) continue;
      row.fill(0);
      const instLots = Math.round(available * 0.7);
      const instParticipants = Math.min(instLots, institutional.length, 8);
      for (let k = 0; k < instLots; k++)
        row[
          institutional[
            (fundCursor + (k % instParticipants)) % institutional.length
          ]
        ]++;
      fundCursor = (fundCursor + instParticipants) % institutional.length;
      const retailLots = available - instLots;
      const retailParticipants = Math.min(retailLots, individual.length, 18);
      for (let k = 0; k < retailLots; k++)
        row[
          individual[
            (retailCursor + (k % retailParticipants)) % individual.length
          ]
        ]++;
      retailCursor = (retailCursor + retailParticipants) % individual.length;
    }
  }
  const home = funds.at(-1)!;
  investors.forEach((v, i) => (v.shares = home[i]));
  return {
    investors,
    funds,
    cashDelta:
      sum(investors.map((v) => v.budget)) - sum(old.map((v) => v.budget)),
  };
}

// Only the future integration calls this at seed/restore. Preparation checks
// all rows before any write, so the arrays become visible together.
export function installInvestorUniverse(g: Game, mode: "seed" | "restore") {
  const next = prepareInvestorUniverse(g, mode);
  g.economy.investors = next.investors;
  for (const [i, x] of g.economy.exchange!.entries()) x.funds = next.funds[i];
  return next.cashDelta;
}

// The market interface contains public information only, never an issuer's book.
export interface PublicStockSignal {
  moneyUnit?: "JPY";
  observations?: {financial:boolean;momentum:boolean;yield:boolean};
  price: number;
  fair: number;
  value: number; // relative valuation discount
  growth: number;
  yield: number; // fraction, trailing 52 weeks
  momentum: number;
  risk: number;
  announced: boolean;
  repricing?: number;
  news?: number;
}
const validYenResult=(r:FinancialResult|undefined)=>r!=null&&Number.isSafeInteger(r.sales)&&r.sales>=0&&
  Number.isSafeInteger(r.operating)&&Number.isSafeInteger(r.net);
function revisionFactor(x:Stock,revision:number,week:number,direction:"price"|"yield",ratio:number){
  const now=x.capitalRevision??0,events=x.capitalRevisions??[];
  if(!Number.isSafeInteger(revision)||revision<0||revision>now||
    (revision>0&&week<events[revision-1].week)||(revision<now&&week>events[revision].week))return;
  for(const e of events.slice(revision)){
    const up=(e.type==="split")===(direction==="price");
    ratio=up?ratio*e.multiple:ratio/e.multiple;
    if(!Number.isFinite(ratio)||ratio<0)return;
  }
  return ratio;
}
/** The same public-signal weights, with complete observed native earnings
 * instead of the legacy annualized report, and no future/private facts. */
export function publicYenStockSignal(x:Stock,week:number):PublicStockSignal|undefined{
  const quote=publicYenQuote(x,week);
  if(!quote||!compatiblePublicStockCurrency(x,week))return;
  const n=quote.units,t={issued:x.issued,lot:x.lot??1},o=x.outlook;
  const m=companyFinancialMetrics(x,week);
  const actuals=publishedActuals(o?.actuals??[],week),recent=actuals.at(-1),previous=actuals.at(-2);
  let report:{bps:number;eps:number;sales:number;growth:number}|undefined;
  if(m.annual&&m.latest&&recent&&m.latest.last===recent.last){
    try{
      // Until the adjustment baseline has an explicit publication period,
      // do not add accumulated historical cash events a second time.
      const eq=assertMoney(m.latest.endEquity);
      report={bps:eq/n,eps:m.annual.net/n,sales:recent.result.sales,
        growth:previous&&previous.last+1===recent.first&&previous.result.sales>0
          ?clamp(recent.result.sales/previous.result.sales-1,-0.5,0.5):0};
    }catch{/* An unsafe or unobserved balance is not a valuation input. */}
  }
  const snapshot=o?.consensus?.findLast(r=>r.moneyUnit==="JPY"&&Number.isSafeInteger(r.week)&&r.week>=1&&
    r.week<=week&&r.forward.last>=week&&r.forward.last-r.forward.first===51&&
    [r.forward.range.low,r.forward.range.median,r.forward.range.high].every(validYenResult));
  const range=snapshot?.forward.range,expected=range?.median;
  const review=o?.reviews?.findLast(r=>r.moneyUnit==="JPY"&&r.week<=week&&Number.isFinite(r.score)&&r.score>=0&&r.score<=100);
  const trust=(review?.score??50)/100;
  const scale=expected?Math.max(1,Math.abs(expected.net),expected.sales*0.05):1;
  const uncertainty=range?clamp(range.high.net/scale-range.low.net/scale,0,2)/2:0;
  const weight=(0.25+trust*0.4)*(1-uncertainty*0.65);
  const growth=report?.growth??0;
  const trend=expected&&!report?weight*clamp(expected.net/Math.max(1,expected.sales),-0.5,0.5):
    expected&&report?.sales?growth+weight*(clamp(expected.sales/report.sales/4-1,-0.5,0.5)-growth):growth;
  const fair=report?fairYenStockPrice(t,report.bps,report.eps,trend,expected?{eps:expected.net/n,weight}:undefined):x.price;
  const surprise=o?.surprises?.findLast(r=>r.moneyUnit==="JPY"&&r.week===week&&Number.isFinite(r.signal));
  const prior=snapshot?.week===week&&!surprise?o?.consensus?.findLast(r=>r.moneyUnit==="JPY"&&r.week<week&&
    r.forward.last===snapshot.forward.last&&validYenResult(r.forward.range.median)):undefined;
  const revision=prior&&expected?Math.tanh(expected.net/scale-prior.forward.range.median.net/scale):0;
  const launchEvent=x.releaseAttention?.week===week&&Number.isFinite(x.releaseAttention.change)
    ?clamp(x.releaseAttention.change*0.6,-0.6,0.6):undefined;
  const news=surprise?.signal??(launchEvent==null?revision:prior?0.7*revision+0.3*launchEvent:launchEvent);
  const earlier=x.bars.filter(b=>b.week<=week-4).at(-1);
  const relative=earlier&&Number.isSafeInteger(earlier.close)&&earlier.close>0
    ?revisionFactor(x,earlier.revision??0,earlier.week,"price",x.price/earlier.close):undefined;
  const momentum=relative==null?0:clamp(relative-1,-0.5,0.5);
  let payoutYield=0,yieldObserved=true;
  for(const p of x.payouts.filter(r=>r.week<=week&&week-r.week<52)){
    if(p.moneyUnit!=="JPY"||!Number.isSafeInteger(p.amount)||p.amount!<=0||!Number.isFinite(p.per)||p.per<=0||p.per>p.amount!){
      yieldObserved=false;break;
    }
    if(!(x.capitalRevision??0)){payoutYield+=p.per/x.price;continue;}
    if(!p.componentsComplete||!p.components?.length){yieldObserved=false;break;}
    try{
      if(sumMoney(p.components.map(c=>c.amount))!==p.amount||
        p.components.reduce((v,c)=>v+c.amount/c.units,0)!==p.per)throw Error("配当明細不一致");
      for(const c of p.components){
        if(!Number.isSafeInteger(c.amount)||c.amount<=0||!Number.isSafeInteger(c.units)||c.units<=0)
          throw Error("配当明細不正");
        const r=revisionFactor(x,c.revision,p.week,"yield",c.amount/c.units/x.price);
        if(r==null)throw Error("配当revision不明");
        payoutYield+=r;
      }
    }catch{yieldObserved=false;break;}
  }
  if(!Number.isFinite(payoutYield))yieldObserved=false;
  return {moneyUnit:"JPY",observations:{financial:!!report,momentum:relative!=null,yield:yieldObserved},
    price:x.price,fair,value:clamp(fair/x.price-1,-0.75,1),growth:clamp(trend,-0.5,0.5),
    news,yield:yieldObserved?clamp(payoutYield,0,0.25):0,momentum,
    risk:clamp((report?Number(report.bps<=0)*0.5+(report.eps<0?0.25:0):0.35)+
      Math.abs(momentum)*0.5+uncertainty*0.15,0,1),announced:!!report};
}
export function publicStockSignal(
  x: Stock,
  week: number,
): PublicStockSignal | undefined {
  if(x.moneyUnit==="JPY")return publicYenStockSignal(x,week);
  if (!x.listed || !Number.isFinite(x.price) || x.price <= 0) return;
  const n = x.issued - x.treasury;
  if (n <= 0) return;
  const report = x.report && x.report.week <= week ? x.report : undefined;
  const bps = report ? (report.equity + (x.adjustment ?? 0)) / n : 0;
  const eps = report ? report.annual / n : 0;

  const o = x.outlook,
    snapshot = o?.consensus.findLast(
      (r) => r.week <= week && r.forward.last >= week,
    );
  const range = snapshot?.forward.range,
    expected = range?.median;
  const trust = (o?.reviews.findLast((r) => r.week <= week)?.score ?? 50) / 100;
  const scale = expected
    ? Math.max(1, Math.abs(expected.net), expected.sales * 0.05)
    : 1;
  const uncertainty = range
    ? clamp((range.high.net - range.low.net) / scale, 0, 2) / 2
    : 0;
  const weight = (0.25 + trust * 0.4) * (1 - uncertainty * 0.65);
  const growth = report?.growth ?? 0;
  const trend =
    expected && !report
      ? weight * clamp(expected.net / Math.max(1, expected.sales), -0.5, 0.5)
      : expected && report?.sales
        ? growth +
          weight *
            (clamp(expected.sales / (4 * report.sales) - 1, -0.5, 0.5) - growth)
        : growth;
  const fair = report
    ? fairStockPrice(
        bps,
        eps,
        trend,
        expected ? { eps: expected.net / n, weight } : undefined,
      )
    : x.price;
  const latest = o?.surprises.at(-1);
  const surprise = latest?.week === week ? latest : undefined;
  // Compare like horizons. On earnings dates the surprise alone drives the event.
  const prior =
    snapshot?.week === week && !surprise
      ? o?.consensus.findLast(
          (r) => r.week < week && r.forward.last === snapshot.forward.last,
        )
      : undefined;
  const revision =
    prior && expected
      ? Math.tanh((expected.net - prior.forward.range.median.net) / scale)
      : 0;
  const launchEvent =
    x.releaseAttention?.week === week
      ? clamp(x.releaseAttention.change * 0.6, -0.6, 0.6)
      : undefined;
  // A product announcement has both a forecast and a sentiment component.
  // Blend rather than add them; published earnings surprises retain precedence.
  const news =
    surprise?.signal ??
    (launchEvent == null
      ? revision
      : prior
        ? 0.7 * revision + 0.3 * launchEvent
        : launchEvent);

  const earlier = x.bars.filter((b) => b.week <= week - 4).at(-1)?.close;
  const momentum =
    earlier && earlier > 0 ? clamp(x.price / earlier - 1, -0.5, 0.5) : 0;
  const payout = sum(
    x.payouts
      .filter((p) => p.week <= week && week - p.week < 52)
      .map((p) => p.per),
  );
  return {
    price: x.price,
    fair,
    value: clamp(fair / x.price - 1, -0.75, 1),
    growth: clamp(trend, -0.5, 0.5),
    news,
    yield: clamp(payout / x.price, 0, 0.25),
    momentum,
    risk: clamp(
      (report ? Number(bps <= 0) * 0.5 + (eps < 0 ? 0.25 : 0) : 0.35) +
        Math.abs(momentum) * 0.5 +
        uncertainty * 0.15,
      0,
      1,
    ),
    announced: !!report,
  };
}

const weights: Record<
  InvestorStyle,
  readonly [number, number, number, number]
> = {
  割安: [1.05, 0.2, 0.4, 0.05],
  成長: [0.3, 1.2, 0.1, 0.4],
  配当: [0.45, 0.1, 2.8, 0.05],
  順張り: [0.1, 0.25, 0.1, 1.45],
  分散: [0.5, 0.45, 0.8, 0.25],
};
export function investorScore(profile: InvestorProfile, s: PublicStockSignal) {
  const [value, growth, yieldWeight, momentum] = weights[profile.style];
  return (
    value * s.value +
    growth * s.growth +
    yieldWeight * s.yield +
    momentum * s.momentum -
    (1 - profile.risk) * s.risk * 0.55
  );
}

export interface InvestorMarket {
  moneyUnit?: "JPY";
  week?: number;
  terms?: Map<number,YenStockTerms>;
  quotes: Map<number, PublicStockSignal>;
  listed: number[];
  positions: Map<number, Map<number, number>>;
  portfolioValue: (number|undefined)[];
}
/** Build once per week. One linear pass over existing dense holdings only.
 * No per-investor scan/ranking of every company is required. Failed IDs must be
 * passed from the public trading-halt status supplied by the settlement engine.
 */
/** A native portfolio's missing/unsafe marked-to-market input cannot be
 * converted into nonexistent free buying capacity. */
export function yenInvestorMarket(
  stocks:readonly Stock[],count:number,week:number,halted:ReadonlySet<number>=new Set()
):InvestorMarket{
  if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(week)||week<1||
    stocks.some(x=>x.moneyUnit!=="JPY"||x.funds.length!==count||
      x.funds.some(q=>!Number.isSafeInteger(q)||q<0)||sumMoney(x.funds)>x.issued-x.treasury))
    throw Error("円投資家市場の通貨・保有株数が不正です");
  const quotes=new Map<number,PublicStockSignal>(),terms=new Map<number,YenStockTerms>(),
    positions=new Map<number,Map<number,number>>(),portfolioValue=Array(count).fill(0) as (number|undefined)[];
  for(const [id,x] of stocks.entries()){
    if(!x.listed||halted.has(id))continue;
    const q=publicYenQuote(x,week),signal=q?publicYenStockSignal(x,week):undefined,t={issued:x.issued,lot:x.lot??1};
    if(signal){quotes.set(id,signal);terms.set(id,t);}
    for(const [i,qty] of x.funds.entries()){
      if(qty<=0)continue;
      let held=positions.get(i);if(!held)positions.set(i,held=new Map());
      held.set(id,qty);
      if(!q||portfolioValue[i]==null){portfolioValue[i]=undefined;continue;}
      try{portfolioValue[i]=addMoney(portfolioValue[i]!,yenStockAmount(t,q.lotPrice,qty));}
      catch{portfolioValue[i]=undefined;}
    }
  }
  return {moneyUnit:"JPY",week,quotes,terms,listed:[...quotes.keys()],positions,portfolioValue};
}
export function investorMarket(
  stocks: readonly Stock[],
  count: number,
  week: number,
  halted: ReadonlySet<number> = new Set(),
): InvestorMarket {
  if(stocks.some(x=>x.moneyUnit==="JPY"))return yenInvestorMarket(stocks,count,week,halted);
  const quotes = new Map<number, PublicStockSignal>();
  const positions = new Map<number, Map<number, number>>();
  const portfolioValue = Array(count).fill(0) as number[];
  for (const [id, x] of stocks.entries()) {
    const signal = publicStockSignal(x, week);
    if (!signal || halted.has(id)) continue;
    quotes.set(id, signal);
    for (const [i, qty] of x.funds.entries()) {
      if (i >= count || qty <= 0) continue;
      let held = positions.get(i);
      if (!held) positions.set(i, (held = new Map()));
      held.set(id, qty);
      portfolioValue[i] += qty * signal.price;
    }
  }
  return { quotes, listed: [...quotes.keys()], positions, portfolioValue };
}
export function investorCandidates(
  market: InvestorMarket,
  profile: InvestorProfile,
  investor: number,
  seed: number,
  week: number,
) {
  // Review a rotating subset of existing holdings and a small watchlist.
  // Quarterly disclosures wake all profiles; ordinary weeks are staggered.
  if (week % 13 !== 0 && unit(seed, week, investor, 211) >= profile.activity)
    return [];
  const n = profile.kind === "機関" ? 20 : 8;
  const held = [...(market.positions.get(investor)?.keys() ?? [])];
  const result = new Set<number>();
  function rotate(list: readonly number[], cap: number, salt: number) {
    if (!list.length) return;
    const start = hash(seed, investor, week, salt) % list.length;
    for (let i = 0; i < Math.min(cap, list.length); i++)
      result.add(list[(start + i) % list.length]);
  }
  rotate(held, n, 223);
  rotate(market.listed, profile.kind === "機関" ? 10 : 5, 227);
  return [...result];
}
export interface InvestorIntent {
  investor: number;
  target: number;
  side: "buy" | "sell";
  limit: number;
  qty: number;
  score: number;
}
/**
 * Indicative orders; does not settle, move cash, issue shares or change price.
 * Enforce residual cash/holdings again at actual matching. Trade only
 * when the counterparty and price cross. One side per investor/target.
 */
function nativeInvestorIntents(market:InvestorMarket,v:Investor,investor:number,seed:number,week:number):InvestorIntent[]{
  const profile=v.profile;
  if(!Number.isSafeInteger(investor)||investor<0||investor>=market.portfolioValue.length||!Number.isSafeInteger(week)||week<1||market.week!==week)
    throw Error("円投資家注文の主体または実週が不正です");
  if(!profile)return [];
  if(!styles.includes(profile.style)||!["機関","個人"].includes(profile.kind)||
    ![profile.risk,profile.reserve,profile.maxPosition,profile.activity].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
    !Number.isSafeInteger(profile.targetHoldings)||profile.targetHoldings<1||
    !Number.isSafeInteger(profile.horizon)||profile.horizon<1||assertMoney(v.budget)<0)
    throw Error("円投資家選好・財布が不正です");
  const value=market.portfolioValue[investor];
  if(value==null)return [];
  let netAssets:number;
  try{netAssets=addMoney(v.budget,value);}catch{return [];}
  const held=market.positions.get(investor)??new Map<number,number>();
  let available=Math.max(0,Math.floor(v.budget-netAssets*profile.reserve)),
    slots=Math.max(0,profile.targetHoldings-held.size);
  const candidates=investorCandidates(market,profile,investor,seed,week)
    .filter(target=>market.quotes.has(target))
    .map(target=>({target,s:market.quotes.get(target)!}))
    .map(({target,s})=>({target,s,score:investorScore(profile,s)+(unit(seed,week,investor,target,239)-0.5)*0.12}))
    .sort((a,b)=>b.score-a.score||a.target-b.target);
  const intents:InvestorIntent[]=[];
  for(const {target,s,score} of candidates){
    const t=market.terms?.get(target);
    if(!t||s.moneyUnit!=="JPY")throw Error("円投資家注文の銘柄単位が不正です");
    const qty=held.get(target)??0,tilt=(unit(seed,week,investor,target,251)-0.5)*0.08,
      base=s.price*(1+(s.repricing??0)+tilt),exposure=yenStockAmount(t,s.price,qty),
      cap=netAssets*profile.maxPosition,step=profile.kind==="機関"?4:1;
    if(qty>0&&(score<-.09||exposure>cap*1.2||unit(seed,week,investor,target,257)<.2)){
      const limit=boundedYenQuote(t,base*(1+clamp(score*.1,-.06,.03)));
      intents.push({investor,target,side:"sell",limit,qty:Math.min(qty,step),score});
    }else if(score>-.025&&available>0&&(qty||slots>0)){
      const limit=boundedYenQuote(t,base*(1+clamp(score*.1,0,.06)));
      const buy=Math.min(step,t.issued,Math.floor(available/limit),Math.floor(Math.max(0,cap-exposure)/limit));
      if(buy>0){intents.push({investor,target,side:"buy",limit,qty:buy,score});
        available=subtractMoney(available,yenStockAmount(t,limit,buy));if(!qty)slots--;}
    }
  }
  return intents;
}
export function investorIntents(
  market: InvestorMarket,
  v: Investor,
  investor: number,
  seed: number,
  week: number,
): InvestorIntent[] {
  if(market.moneyUnit==="JPY")return nativeInvestorIntents(market,v,investor,seed,week);
  const profile = v.profile;
  if (!profile) return [];
  const held = market.positions.get(investor) ?? new Map<number, number>();
  const netAssets = v.budget + (market.portfolioValue[investor] ?? 0);
  let available = Math.max(
    0,
    Math.floor(v.budget - netAssets * profile.reserve),
  );
  let slots = Math.max(0, profile.targetHoldings - held.size);
  const candidates = investorCandidates(market, profile, investor, seed, week)
    .map((target) => ({ target, s: market.quotes.get(target)! }))
    .map(({ target, s }) => ({
      target,
      s,
      score:
        investorScore(profile, s) +
        (unit(seed, week, investor, target, 239) - 0.5) * 0.12,
    }))
    .sort((a, b) => b.score - a.score || a.target - b.target);
  const intents: InvestorIntent[] = [];
  for (const { target, s, score } of candidates) {
    const qty = held.get(target) ?? 0;
    // Liquidity needs and staggered profit taking allow two-sided quotes
    // even when several styles agree on fundamentals.
    const tilt = (unit(seed, week, investor, target, 251) - 0.5) * 0.08;
    const base = s.price * (1 + (s.repricing ?? 0) + tilt);
    const exposure = qty * s.price;
    const cap = netAssets * profile.maxPosition;
    const step = profile.kind === "機関" ? 4 : 1;
    if (
      qty > 0 &&
      (score < -0.09 ||
        exposure > cap * 1.2 ||
        unit(seed, week, investor, target, 257) < 0.2)
    ) {
      const limit = Math.max(
        1,
        Math.min(
          1000000,
          Math.round(base * (1 + clamp(score * 0.1, -0.06, 0.03))),
        ),
      );
      intents.push({
        investor,
        target,
        side: "sell",
        limit,
        qty: Math.min(qty, step),
        score,
      });
    } else if (score > -0.025 && available > 0 && (qty || slots > 0)) {
      const limit = Math.max(
        1,
        Math.min(1000000, Math.round(base * (1 + clamp(score * 0.1, 0, 0.06)))),
      );
      const buy = Math.min(
        step,
        Math.floor(available / limit),
        Math.floor(Math.max(0, cap - exposure) / limit),
      );
      if (buy > 0) {
        intents.push({ investor, target, side: "buy", limit, qty: buy, score });
        available -= buy * limit;
        if (!qty) slots--;
      }
    }
  }
  return intents;
}
