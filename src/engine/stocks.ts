import { auditYenEquity, settleYenEquityTransfer, type EquityLeg } from "./yenEquityTrade";
import {auditYenGroupBasis,planYenOwnershipTransfer,commitYenOwnershipTransfer} from "./yenGroupBasis";
import { groupAuthority } from "./groupManagement";
import { reweightSectorIndex } from "./sectorIndex";
import type { PublicFinancial } from "./companyFinancials";
import type { PublicSegments } from "./companySegments";
import type { StockOutlook, FinancialResult } from "./stockOutlook";
import {
  publishGuidance,
  publishQuarter,
  refreshExpectations,
} from "./disclosure";
import { indexPosition, reweightStockIndex } from "./stockIndex";
import { proposals } from "./capitalPolicy";
import {
  ownershipGraph,
  wouldCreateOwnershipCycle,
  equityRelationship,
  subsidiaries,
  votingRatio,
} from "./ownership";
import { clearMarket } from "./auction";
import { planYenAuction } from "./yenAuction";
import { issuerLaunchSignal } from "./launchPlanning";
import {
  A,
  assets,
  equity,
  earnings,
  post,
  playerBook,
  statements,
  closedStatements,
  upgradeBook,
  type Book,
} from "./accounting";
import type { Game } from "./types";
import { listingFor } from "./economy";
import { allocateStockCapacity } from "./stockAllocation";
import { initialStockTerms, fairStockPrice, assertYenStockPrice, yenIssuedShares,
  displayedYenShare, yenStockAmount, boundedYenQuote, fairYenStockPrice, yenStockAuctionPrice } from "./stockPricing";
import { requirePlayableMoneyWorld, resolveMoneyUnit, sumMoney, addMoney, subtractMoney, assertMoney, mulDivMoney } from "./money";

export interface Holding {
  qty: number;
  cost: number;
  realized: number;
  income: number;
}
export interface Candle {
  week: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Native split/merge revision at the time of the actual observation. */
  revision?: number;
}
export interface YenCapitalSnapshot {issued:number;treasury:number;price:number;lot:number}
export interface YenCapitalRevision {
  revision:number;week:number;type:"split"|"merge";multiple:number;
  before:YenCapitalSnapshot;after:YenCapitalSnapshot;
}
// Transactions use whole lots and 万円 so cash and ownership always reconcile.
const nativeTerms=(x:Stock)=>({issued:x.issued,lot:x.lot??1});
export const shares = (x: Stock, n: number) =>
  resolveMoneyUnit(x.moneyUnit)==="JPY" ? yenIssuedShares(nativeTerms(x),n) : n * (x.lot ?? 1);
export const yen = (x: Stock, amount = x.price) => {
  if(resolveMoneyUnit(x.moneyUnit)==="JPY"){
    const t=nativeTerms(x);
    assertYenStockPrice(t,x.price);
    return displayedYenShare(t,amount);
  }
  return (amount * 10000) / (x.lot ?? 1);
};
export const sharePrice = (x: Stock, amount = x.price) =>
  yen(x, amount).toLocaleString("ja-JP", { maximumFractionDigits: 2 }) + "円";
export interface Stock {
  /** Native integer price per trading unit; missing is legacy whole 万円. */
  moneyUnit?: "JPY";
  /** Effective week of the current native price AND issued/treasury snapshot.
   * Not a history reconstruction; actual capital/quote updates connect later. */
  quoteWeek?: number;
  /** Native noncash split/merge events; no synthesized historical price. */
  capitalRevision?: number;
  capitalRevisions?: YenCapitalRevision[];
  publicFinancials?: PublicFinancial[];
  publicSegments?: PublicSegments[];
  lot?: number;
  listed: boolean;
  price: number;
  issued: number;
  treasury: number;
  founder: number;
  founderCash: number;
  funds: number[];
  holders: Record<number, Holding>;
  archive?: Candle[];
  bars: Candle[];
  publicUnits?: [number, number, number][];
  adjustment?: number;
  outlook?: StockOutlook;
  report?: {
    week: number;
    sales: number;
    annual: number;
    equity: number;
    growth: number;
  };
  releaseAttention?: { week: number; value: number; change: number };
  irWeeks?: number[];
  ir?: { clarity?: number; week: number; message: string; impact: number };
  events: { week: number; text: string }[];
  capitalHistory?: {
    week: number;
    text: string;
    target?: number;
    passive?: boolean;
  }[];
  payouts: { week: number; per: number; moneyUnit?: "JPY"; amount?: number;
    components?: {revision:number;units:number;amount:number}[]; componentsComplete?: true }[];
}
export type Policy =
  "ipo" | "issue" | "buyback" | "cancel" | "dividend" | "split" | "merge";
export interface Offer {
  type: "acquire";
  target: number;
  price: number;
  qty: number;
  minimum: number;
}
export type StockCommand =
  | Offer
  | { type: Policy; qty?: number; price?: number; guidance?: FinancialResult }
  | { type: "buy" | "sell"; target: number; qty: number };
export const outstanding = (x: Stock) => x.issued - x.treasury;
export function yenMarketCap(x: Stock) {
  if(x.moneyUnit!=="JPY"||!Number.isSafeInteger(x.treasury)||x.treasury<0||x.treasury>x.issued)
    throw Error("円株式の流通取引単位数が不正です");
  return yenStockAmount(nativeTerms(x),x.price,outstanding(x));
}
/** Current observable native quote/ownership snapshot, never projected backward. */
export function publicYenQuote(x: Stock, asOf: number) {
  if(x.moneyUnit!=="JPY"||!x.listed||!Number.isSafeInteger(asOf)||asOf<1||
      !Number.isSafeInteger(x.quoteWeek)||x.quoteWeek!<1||x.quoteWeek!>asOf||outstanding(x)<=0) return undefined;
  try {
    yenCapitalRevision(x,x.quoteWeek!);
    return {week:x.quoteWeek!,marketCap:yenMarketCap(x),shares:shares(x,outstanding(x)),
      units:outstanding(x),priceYen:yen(x),lotPrice:x.price};
  } catch {return undefined;}
}
export function publicYenMarketCapital(stocks:readonly Stock[],asOf:number) {
  const listed=stocks.filter(x=>x.listed);
  if(!listed.length || listed.some(x=>x.moneyUnit!=="JPY"))return undefined;
  const snapshots=listed.map(x=>publicYenQuote(x,asOf));
  if(snapshots.some(x=>x===undefined))return undefined;
  try {return sumMoney(snapshots.map(x=>x!.marketCap));} catch{return undefined;}
}
function legacyStock(x:Stock|undefined) {
  if(x && resolveMoneyUnit(x.moneyUnit)==="JPY")
    throw Error("円株式の決済・資本操作はまだ未接続です");
}
function legacyStockWorld(g:Game) {
  requirePlayableMoneyWorld(g);
  if(g.economy.auction?.moneyUnit==="JPY")throw Error("円株式auctionは旧世界では未接続です");
  for(const x of g.economy.exchange??[]) legacyStock(x);
}
export const cutoff = (week: number) => Math.floor((week - 1) / 13) * 13;
export const percent = (x: Stock, n: number) =>
  outstanding(x) ? (100 * n) / outstanding(x) : 0;
export const owner = (g: Game) => g.controlledId ?? g.companies.length;
export const bookOf = (g: Game, id: number) =>
  g.economy.firms[id]?.book ?? (g.book ??= playerBook(g));
const total = (a: number[]) => a.reduce((n, v) => n + v, 0);
function disclose(x: Stock, b: Book, week: number, restoring = false) {
  const rows = b.quarters.filter((d) => d[A.Count + 1] <= week).slice(-4);
  const last = rows.at(-1);
  if (!last) return;
  const sales = earnings(last).sales,
    prior = rows.at(-2);
  const weeks = total(rows.map((d) => d[A.Count + 1] - d[A.Count] + 1));
  const end = restoring
    ? statements(b, 13, week + 1).find((r) => r.last === last[A.Count + 1])?.end
    : b.balance;
  if (!end) return;
  x.adjustment = 0;
  x.report = {
    week: last[A.Count + 1],
    sales,
    annual: (total(rows.map((d) => earnings(d).net)) * 52) / weeks,
    equity: equity(end),
    growth:
      prior && earnings(prior).sales
        ? Math.max(-0.5, Math.min(0.5, sales / earnings(prior).sales - 1))
        : 0,
  };
}
// Seeded ranks do not consume the operating RNG. Targets are per scale,
// not permanent eligibility rules for future IPOs.
export function initialListedCompanies(g: Game): Set<number> {
  const bands = [
    [12, 1],
    [6, 0.6],
    [2, 0.12],
    [0, 0.01],
  ] as const;
  const ranked = g.economy.firms.map((f, id) => ({
    id,
    size: f.plants ?? 1,
    assets: equity(f.book.balance),
    tie: (g.seed ^ Math.imul(id + 1, 2654435761)) >>> 0,
  }));
  const chosen = new Set<number>();
  let ceiling = Infinity;
  for (const [floor, ratio] of bands) {
    const group = ranked.filter((f) => f.size >= floor && f.size < ceiling);
    group.sort((a, b) => b.assets - a.assets || a.tie - b.tie || a.id - b.id);
    for (const f of group.slice(0, Math.round(group.length * ratio)))
      chosen.add(f.id);
    ceiling = floor;
  }
  // Small test worlds still need at least one functioning listed market.
  if (!chosen.size && ranked.length) {
    ranked.sort((a, b) => b.assets - a.assets || a.tie - b.tie || a.id - b.id);
    chosen.add(ranked[0].id);
  }
  return chosen;
}

export function initializeStocks(g: Game, seed = false) {
  legacyStockWorld(g);
  if (g.book) upgradeBook(g.book);
  for (const f of g.economy.firms) upgradeBook(f.book);
  const e = g.economy;
  if (e.exchange) return;
  const listedIds = seed ? initialListedCompanies(g) : undefined;
  e.exchange = Array.from({ length: e.firms.length + 1 }, (_, id) => {
    const f = e.firms[id],
      listed = f ? (listedIds?.has(id) ?? true) : !!e.listed;
    const seededFunds = f
      ? (f.business?.shares?.slice() ?? e.investors.map(() => 20))
      : e.investors.map((i) => i.shares);
    const issued = (f ? 40 : 10) + total(seededFunds);
    const funds = seed && !listed ? seededFunds.map(() => 0) : seededFunds;
    const founder = issued - total(funds);
    // New expanded-world NPCs only. Never re-denominate restored shares,
    // player shares, ownership or existing trading history.
    const opening =
      seed && g.industrial && f
        ? initialStockTerms(
            equity(f.book.balance),
            issued,
            0.8 + (((g.seed ^ Math.imul(id + 1, 2654435761)) >>> 0) % 51) / 100,
          )
        : undefined;
    if (opening && f) f.price = opening.price;
    const x: Stock = {
      listed,
      issued,
      treasury: 0,
      founder,
      founderCash: 0,
      ...(g.industrial ? { lot: opening?.lot ?? 10000 } : {}),
      price: opening?.price ?? f?.price ?? g.stock,
      funds,
      holders: {},
      bars: [],
      events: [],
      payouts: [],
    };
    if (f?.business) {
      if (listed) f.business.listed ??= seed && g.industrial ? -52 : -13;
      else delete f.business.listed;
      delete f.business.shares;
    }
    const b = f?.book ?? g.book;
    if (!seed && listed && b) disclose(x, b, cutoff(g.week), true);
    return x;
  });
}
// Issuer-side valuation only. A private company has no observable stock
// quote. Use its actual book and completed quarters for the offering reference.
export function ipoReference(g: Game, id = owner(g)) {
  if(g.moneyUnit==="JPY"){
    const a=nativeOrderAuthority(g,id);
    return privateYenReference(g,id,a.stocks[id],a.books[id]);
  }
  requirePlayableMoneyWorld(g);
  legacyStock(g.economy.exchange?.[id]);
  const x = g.economy.exchange![id];
  const b = g.economy.firms[id]?.book ?? g.book ?? playerBook(g);
  const n = outstanding(x);
  const rows = b.quarters.filter((d) => d[A.Count + 1] < g.week).slice(-4);
  const weeks = total(rows.map((d) => d[A.Count + 1] - d[A.Count] + 1));
  if (!weeks) return initialStockTerms(equity(b.balance), n).price;
  const annual = (total(rows.map((d) => earnings(d).net)) * 52) / weeks;
  const latest = rows.at(-1),
    prior = rows.at(-2);
  const priorSales = prior ? earnings(prior).sales : 0;
  const growth =
    latest && priorSales ? earnings(latest).sales / priorSales - 1 : 0;
  return Math.round(fairStockPrice(equity(b.balance) / n, annual / n, growth));
}

export function valuation(x: Stock, week: number) {
  legacyStock(x);
  const r = x.report,
    n = outstanding(x),
    eps = r ? r.annual / n : null,
    bps = r ? (r.equity + (x.adjustment ?? 0)) / n : null;
  return {
    eps,
    bps,
    per: eps != null && eps > 0 ? x.price / eps : null,
    pbr: bps != null && bps > 0 ? x.price / bps : null,
    cap: n * x.price,
    yield:
      (total(x.payouts.filter((d) => week - d.week < 52).map((d) => d.per)) *
        100) /
      x.price,
  };
}
export function addCandle(history: Candle[], next: Candle, span = 13) {
  const last = history.at(-1);
  if (
    !last ||
    Math.floor((last.week - 1) / span) !== Math.floor((next.week - 1) / span)
  ) {
    history.push({ ...next });
    return;
  }
  last.week = next.week;
  if (!next.volume) return;
  if (!last.volume) last.open = last.high = last.low = next.open;
  last.high = Math.max(last.high, next.high);
  last.low = Math.min(last.low, next.low);
  last.close = next.close;
  last.volume += next.volume;
}
export function longCandles(
  x: Stock,
  span = (x.archive?.length ?? 0) > 92 ? 52 : 13,
) {
  if(x.moneyUnit==="JPY"&&((x.capitalRevision??0)>0||x.capitalRevisions?.length))
    throw Error("円株式の分割調整済み表示は未接続です");
  const result: Candle[] = [];
  for (const bar of [...(x.archive ?? []), ...x.bars])
    addCandle(result, bar, span);
  return result;
}
function bar(x: Stock, w: number) {
  let row = x.bars.at(-1);
  if (!row || row.week !== w) {
    row = {
      week: w,
      open: x.price,
      high: x.price,
      low: x.price,
      close: x.price,
      volume: 0,
    };
    x.bars.push(row);
    if (x.bars.length > 104) addCandle((x.archive ??= []), x.bars.shift()!);
  }
  return row;
}
function print(g: Game, id: number, w: number, price: number, n: number) {
  const x = g.economy.exchange![id],
    r = bar(x, w);
  if (!r.volume) r.open = r.high = r.low = price;
  r.volume += n;
  r.high = Math.max(r.high, price);
  r.low = Math.min(r.low, price);
  r.close = x.price = price;
  const f = g.economy.firms[id];
  if (f) {
    f.price = price;
    const h = f.history.at(-1);
    if (h?.week === w) f.history[f.history.length - 1] = { ...h, price };
  } else g.stock = price;
}
function event(x: Stock, week: number, text: string) {
  x.events.unshift({ week, text });
  x.events.length = Math.min(12, x.events.length);
}
function milestone(
  x: Stock,
  week: number,
  text: string,
  detail: { target?: number; passive?: boolean } = {},
) {
  event(x, week, text);
  (x.capitalHistory ??= []).push({ week, text, ...detail });
}
function sync(g: Game, id: number) {
  const f = g.economy.firms[id],
    b = bookOf(g, id);
  if (f) f.assets = assets(b.balance);
  else g.cash = b.balance[A.Cash];
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
/** Integer-yen dividends settle every real entitlement once. Only the unit
 * payout ratio is informational; history always retains the actual amount. */
function settleYenDividend(g:Game,id:number,amount:number){
  const a=auditYenEquity(g),home=g.companies.length,e=g.economy,x=a.stocks[id],issuer=a.books[id];
  check(Number.isSafeInteger(id)&&x&&issuer&&issuer.failed==null&&!issuer.closed&&
    Number.isSafeInteger(g.week)&&g.week>=1,"円配当の法人または週が不正です");
  check(assertMoney(amount)>0,"円配当額が不正です");
  const revision=yenCapitalRevision(x,g.week);
  const n=outstanding(x),dividends=issuer.delta[A.Dividend];
  check(n>0&&assertMoney(dividends)>=0&&issuer.balance[A.Cash]>=amount&&
    subtractMoney(-issuer.balance[A.Retained],dividends)>=amount,"現金または利益剰余金が不足しています");
  const graph=ownershipGraph(a.stocks),scope=new Set([home,...subsidiaries(graph,home)]);
  const group=g.group;
  check(!group?.basis?.[id]||scope.has(id),"円配当の連結取得原価と所属が不一致です");
  function exactBasis(holder:number){
    if(holder===home)return true;
    const basis=group?.basis?.[holder],parent=graph.parent.get(holder);
    const h=parent==null?undefined:a.stocks[holder].holders[parent];
    return basis!=null&&h!=null&&basis.parent===parent&&basis.ratio===votingRatio(a.stocks[holder],parent!)&&
      basis.cost===h.cost&&basis.realized===h.realized;
  }
  function internal(receiver:number){
    check(!group?.basis?.[receiver]||scope.has(receiver),"円配当の連結取得原価と所属が不一致です");
    if(!scope.has(id)||!scope.has(receiver))return false;
    for(const entity of [id,receiver]){
      let cursor=entity;
      while(cursor!==home){
        check(exactBasis(cursor),"円配当の連結取得原価と所属が不一致です");
        cursor=graph.parent.get(cursor)!;
      }
    }
    check(group&&Number.isSafeInteger(group.income)&&group.income>=0,"円配当の連結収益記録が不正です");
    return true;
  }
  const books=new Map<number,{book:Book;draft:Book;mirror:number}>();
  const wallet=new Map<number,number>();
  const next:Stock={...x,holders:{...x.holders},events:x.events.slice(),capitalHistory:x.capitalHistory?.slice(),
    payouts:x.payouts.map(p=>({...p,...(p.components?{components:p.components.map(c=>({...c}))}:{})}))};
  function draft(entity:number){
    const book=a.books[entity];
    check(book.failed==null&&!book.closed,"配当受取法人は倒産または閉鎖済みです");
    const d={...book,balance:book.balance.slice(),delta:book.delta.slice()};
    books.set(entity,{book,draft:d,mirror:0});return d;
  }
  post(draft(id),A.Dividend,A.Cash,amount);
  let left=amount,remaining=n,income=0;
  function portion(q:number){
    check(Number.isSafeInteger(q)&&q>=0&&q<=remaining,"円配当の権利株数が不正です");
    if(q===0)return 0;
    const v=q===remaining?left:mulDivMoney(amount,q,n,"floor");
    left=subtractMoney(left,v);remaining=subtractMoney(remaining,q);
    return v;
  }
  for(const [i,q] of x.funds.entries()){
    const v=portion(q);
    if(v)wallet.set(i,addMoney(e.investors[i].budget,v));
  }
  for(const [key,h] of Object.entries(x.holders)){
    if(!h.qty)continue;
    const entity=+key,v=portion(h.qty);
    if(!v)continue;
    const inside=internal(entity);
    const copy={...h,income:addMoney(h.income,v)};
    post(draft(entity),A.Cash,A.Income,v);next.holders[entity]=copy;
    if(inside)income=addMoney(income,v);
  }
  next.founderCash=addMoney(x.founderCash,portion(x.founder));
  check(left===0&&remaining===0,"円配当の全額配賦が不一致です");
  const changes=[subtractMoney(next.founderCash,x.founderCash),
    ...[...wallet].map(([i,v])=>subtractMoney(v,e.investors[i].budget)),
    ...[...books.values()].map(p=>subtractMoney(p.draft.balance[A.Cash],p.book.balance[A.Cash]))];
  check(sumMoney(changes)===0,"円配当の現金総額が不一致です");
  for(const [entity,p] of books){
    p.mirror=entity===home?p.draft.balance[A.Cash]:assets(p.draft.balance,"JPY");
  }
  const nextIncome=income?addMoney(group!.income,income):group?.income;
  next.adjustment=subtractMoney(x.adjustment??0,amount);
  for(const [i,p] of next.payouts.entries()){
    check(p.moneyUnit==="JPY"&&Number.isSafeInteger(p.amount)&&p.amount!>0&&Number.isFinite(p.per)&&
      p.per>0&&p.per<=p.amount!&&Number.isSafeInteger(p.week)&&p.week>=1&&p.week<=g.week&&
      (i===0||next.payouts[i-1].week<p.week),"円配当履歴が不正です");
    if(p.components){
      check(p.components.length>0,"円配当の実明細が不正です");
      for(const [j,c] of p.components.entries())check(Number.isSafeInteger(c.amount)&&c.amount>0&&
        Number.isSafeInteger(c.units)&&c.units>0&&validYenRevisionWeek(x,c.revision,p.week,revision)&&
        (j===0||p.components[j-1].revision<=c.revision),"円配当の実明細が不正です");
      const total=sumMoney(p.components.map(c=>c.amount)),per=p.components.reduce((a,c)=>a+c.amount/c.units,0);
      check(p.componentsComplete?total===p.amount&&per===p.per:total<=p.amount!&&per<=p.per,
        "円配当の実額明細が不一致です");
    }else check(!p.componentsComplete,"円配当の実明細が不正です");
  }
  next.payouts=next.payouts.filter(p=>g.week-p.week<52);
  const prev=next.payouts.at(-1),component={revision,units:n,amount};
  if(prev?.week===g.week){
    prev.amount=addMoney(prev.amount!,amount);prev.per+=amount/n;
    // If older native aggregate data has no actual denomination detail,
    // preserve it without inventing components; only append new observations.
    (prev.components??=[]).push(component);
    check(Number.isFinite(prev.per)&&prev.per<=prev.amount,"円配当の参考単価が不正です");
  }else next.payouts.push({week:g.week,per:amount/n,moneyUnit:"JPY",amount,
    components:[component],componentsComplete:true});
  check(next.capitalHistory==null||next.capitalHistory.length<0xffffffff,"円配当履歴の容量が不足しています");
  milestone(next,g.week,"配当 "+amount+"円");
  // All account postings, holder income, real cash wallets, group observation
  // and payout/milestone history are preflighted before one synchronous commit.
  for(const [entity,p] of books){
    for(let i=0;i<A.Count;i++){p.book.balance[i]=p.draft.balance[i];p.book.delta[i]=p.draft.delta[i];}
    if(entity===home)g.cash=p.mirror;else e.firms[entity].assets=p.mirror;
  }
  for(const [i,v] of wallet)e.investors[i].budget=v;
  if(income)group!.income=nextIncome!;
  x.founderCash=next.founderCash;x.holders=next.holders;x.adjustment=next.adjustment;
  x.payouts=next.payouts;x.events=next.events;x.capitalHistory=next.capitalHistory;
}
export function distribute(g: Game, id: number, amount: number) {
  if(g.moneyUnit==="JPY")return settleYenDividend(g,id,amount);
  legacyStockWorld(g);
  const x = g.economy.exchange![id],
    b = bookOf(g, id),
    n = outstanding(x);
  check(
    b.balance[A.Cash] >= amount &&
      -b.balance[A.Retained] - b.delta[A.Dividend] >= amount,
    "現金または利益剰余金が不足しています",
  );
  post(b, A.Dividend, A.Cash, amount);
  x.adjustment = (x.adjustment ?? 0) - amount;
  let left = amount,
    remaining = n;
  function portion(q: number) {
    const a = q === remaining ? left : Math.floor((amount * q) / n);
    remaining -= q;
    left -= a;
    return a;
  }
  for (const [i, q] of x.funds.entries())
    g.economy.investors[i].budget += portion(q);
  for (const [key, h] of Object.entries(x.holders)) {
    if (!h.qty) continue;
    const v = portion(h.qty);
    h.income += v;
    const ls = g.group,
      home = g.companies.length;
    if (
      ls &&
      (id === home || ls.basis[id]) &&
      (+key === home || ls.basis[+key])
    )
      ls.income += v;
    post(bookOf(g, +key), A.Cash, A.Income, v);
    sync(g, +key);
  }
  x.founderCash += left;
  x.payouts = x.payouts.filter((d) => g.week - d.week < 52);
  const prev = x.payouts.at(-1);
  if (prev?.week === g.week) prev.per += amount / n;
  else x.payouts.push({ week: g.week, per: amount / n });
  milestone(x, g.week, "配当 " + amount + "万円");
  sync(g, id);
}
export function sellHolding(b: Book, h: Holding, qty: number, amount: number) {
  if(resolveMoneyUnit(b.moneyUnit)==="JPY") throw Error("円株式の決済はまだ未接続です");
  const basis = Math.round((h.cost * qty) / h.qty);
  post(b, A.Cash, A.Securities, basis);
  if (amount >= basis) post(b, A.Cash, A.Gain, amount - basis);
  else post(b, A.Gain, A.Cash, basis - amount);
  h.cost -= basis;
  h.qty -= qty;
  h.realized += amount - basis;
}
function blocked(g: Game, buyer: number, target: number) {
  const graph = ownershipGraph(g.economy.exchange!);
  if (wouldCreateOwnershipCycle(graph, buyer, target)) return true;
  if (buyer !== owner(g)) {
    // Neither the player nor its controlling chain is offered to NPCs.
    for (const home of [owner(g), g.companies.length]) {
      let id: number | undefined = home;
      const seen = new Set<number>();
      while (id != null && !seen.has(id)) {
        if (id === target) return true;
        seen.add(id);
        id = graph.parent.get(id);
      }
    }
  }
  return false;
}
export function offerQuote(g: Game, c: Offer, buyer = owner(g)) {
  if(g.moneyUnit==="JPY")return yenOfferPlan(g,c,buyer);
  requirePlayableMoneyWorld(g);
  legacyStock(g.economy.exchange?.[c.target]);
  const e = g.economy,
    x = e.exchange![c.target];
  check(
    x && Number.isInteger(c.target) && !blocked(g, buyer, c.target),
    "自己取得・循環所有・無断の支配移転はできません",
  );
  const b = e.firms[buyer]?.book ?? g.book ?? playerBook(g);
  check(
    b.failed == null && (e.firms[c.target]?.book ?? g.book)?.failed == null,
    "倒産企業は対象外です",
  );
  const reference = x.listed ? x.price : ipoReference(g, c.target);
  check(
    [c.price, c.qty, c.minimum].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 1000000,
    ) &&
      c.minimum <= c.qty &&
      c.price >= reference,
    "買付価格は基準以上、最低取得数は希望数以内です",
  );
  const premium = c.price / reference - 1;
  const sellers: {
    kind: "founder" | "fund" | "company";
    id: number;
    qty: number;
  }[] = [];
  let left = c.qty;
  function consent(
    kind: (typeof sellers)[number]["kind"],
    id: number,
    n: number,
    required: number,
  ) {
    if (n <= 0 || !left || premium + 1e-9 < required) return;
    const qty = Math.min(n, left);
    sellers.push({ kind, id, qty });
    left -= qty;
  }
  x.funds.forEach((n, i) =>
    consent("fund", i, n, 0.03 + 0.22 * (e.investors[i].profile?.risk ?? 0.5)),
  );
  consent("founder", -1, x.founder, x.listed ? 0.3 : 0.2);
  for (const [key, h] of Object.entries(x.holders)) {
    const id = +key;
    if (
      id === buyer ||
      id === owner(g) ||
      id === g.companies.length ||
      e.firms[id]?.book.failed != null ||
      h.cost > c.price * h.qty
    )
      continue;
    consent("company", id, h.qty, h.qty * 2 > outstanding(x) ? 0.45 : 0.25);
  }
  const qty = c.qty - left,
    amount = qty * c.price;
  const reason =
    qty < c.minimum
      ? "売主の同意が最低取得数に届きません"
      : amount > b.balance[A.Cash]
        ? "買収資金が不足しています"
        : "";
  return {
    reference,
    premium,
    qty,
    amount,
    reason,
    sellers,
    ratio: percent(x, qty + (x.holders[buyer]?.qty ?? 0)),
  };
}
function acquire(g: Game, id: number, c: Offer, q = offerQuote(g, c, id)) {
  check(!q.reason, q.reason);
  const e = g.economy,
    x = e.exchange![c.target];
  for (const s of q.sellers) {
    const paid = s.qty * c.price;
    if (s.kind === "fund") {
      x.funds[s.id] -= s.qty;
      e.investors[s.id].budget += paid;
    } else if (s.kind === "founder") {
      x.founder -= s.qty;
      x.founderCash += paid;
    } else {
      sellHolding(bookOf(g, s.id), x.holders[s.id], s.qty, paid);
      sync(g, s.id);
    }
  }
  post(bookOf(g, id), A.Securities, A.Cash, q.amount);
  const h = (x.holders[id] ??= { qty: 0, cost: 0, realized: 0, income: 0 });
  h.qty += q.qty;
  h.cost += q.amount;
  sync(g, id);
  if (x.listed) print(g, c.target, g.week, c.price, q.qty);
  const text =
    (g.companies[id]?.name ?? g.name) +
    "が" +
    (g.companies[c.target]?.name ?? g.name) +
    "の株式を" +
    (x.listed ? "公開買付" : "相対交渉") +
    "で取得（" +
    shares(x, q.qty) +
    "株・" +
    q.amount +
    "万円、" +
    equityRelationship(x, id) +
    "）";
  milestone(x, g.week, text, { passive: true });
  milestone(e.exchange![id], g.week, text, { target: c.target });
}
function dealing(g: Game, id: number, c: StockCommand) {
  const e = g.economy,
    x = e.exchange![id],
    f = e.firms[id],
    b = bookOf(g, id);
  const qty = c.qty ?? (c.type === "ipo" ? 9 : 10);
  check(
    Number.isSafeInteger(qty) && qty > 0 && qty <= 1000000,
    "数量は1〜100万の整数です",
  );
  check(b.failed == null, "倒産した企業は操作できません");
  if (c.type === "acquire") return acquire(g, id, c);
  if ("target" in c) {
    const y = e.exchange![c.target];
    check(
      Number.isInteger(c.target) &&
        c.target !== id &&
        y?.listed &&
        bookOf(g, c.target).failed == null,
      "取引対象を確認してください",
    );
    const buy = c.type === "buy",
      price = quoteStock(y, buy, g.week, qty),
      amount = price * qty;
    const h = (y.holders[id] ??= { qty: 0, cost: 0, realized: 0, income: 0 });
    if (buy) {
      check(!blocked(g, id, c.target), "循環所有はできません");
      check(b.balance[A.Cash] >= amount, "購入資金が不足しています");
      allocate(g, y, qty, price, false);
      post(b, A.Securities, A.Cash, amount);
      const before = equityRelationship(y, id);
      h.qty += qty;
      const after = equityRelationship(y, id);
      if (before !== after && h.qty * 5 >= outstanding(y)) {
        const text =
          (g.companies[id]?.name ?? g.name) +
          "が" +
          (g.companies[c.target]?.name ?? g.name) +
          "に市場買付で出資（" +
          after +
          "）";
        milestone(y, g.week, text, { passive: true });
        milestone(x, g.week, text, { target: c.target });
      }
      h.cost += amount;
    } else {
      check(h.qty >= qty, "保有株数が不足しています");
      allocate(g, y, qty, price, true);
      sellHolding(b, h, qty, amount);
    }
    print(g, c.target, g.week, price, qty);
    sync(g, id);
    return;
  }
  if (c.type === "ipo") {
    check(
      !x.listed && listingFor(g, id).every(([, v, min]) => v >= min),
      "上場条件を確認してください",
    );
  } else check(x.listed, "上場が必要です");
  const indexBefore = indexPosition(g, id);
  switch (c.type) {
    case "ipo":
    case "issue": {
      const ipo = c.type === "ipo",
        reference = ipo ? ipoReference(g, id) : Math.round(x.price),
        price = c.price ?? reference;
      check(
        Number.isSafeInteger(price) &&
          price >= Math.ceil(reference * 0.7) &&
          price <= Math.min(1000000, reference * 1.2),
        "発行価格は基準の70〜120%です",
      );
      check(
        qty <= outstanding(x) && x.issued + qty <= 1000000,
        "発行数は流通株数以下・発行後100万取引単位以内です",
      );
      allocate(g, x, qty, price, true, reference);
      post(b, A.Cash, A.Capital, qty * price);
      x.issued += qty;
      x.listed = true;
      if (ipo) {
        if (f) {
          f.business!.listed = g.week;
          f.business!.proceeds = qty * price;
        } else {
          e.listed = g.week;
          e.proceeds = qty * price;
        }
        disclose(x, b, cutoff(g.week), true);
        const last = b.quarters.findLast(
          (r) => r[A.Count + 1] <= cutoff(g.week),
        );
        if (last && last[A.Count] > 0)
          publishQuarter(g, id, last, g.week, true);
        if (c.guidance) publishGuidance(g, id, c.guidance);
      }
      x.adjustment = (x.adjustment ?? 0) + qty * price;
      print(g, id, g.week, price, qty);
      milestone(
        x,
        g.week,
        (ipo ? "IPO " : "公募増資 ") +
          shares(x, qty) +
          "株 × " +
          sharePrice(x, price),
      );
      break;
    }
    case "buyback": {
      const price = quoteStock(x, true, g.week, qty);
      check(b.balance[A.Cash] >= qty * price, "買付資金が不足しています");
      allocate(g, x, qty, price, false);
      x.treasury += qty;
      post(b, A.Treasury, A.Cash, qty * price);
      x.adjustment = (x.adjustment ?? 0) - qty * price;
      print(g, id, g.week, price, qty);
      milestone(x, g.week, "自社株買い " + shares(x, qty) + "株");
      break;
    }
    case "cancel": {
      check(qty <= x.treasury, "自己株式が不足しています");
      const cost = Math.round((b.balance[A.Treasury] * qty) / x.treasury);
      post(b, A.Retained, A.Treasury, cost);
      x.treasury -= qty;
      x.issued -= qty;
      milestone(x, g.week, "自己株式消却 " + shares(x, qty) + "株");
      break;
    }
    case "dividend":
      distribute(g, id, c.qty == null ? 10 : qty * outstanding(x));
      break;
    case "merge":
    case "split": {
      check(qty >= 2 && qty <= 10, "倍率は2〜10倍です");
      const m = c.type === "split" ? qty : 1 / qty;
      const scale = (n: number) => {
        const v = c.type === "split" ? n * qty : n / qty;
        check(
          Number.isInteger(v) && v <= 1000000,
          "端株が発生するか、100万取引単位を超えます",
        );
        return v;
      };
      check(
        x.price / m >= 1 && x.price / m <= 1000000,
        "変更後の株価が範囲外です",
      );
      x.issued = scale(x.issued);
      x.treasury = scale(x.treasury);
      x.founder = scale(x.founder);
      x.funds = x.funds.map(scale);
      for (const h of Object.values(x.holders)) h.qty = scale(h.qty);
      for (const r of [...(x.archive ?? []), ...x.bars]) {
        r.open /= m;
        r.high /= m;
        r.low /= m;
        r.close /= m;
        r.volume *= m;
      }
      for (const d of x.payouts) d.per /= m;
      x.price /= m;
      if (f) f.price = x.price;
      else g.stock = x.price;
      milestone(
        x,
        g.week,
        c.type === "split" ? "1株 → " + qty + "株" : qty + "株 → 1株",
      );
      break;
    }
  }
  if (c.type !== "dividend") {
    const split = c.type === "split" || c.type === "merge";
    reweightStockIndex(g, id, indexBefore, split);
    reweightSectorIndex(g, id, indexBefore, split);
  }
  sync(g, id);
}
function capacity(
  g: Game,
  x: Stock,
  price: number,
  toFunds: boolean,
  reference?: number,
) {
  return x.funds.map((held, i) => {
    if (!toFunds) return held;
    const { budget, profile: p } = g.economy.investors[i];
    if (!reference || !p) return Math.floor(budget / price);
    if (price > reference * (0.96 + 0.24 * p.risk)) return 0;
    const value = budget + held * reference;
    return Math.max(
      0,
      Math.floor(
        Math.min(
          budget - value * p.reserve,
          value * p.maxPosition - held * reference,
        ) / price,
      ),
    );
  });
}
export function tradeRoom(g: Game, x: Stock, buy: boolean, qty: number) {
  requirePlayableMoneyWorld(g);
  legacyStock(x);
  const price = quoteStock(x, buy, g.week, qty);
  const own = buy
    ? Math.floor(g.cash / price)
    : (x.holders[owner(g)]?.qty ?? 0);
  return Math.min(own, total(capacity(g, x, price, !buy)));
}
function allocate(
  g: Game,
  x: Stock,
  qty: number,
  price: number,
  toFunds: boolean,
  reference?: number,
) {
  const e = g.economy;
  const capacities = capacity(g, x, price, toFunds, reference);
  const counts = allocateStockCapacity(capacities, qty);
  check(
    counts,
    toFunds
      ? "投資家の買付余力が不足しています"
      : "売り出し株数が不足しています",
  );
  counts.forEach((n, i) => {
    const delta = toFunds ? n : -n;
    x.funds[i] += delta;
    e.investors[i].budget -= delta * price;
  });
}
export function quoteStock(x: Stock, buy: boolean, week: number, qty = 1) {
  const r = x.bars.at(-1);
  const price = r?.week === week ? (x.bars.at(-2)?.close ?? r.open) : x.price;
  if(resolveMoneyUnit(x.moneyUnit)==="JPY"){
    const t=nativeTerms(x),rev=yenCapitalRevision(x,week),prior=x.bars.at(-2);
    // A pre-split bar is not a quote in the new capital units, even if the
    // split and trade occur in the same week. Historical prices remain actual.
    const reference=r?.week===week&&(r.revision??0)===rev
      ?(prior&&(prior.revision??0)===rev?prior.close:r.open):x.price;
    assertYenStockPrice(t,x.price);check(assertMoney(reference)>0,"円株式の見積基準が不正です");
    if(!Number.isSafeInteger(qty)||qty<1||qty>x.issued||
        x.funds.some(n=>!Number.isSafeInteger(n)||n<0)||sumMoney(x.funds)>x.issued)
      throw Error("円株式の数量が不正です");
    const impact=0.01+Math.min(0.19,(Math.max(0,qty-5)/Math.max(1,sumMoney(x.funds)))*0.15);
    return boundedYenQuote(t,reference*(1+(buy?impact:-impact)),buy?"ceil":"floor");
  }
  const impact =
    0.01 +
    Math.min(0.19, (Math.max(0, qty - 5) / Math.max(1, total(x.funds))) * 0.15);
  return Math.max(
    1,
    Math.min(
      1000000,
      buy ? Math.ceil(price * (1 + impact)) : Math.floor(price * (1 - impact)),
    ),
  );
}
/** Only synthetic explicit yen worlds may exercise the direct stock order
 * boundary until all capital and consolidated bookkeeping is connected. */
function nativeOrderAuthority(g:Game,id:number) {
  const a=auditYenEquity(g),home=g.companies.length;
  check(Number.isSafeInteger(g.week)&&g.week>=1,"円株式の取引週が不正です");
  const stopped=new Set(a.books.flatMap((b,i)=>b.failed!=null||b.closed?[i]:[]));
  check((id===home||g.economy.firms[id]?.business?.direct===true)&&
    groupAuthority(a.stocks,ownershipGraph(a.stocks),home,id,stopped).mayDirect,
    "直接経営できる法人のみ株式取引できます");
  return a;
}
function privateYenReference(g:Game,id:number,x:Stock,b:Book) {
  const n=outstanding(x),t=nativeTerms(x);
  check(n>0,"流通株式がありません");
  const rows=closedStatements(b,13).filter(r=>r.moneyUnit==="JPY"&&r.complete===true&&r.last<g.week).slice(0,4);
  const net=equity(b.balance,"JPY");
  if(!rows.length)return boundedYenQuote(t,Math.max(0,net)/n);
  const weeks=rows.length*13,annual=sumMoney(rows.map(r=>r.net))/weeks*52;
  const growth=rows[1]&&rows[0].first===rows[1].last+1&&rows[1].sales>0
    ? rows[0].sales/rows[1].sales-1 : 0;
  return fairYenStockPrice(t,net/n,annual/n,growth);
}
function yenOfferPlan(g:Game,c:Offer,buyer:number) {
  const a=nativeOrderAuthority(g,buyer),x=a.stocks[c.target],b=a.books[buyer],target=a.books[c.target];
  check(Number.isSafeInteger(c.target)&&x&&target&&target.failed==null&&!target.closed&&
    !blocked(g,buyer,c.target),"自己取得・循環所有・無断の支配移転はできません");
  const terms=nativeTerms(x);
  assertYenStockPrice(terms,c.price);
  if(x.listed)check(Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=g.week,"円株式の約定週が不正です");
  const reference=x.listed?x.price:privateYenReference(g,c.target,x,target);
  check([c.qty,c.minimum].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1000000)&&
    c.minimum<=c.qty&&c.price>=reference,"買付価格は基準以上、最低取得数は希望数以内です");
  const premium=c.price/reference-1;
  const sellers:{kind:"founder"|"fund"|"company";id:number;qty:number}[]=[];
  let left=c.qty;
  const consent=(kind:typeof sellers[number]["kind"],id:number,n:number,required:number)=>{
    if(n<=0||!left||premium+1e-9<required)return;
    const qty=Math.min(n,left);sellers.push({kind,id,qty});left-=qty;
  };
  x.funds.forEach((n,i)=>consent("fund",i,n,0.03+0.22*(g.economy.investors[i].profile?.risk??0.5)));
  consent("founder",-1,x.founder,x.listed?0.3:0.2);
  for(const [key,h] of Object.entries(x.holders)){
    const id=+key;
    if(id===buyer||id===owner(g)||id===g.companies.length||a.books[id].failed!=null||a.books[id].closed||
      h.cost>yenStockAmount(terms,c.price,h.qty))continue;
    consent("company",id,h.qty,h.qty*2>outstanding(x)?0.45:0.25);
  }
  const qty=c.qty-left,amount=yenStockAmount(terms,c.price,qty);
  return {reference,premium,qty,amount,sellers,
    reason:qty<c.minimum?"売主の同意が最低取得数に届きません":amount>b.balance[A.Cash]?"買収資金が不足しています":"",
    ratio:percent(x,qty+(x.holders[buyer]?.qty??0))};
}
/** Native revisions are actual noncash capital actions. They do not
 * reconstruct the intervening trades or issuance history. */
function yenCapitalRevision(x:Stock,week:number){
  const events=x.capitalRevisions??[],rev=x.capitalRevision??0;
  check(Number.isSafeInteger(week)&&week>=1&&Number.isSafeInteger(rev)&&rev>=0&&
    Array.isArray(events)&&events.length===rev,"円株式の資本revisionが不正です");
  for(const [i,e] of events.entries()){
    check(e.revision===i+1&&Number.isSafeInteger(e.week)&&e.week>=1&&e.week<=week&&
      (i===0||events[i-1].week<=e.week)&&(e.type==="split"||e.type==="merge")&&
      Number.isSafeInteger(e.multiple)&&e.multiple>=2&&e.multiple<=10,
      "円株式の資本revisionが不正です");
    for(const t of [e.before,e.after]){
      assertYenStockPrice(t,t.price);
      check(Number.isSafeInteger(t.treasury)&&t.treasury>=0&&t.treasury<t.issued,"円株式の資本revisionが不正です");
    }
    const a=e.type==="split"?e.before:e.after,b=e.type==="split"?e.after:e.before,m=BigInt(e.multiple);
    check(a.lot===b.lot&&a.lot===(x.lot??1)&&BigInt(a.issued)*m===BigInt(b.issued)&&
      BigInt(a.treasury)*m===BigInt(b.treasury)&&BigInt(b.price)*m===BigInt(a.price),
      "円株式の資本revisionが不一致です");
  }
  return rev;
}
function validYenRevisionWeek(x:Stock,r:number,week:number,rev:number){
  const events=x.capitalRevisions??[];
  return Number.isSafeInteger(r)&&r>=0&&r<=rev&&
    (r===0||week>=events[r-1].week)&&(r===rev||week<=events[r].week);
}
function validateYenCandles(x:Stock,week:number){
  const rev=yenCapitalRevision(x,week);
  check(rev===0||x.capitalRevisions!.at(-1)!.week<=x.quoteWeek!,"円株式の資本revision時点が不正です");
  const valid=(r:Candle)=>{
    check(Number.isSafeInteger(r.week)&&r.week>=1&&r.week<=week&&
      Number.isSafeInteger(r.volume)&&r.volume>=0&&validYenRevisionWeek(x,r.revision??0,r.week,rev),
      "円株式の価格履歴が不正です");
    // Prices are actual at their former lot/issuance, not a current cap.
    for(const p of [r.open,r.high,r.low,r.close])check(assertMoney(p)>0,"円株式の価格履歴が不正です");
    check(r.low<=Math.min(r.open,r.close)&&r.high>=Math.max(r.open,r.close),"円株式のOHLCが不正です");
  };
  check(x.bars.length<=104,"円株式の価格履歴が不正です");
  const ordered=(a:Candle,b:Candle)=>(a.revision??0)<=(b.revision??0)&&
    (a.week<b.week||a.week===b.week&&(a.revision??0)<(b.revision??0));
  for(const rows of [x.bars,x.archive??[]])for(let i=0;i<rows.length;i++){
    valid(rows[i]);check(i===0||ordered(rows[i-1],rows[i]),"円株式の価格履歴が不正です");
  }
  const last=x.archive?.at(-1),first=x.bars[0];
  check(!last||!first||ordered(last,first),"円株式のアーカイブ履歴が不正です");
  const prev=x.bars.at(-1)??last;
  check(!prev||prev.week<=x.quoteWeek!,"円株式の実約定時点が不一致です");
  if(prev&&(prev.revision??0)===rev)check(prev.close===x.price,"円株式の実約定と価格が不一致です");
  else if(rev>0)check(x.capitalRevisions!.at(-1)!.after.price===x.price,"円株式の資本revisionと価格が不一致です");
  return rev;
}
function archiveYenCandle(x:Stock,next:Candle){
  const history=x.archive??=[],prev=history.at(-1);
  if(!prev||(prev.revision??0)!==(next.revision??0)||
    Math.floor((prev.week-1)/13)!==Math.floor((next.week-1)/13)){
    check(history.length<0xffffffff,"円株式のアーカイブ容量が不足しています");
    history.push({...next});return;
  }
  prev.week=next.week;
  if(!next.volume)return;
  if(!prev.volume)prev.open=prev.high=prev.low=next.open;
  prev.high=Math.max(prev.high,next.high);prev.low=Math.min(prev.low,next.low);
  prev.close=next.close;prev.volume=addMoney(prev.volume,next.volume);
}
function printYenOrder(g:Game,target:number,price:number,qty:number,ipo=false){
  const x=g.economy.exchange![target],terms=nativeTerms(x);
  assertYenStockPrice(terms,price);
  check(x.listed&&Number.isSafeInteger(g.week)&&g.week>=1&&
    (ipo?x.quoteWeek==null&&!x.bars.length&&!x.archive?.length:
     Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=g.week),
    "円株式の約定週が不正です");
  const rev=validateYenCandles(x,g.week);
  let row=x.bars.at(-1);
  if(!row||row.week!==g.week||(row.revision??0)!==rev){
    row={week:g.week,open:price,high:price,low:price,close:price,volume:0,...(rev?{revision:rev}:{})};
    x.bars.push(row);
    if(x.bars.length>104)archiveYenCandle(x,x.bars.shift()!);
  }
  if(!row.volume)row.open=row.high=row.low=price;
  row.volume=addMoney(row.volume,qty);row.high=Math.max(row.high,price);row.low=Math.min(row.low,price);
  row.close=x.price=price;x.quoteWeek=g.week;
  const f=g.economy.firms[target];
  if(f){
    f.price=price;
    const h=f.history.at(-1);
    if(h?.week===g.week)f.history[f.history.length-1]={...h,price};
  }else g.stock=price;
  validateYenCandles(x,g.week);
}
function nativeDividendOrder(state:Game,qty?:number):Game {
  const id=owner(state),a=nativeOrderAuthority(state,id),x=a.stocks[id],home=state.companies.length;
  check(x.listed,"上場が必要です");
  const amount=qty==null?100000:mulDivMoney(assertMoney(qty),outstanding(x),1,"floor");
  check(amount>0,"円配当額が不正です");
  const old=state.economy,e={...old,firms:old.firms.slice(),
    investors:old.investors.map(v=>({...v})),exchange:old.exchange!.slice()};
  const g={...state,economy:e,...(state.group?{group:{...state.group}}:{})};
  e.exchange[id]=structuredClone(x);
  const touched=new Set([id,...Object.keys(x.holders).filter(k=>x.holders[+k].qty>0).map(Number)]);
  for(const entity of touched)if(entity===home)g.book=structuredClone(a.books[entity]);else{
    const f=old.firms[entity];e.firms[entity]={...f,book:structuredClone(f.book)};
  }
  settleYenDividend(g,id,amount);
  return g;
}
/** Existing IPO eligibility, native yen money thresholds only. Closed actual
 * weeks must be continuous; no opening/forecast sales fill missing weeks. */
export function yenListingFor(g:Game,id=owner(g)){
  const a=nativeOrderAuthority(g,id),b=a.books[id],f=g.economy.firms[id];
  const founded=f?(f.foundedWeek??(f.founded-2026+1)*52):(g.playerFoundedWeek??1);
  const age=Math.max(0,g.week-founded);
  const weeks=closedStatements(b,1).filter(r=>r.first>=g.week-13&&r.last<g.week);
  const complete=weeks.length===13&&weeks.every((r,i)=>r.moneyUnit==="JPY"&&r.complete===true&&
    r.first===g.week-1-i&&r.last===r.first);
  const sales=complete?sumMoney(weeks.map(r=>r.sales)):undefined;
  const staff=f?g.economy.profiles.filter(p=>p.employer===id&&!p.retired).length:g.people.filter(p=>p.hired).length;
  const netCash=f?addMoney(b.balance[A.Cash],b.balance[A.Loan]):subtractMoney(g.cash,g.debt);
  return {age,staff,sales,netCash,eligible:Number.isSafeInteger(age)&&age>=13&&staff>=5&&sales!=null&&sales>=3000000&&netCash>=1000000};
}
function guardYenOutstandingChange(g:Game,id:number,next:number){
  const x=g.economy.exchange![id],n=outstanding(x);
  check(Number.isSafeInteger(next)&&next>0,"円株式の流通数が不正です");
  if(next===n)return;
  check(!g.group?.basis?.[id],"円建て連結取得原価の変更は未接続です");
  for(const h of Object.values(x.holders))if(h.qty){
    check(BigInt(h.qty)*5n<BigInt(n)&&BigInt(h.qty)*5n<BigInt(next),
      "円建て関連会社・支配持分の変更は未接続です");
  }
}
function checkYenTreasury(x:Stock,b:Book){
  const cost=b.balance[A.Treasury];check(assertMoney(cost)>=0&&(x.treasury===0?cost===0:cost>0),
    "自己株式の保有数と元帳簿価が不一致です");
}
/** Preserve investor preference/capacity model; actual cash transfers
 * use exact checked integer amounts, not the behavioral ratio estimates. */
function yenIssueCapacity(g:Game,x:Stock,price:number,reference:number){
  const terms=nativeTerms(x);
  return x.funds.map((held,i)=>{
    const v=g.economy.investors[i],p=v.profile,limit=Math.floor(v.budget/price);
    if(!p)return limit;
    check([p.risk,p.reserve,p.maxPosition].every(n=>Number.isFinite(n)&&n>=0&&n<=1),
      "円建て投資家の選好が不正です");
    if(price>reference*(0.96+0.24*p.risk))return 0;
    const heldValue=yenStockAmount(terms,reference,held),value=addMoney(v.budget,heldValue);
    return Math.max(0,Math.min(limit,Math.floor(Math.min(
      v.budget-value*p.reserve,value*p.maxPosition-heldValue)/price)));
  });
}
function nativeIssueOrder(state:Game,c:{type:"ipo"|"issue";qty?:number;price?:number;guidance?:FinancialResult}):Game{
  const id=owner(state),a=nativeOrderAuthority(state,id),old=state.economy,home=state.companies.length,
    x=a.stocks[id],b=a.books[id],ipo=c.type==="ipo",qty=c.qty??(ipo?9:10);
  checkYenTreasury(x,b);
  check(ipo?!x.listed&&yenListingFor(state,id).eligible:x.listed,"上場条件を確認してください");
  if(ipo)check(x.quoteWeek==null&&!x.bars.length&&!x.archive?.length&&x.report==null&&
    !x.outlook?.actuals.length&&!x.outlook?.guidance.length&&!x.outlook?.consensus.length&&
    !x.outlook?.surprises.length&&!x.outlook?.reviews.length&&!x.publicFinancials?.length&&!x.publicSegments?.length,
    "IPO前の公表情報が不正です");
  else check(Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=state.week,"円株式の約定週が不正です");
  const n=outstanding(x);
  check(Number.isSafeInteger(qty)&&qty>0&&qty<=n&&qty<=1000000&&addMoney(x.issued,qty)<=1000000,
    "発行数は流通株数以下・発行後100万取引単位以内です");
  const terms={issued:addMoney(x.issued,qty),lot:x.lot??1};
  const reference=ipo?privateYenReference(state,id,x,b):x.price,price=c.price??reference;
  assertYenStockPrice(terms,price);
  check(BigInt(price)*10n>=BigInt(reference)*7n&&BigInt(price)*10n<=BigInt(reference)*12n,
    "発行価格は基準の70〜120%です");
  guardYenOutstandingChange(state,id,addMoney(n,qty));
  const counts=allocateStockCapacity(yenIssueCapacity(state,x,price,reference),qty);
  check(counts,"投資家の買付余力が不足しています");
  const amount=yenStockAmount(terms,price,qty);
  const e={...old,firms:old.firms.slice(),investors:old.investors.map(v=>({...v})),exchange:old.exchange!.slice()},
    g={...state,economy:e},y=e.exchange[id]=structuredClone(x);
  let issuer:Book;
  if(id===home)issuer=g.book=structuredClone(b);else{
    const f=old.firms[id];
    check(f.business,"円株式の実事業法人が不正です");
    issuer=structuredClone(b);
    e.firms[id]={...f,book:issuer,business:{...f.business},history:f.history.slice()};
  }
  for(const [i,count] of counts.entries())if(count){
    const cost=yenStockAmount(terms,price,count);
    e.investors[i].budget=subtractMoney(e.investors[i].budget,cost);
    check(e.investors[i].budget>=0,"投資家の買付余力が不足しています");
    y.funds[i]=addMoney(y.funds[i],count);
  }
  post(issuer,A.Cash,A.Capital,amount);
  y.issued=terms.issued;y.listed=true;
  y.adjustment=addMoney(ipo?0:y.adjustment??0,amount);
  if(id===home){
    g.cash=issuer.balance[A.Cash];
    e.investors.forEach((v,i)=>v.shares=y.funds[i]);
  }else e.firms[id].assets=assets(issuer.balance,"JPY");
  if(ipo){
    if(id===home){e.listed=g.week;e.proceeds=amount;}
    else{e.firms[id].business!.listed=g.week;e.firms[id].business!.proceeds=amount;}
    // Native publication excludes this period's IPO proceeds from the actual
    // closed financial statements and does not use the old annualized report.
    const last=issuer.quarters.findLast(r=>r[A.Count]>0&&r[A.Count+1]<g.week);
    if(last)publishQuarter(g,id,last,g.week,true);
    if(c.guidance)publishGuidance(g,id,c.guidance,"JPY");
  }
  printYenOrder(g,id,price,qty,ipo);
  milestone(y,g.week,(ipo?"IPO ":"公募増資 ")+shares(y,qty)+"株 × "+sharePrice(y,price));
  const spent=counts.map((count,i)=>subtractMoney(old.investors[i].budget,e.investors[i].budget));
  check(sumMoney(spent)===amount&&subtractMoney(issuer.balance[A.Cash],b.balance[A.Cash])===amount,
    "円新株発行の現金総額が不一致です");
  checkYenTreasury(y,issuer);auditYenEquity(g);
  reweightStockIndex(g,id,indexPosition(state,id));reweightSectorIndex(g,id,indexPosition(state,id));
  return g;
}
/** Actual issuer repurchases and cancellations use the real Treasury
 * ledger. A cancellation is not a second payout or an executed trade. */
function nativeTreasuryOrder(state:Game,type:"buyback"|"cancel",qty=10):Game {
  const id=owner(state),a=nativeOrderAuthority(state,id),old=state.economy,home=state.companies.length,
    x=a.stocks[id],b=a.books[id],n=outstanding(x),terms=nativeTerms(x);
  check(x.listed,"上場が必要です");
  check(Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=state.week,"円株式の約定週が不正です");
  check(Number.isSafeInteger(qty)&&qty>0&&qty<=1000000&&n>0,"数量は1〜100万の整数・流通株数は正数です");
  checkYenTreasury(x,b);validateYenCandles(x,state.week);
  let amount:number,price:number|undefined,counts:number[]|undefined;
  if(type==="buyback"){
    guardYenOutstandingChange(state,id,subtractMoney(n,qty));
    price=quoteStock(x,true,state.week,qty);
    amount=yenStockAmount(terms,price,qty);
    check(b.balance[A.Cash]>=amount,"買付資金が不足しています");
    counts=allocateStockCapacity(x.funds,qty);
    check(counts,"売り出し株数が不足しています");
  }else{
    check(qty<=x.treasury,"自己株式が不足しています");
    amount=qty===x.treasury?b.balance[A.Treasury]:mulDivMoney(b.balance[A.Treasury],qty,x.treasury,"round");
  }
  const e={...old,firms:old.firms.slice(),investors:old.investors.map(v=>({...v})),exchange:old.exchange!.slice()},
    g={...state,economy:e},y=e.exchange[id]=structuredClone(x);
  let issuer:Book;
  if(id===home)issuer=g.book=structuredClone(b);else{
    const f=old.firms[id];check(f.business,"円株式の実事業法人が不正です");
    issuer=structuredClone(b);
    e.firms[id]={...f,book:issuer,history:f.history.slice()};
  }
  if(type==="buyback"){
    for(const [i,count] of counts!.entries())if(count){
      const received=yenStockAmount(terms,price!,count);
      e.investors[i].budget=addMoney(e.investors[i].budget,received);
      y.funds[i]=subtractMoney(y.funds[i],count);
    }
    y.treasury=addMoney(y.treasury,qty);
    post(issuer,A.Treasury,A.Cash,amount);
    y.adjustment=subtractMoney(y.adjustment??0,amount);
    printYenOrder(g,id,price!,qty);
    milestone(y,g.week,"自社株買い "+shares(y,qty)+"株");
    check(subtractMoney(b.balance[A.Cash],issuer.balance[A.Cash])===amount&&
      subtractMoney(issuer.balance[A.Treasury],b.balance[A.Treasury])===amount&&
      sumMoney(e.investors.map((v,i)=>subtractMoney(v.budget,old.investors[i].budget)))===amount&&
      outstanding(y)===subtractMoney(n,qty)&&y.issued===x.issued,
      "円自社株買いの現金・株数が不一致です");
  }else{
    post(issuer,A.Retained,A.Treasury,amount);
    y.treasury=subtractMoney(y.treasury,qty);y.issued=subtractMoney(y.issued,qty);
    assertYenStockPrice(nativeTerms(y),y.price);
    // This is a genuine capital snapshot, not a price execution. Keep the
    // current price and every original historical candle/payout as-is.
    y.quoteWeek=g.week;
    milestone(y,g.week,"自己株式消却 "+shares(y,qty)+"株");
    check(outstanding(y)===n&&issuer.balance[A.Cash]===b.balance[A.Cash]&&
      sumMoney(e.investors.map((v,i)=>subtractMoney(v.budget,old.investors[i].budget)))===0&&
      subtractMoney(b.balance[A.Treasury],issuer.balance[A.Treasury])===amount&&
      subtractMoney(issuer.balance[A.Retained],b.balance[A.Retained])===amount,
      "円自己株式消却の簿価・株数が不一致です");
  }
  if(id===home){g.cash=issuer.balance[A.Cash];e.investors.forEach((v,i)=>v.shares=y.funds[i]);}
  else e.firms[id].assets=assets(issuer.balance,"JPY");
  checkYenTreasury(y,issuer);auditYenEquity(g);
  reweightStockIndex(g,id,indexPosition(state,id));reweightSectorIndex(g,id,indexPosition(state,id));
  return g;
}
function nativeSplitOrder(state:Game,type:"split"|"merge",multiple=2):Game {
  const id=owner(state),a=nativeOrderAuthority(state,id),home=state.companies.length,old=state.economy,
    x=a.stocks[id],book=a.books[id],split=type==="split";
  check(x.listed,"上場が必要です");
  check(Number.isSafeInteger(multiple)&&multiple>=2&&multiple<=10,"倍率は2〜10倍です");
  check(Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=state.week,"円株式の約定週が不正です");
  checkYenTreasury(x,book);
  const rev=validateYenCandles(x,state.week);
  const graph=ownershipGraph(a.stocks),scope=new Set(subsidiaries(graph,home)),basis=state.group?.basis?.[id];
  if(scope.has(id)){
    const parent=graph.parent.get(id),h=parent==null?undefined:x.holders[parent];
    check(basis&&h&&basis.parent===parent&&basis.ratio===votingRatio(x,parent!)&&
      basis.cost===h.cost&&basis.realized===h.realized,"円株式の連結取得原価と所属が不一致です");
  }else check(!basis,"円株式の連結取得原価と所属が不一致です");
  const scale=(n:number)=>{
    check(Number.isSafeInteger(n)&&n>=0&&(split||n%multiple===0),"端株が発生するか、株数が不正です");
    const value=split?mulDivMoney(n,multiple,1,"floor"):n/multiple;
    check(value<=1000000,"端株が発生するか、100万取引単位を超えます");
    return value;
  };
  check(!split||x.price%multiple===0,"円整数で割り切れない株価です");
  const price=split?x.price/multiple:mulDivMoney(x.price,multiple,1,"floor");
  const terms={issued:scale(x.issued),lot:x.lot??1};
  assertYenStockPrice(terms,price);
  const y:Stock=structuredClone(x);
  y.issued=terms.issued;y.treasury=scale(x.treasury);y.founder=scale(x.founder);
  y.funds=x.funds.map(scale);
  for(const h of Object.values(y.holders))h.qty=scale(h.qty);
  y.price=price;
  check(outstanding(y)>0&&yenStockAmount(nativeTerms(x),x.price,x.issued)===yenStockAmount(terms,price,y.issued)&&
    yenMarketCap(x)===yenMarketCap(y),"円株式の発行総額・時価総額が不一致です");
  for(const [key,h] of Object.entries(x.holders))
    check(BigInt(h.qty)*BigInt(outstanding(y))===BigInt(y.holders[+key].qty)*BigInt(outstanding(x)),
      "円株式の議決権が不一致です");
  const snapshot=(z:Stock):YenCapitalSnapshot=>({issued:z.issued,treasury:z.treasury,price:z.price,lot:z.lot??1});
  check((y.capitalRevisions?.length??0)<0xffffffff,"円株式の資本revision容量が不足しています");
  y.capitalRevision=addMoney(rev,1);
  (y.capitalRevisions??=[]).push({revision:y.capitalRevision,week:state.week,type,multiple,before:snapshot(x),after:snapshot(y)});
  y.quoteWeek=state.week;
  milestone(y,state.week,split?"1株 → "+multiple+"株":multiple+"株 → 1株");
  validateYenCandles(y,state.week);
  const e={...old,firms:old.firms.slice(),exchange:old.exchange!.slice(),investors:old.investors.map(v=>({...v}))},
    g={...state,economy:e};
  e.exchange[id]=y;
  if(id===home){g.stock=price;e.investors.forEach((v,i)=>v.shares=y.funds[i]);}
  else e.firms[id]={...old.firms[id],price};
  // Noncash action: no ledger entries, no realized income, no actual
  // executed candle or payout rewriting. The immutable source stays intact.
  checkYenTreasury(y,book);auditYenEquity(g);
  reweightStockIndex(g,id,indexPosition(state,id),true);reweightSectorIndex(g,id,indexPosition(state,id),true);
  return g;
}
function nativeStockOrder(state:Game,c:StockCommand):Game {
  if(c.type==="split"||c.type==="merge")return nativeSplitOrder(state,c.type,c.qty??10);
  if(c.type==="buyback"||c.type==="cancel")return nativeTreasuryOrder(state,c.type,c.qty);
  if(c.type==="ipo"||c.type==="issue")return nativeIssueOrder(state,{...c,type:c.type});
  if(c.type==="dividend")return nativeDividendOrder(state,c.qty);
  check(c.type==="buy"||c.type==="sell"||c.type==="acquire","円株式の資本政策は未接続です");
  const id=owner(state),a=nativeOrderAuthority(state,id),target=c.target,x=a.stocks[target];
  check(Number.isSafeInteger(target)&&x&&target!==id&&a.books[target].failed==null&&!a.books[target].closed,
    "取引対象を確認してください");
  check(Number.isSafeInteger(c.qty)&&c.qty>0&&c.qty<=1000000,"数量は1〜100万の整数です");
  const corp={kind:"company",id} as const;
  let buys:EquityLeg[],sells:EquityLeg[],price:number,qty:number;
  if(c.type==="acquire"){
    const q=yenOfferPlan(state,c,id);check(!q.reason,q.reason);
    price=c.price;qty=q.qty;
    buys=[{party:corp,quantity:qty}];
    sells=q.sellers.map(s=>({party:s.kind==="founder"?{kind:"founder"}:{kind:s.kind,id:s.id},quantity:s.qty}));
  }else{
    check(x.listed,"取引対象を確認してください");
    const buy=c.type==="buy";qty=c.qty;price=quoteStock(x,buy,state.week,qty);
    const capacities=x.funds.map((held,i)=>buy?held:Math.floor(state.economy.investors[i].budget/price));
    const counts=allocateStockCapacity(capacities,qty);
    check(counts,buy?"売り出し株数が不足しています":"投資家の買付余力が不足しています");
    const legs:EquityLeg[]=counts.flatMap((quantity,i)=>quantity?[{party:{kind:"fund",id:i},quantity}]:[]);
    const company=[{party:corp,quantity:qty}];
    buys=buy?company:legs;sells=buy?legs:company;
  }
  return settleNativeEquityOrder(state,id,target,x,a,buys,sells,price,qty,c.type==="acquire");
}
function settleNativeEquityOrder(state:Game,id:number,target:number,x:Stock,a:ReturnType<typeof auditYenEquity>,
  buys:EquityLeg[],sells:EquityLeg[],price:number,qty:number,acquire:boolean,groupSeller?:number):Game{
  const ownership=planYenOwnershipTransfer(state,target,buys,sells,groupSeller);
  const old=state.economy,home=state.companies.length,e={...old,firms:old.firms.slice(),
    investors:old.investors.map(v=>({...v})),exchange:old.exchange!.slice()};
  const g={...state,economy:e};
  e.exchange[target]=structuredClone(x);
  if(acquire)e.exchange[id]=structuredClone(a.stocks[id]);
  const touched=new Set([target,...[...buys,...sells].flatMap(l=>l.party.kind==="company"?[l.party.id]:[])]);
  for(const i of touched)if(i===home)g.book=structuredClone(a.books[i]);else{
    const f=old.firms[i];e.firms[i]={...f,book:structuredClone(f.book),history:f.history.slice()};
  }
  const result=settleYenEquityTransfer(g,{issuer:target,price,buys,sells});
  commitYenOwnershipTransfer(state,g,ownership,result);
  if(x.listed)printYenOrder(g,target,price,qty);
  if(acquire){
    const y=e.exchange[target],text=(g.companies[id]?.name??g.name)+"が"+(g.companies[target]?.name??g.name)+
      "の株式を"+(y.listed?"公開買付":"相対交渉")+"で取得（"+shares(y,qty)+"株・"+result.amount+"円、"+equityRelationship(y,id)+"）";
    milestone(y,g.week,text,{passive:true});milestone(e.exchange[id],g.week,text,{target});
  }
  return g;
}
/** Existing group-sale authority is structural, unlike entering a company's
 * direct stock-trading view. Only the real parent can sell its own shares. */
export function nativeGroupSale(state:Game,target:number,qty:number):Game{
  const {a,graph,scope}=auditYenGroupBasis(state),home=state.companies.length,
    parent=graph.parent.get(target),x=a.stocks[target];
  check(Number.isSafeInteger(target)&&scope.has(target)&&parent!=null&&x&&state.economy.firms[target]?.business&&
    Number.isSafeInteger(qty)&&qty>0&&qty<=1000000&&qty<=(x.holders[parent]?.qty??0),"円グループ持株売却の対象・数量が不正です");
  const stopped=new Set(state.economy.firms.flatMap((f,i)=>
    f.book.failed!=null||f.book.closed||f.business?.absorbed?[i]:[]));
  if(state.book?.failed!=null||state.book?.closed)stopped.add(home);
  const affected=new Set([target,...subsidiaries(graph,target)]);
  check(groupAuthority(a.stocks,graph,home,target,stopped).maySupervise&&
    groupAuthority(a.stocks,graph,home,parent,stopped).mayDirect&&
    !state.group?.loans.some(l=>l.amount&&(affected.has(l.from)||affected.has(l.to))),
    "先に貸付を精算し直接親会社の権限を確認してください");
  const terms=nativeTerms(x);
  const price=x.listed?quoteStock(x,false,state.week,qty):
    boundedYenQuote(terms,mulDivMoney(privateYenReference(state,target,x,a.books[target]),9,10,"round"));
  assertYenStockPrice(terms,price);
  let counts:number[]|undefined;
  if(x.listed)counts=allocateStockCapacity(state.economy.investors.map(v=>mulDivMoney(v.budget,1,price,"floor")),qty);
  else {
    check(x.quoteWeek==null&&!x.bars.length&&!x.archive?.length,"非上場の公表株価履歴が不正です");
    let left=qty;
    counts=state.economy.investors.map(v=>{
      const position=v.profile?.maxPosition??0.1;
      check(Number.isFinite(position)&&position>=0&&position<=1,"円相対売却の投資家条件が不正です");
      const n=Math.min(left,Math.floor(v.budget*position/price),mulDivMoney(v.budget,1,price,"floor"));
      left=subtractMoney(left,n);return n;
    });
    check(left===0,"引受資金不足");
  }
  check(counts,"投資家の買付余力が不足しています");
  const buys:EquityLeg[]=counts.flatMap((quantity,i)=>quantity?[{party:{kind:"fund",id:i},quantity}]:[]),
    sells:EquityLeg[]=[{party:{kind:"company",id:parent},quantity:qty}];
  const g=settleNativeEquityOrder(state,parent,target,x,a,buys,sells,price,qty,false,parent),e=g.economy;
  const text=(state.companies[target]?.name??state.name)+" 株式売却 "+qty+"単位・"+yenStockAmount(terms,price,qty)+"円";
  for(const i of [parent,target]){
    const x=e.exchange![i]={...e.exchange![i],capitalHistory:[...(e.exchange![i].capitalHistory??[])]};
    x.capitalHistory!.push({week:g.week,text,passive:true});
  }
  g.news=[{key:"group:"+g.week+"/"+[parent,target].join("-")+"/"+e.exchange![parent].capitalHistory!.length,
    week:g.week,title:text,body:text,section:"企業",companies:[parent,target],
    relations:[parent===home?"自社":"その他"],importance:3},...(state.news??[])];
  return g;
}

export function stockOrder(state: Game, c: StockCommand) {
  if(state.moneyUnit==="JPY")return nativeStockOrder(state,c);
  legacyStockWorld(state);
  const id = owner(state),
    target = "target" in c ? c.target : id;
  check(
    Number.isInteger(target) && target >= 0 && target <= state.companies.length,
    "銘柄が見つかりません",
  );
  const old = state.economy;
  const g = {
    ...state,
    ...(state.group ? { group: structuredClone(state.group) } : {}),
    economy: {
      ...old,
      firms: old.firms.slice(),
      investors: old.investors.map((i) => ({ ...i })),
      exchange: old.exchange!.slice(),
      ...(old.stockIndex ? { stockIndex: { ...old.stockIndex } } : {}),
    },
  };
  const e = g.economy;
  const x = (e.exchange![target] = structuredClone(e.exchange![target]));
  check(x, "銘柄が見つかりません");
  const touched = new Set([id, target]);
  if (c.type === "acquire" || c.type === "buy")
    e.exchange![id] = structuredClone(old.exchange![id]);
  if (c.type === "dividend" || c.type === "acquire")
    for (const key of Object.keys(x.holders)) touched.add(+key);
  for (const i of touched) {
    const f = e.firms[i];
    if (f)
      e.firms[i] = {
        ...f,
        book: structuredClone(f.book),
        business: { ...f.business! },
        history: f.history.slice(),
      };
    else g.book = structuredClone(state.book ?? playerBook(state));
  }
  if (
    c.type === "dividend" &&
    e.listed &&
    !x.listed &&
    id === g.companies.length
  ) {
    const before = indexPosition(g, id);
    x.listed = true;
    x.funds = e.investors.map((i) => i.shares);
    x.issued = x.founder + total(x.funds);
    reweightStockIndex(g, id, before);
    reweightSectorIndex(g, id, before);
  }
  dealing(g, id, c);
  e.investors.forEach((v, i) => (v.shares = e.exchange!.at(-1)!.funds[i]));
  return g;
}
export function capitalDecisions(g: Game, week: number) {
  legacyStockWorld(g);
  for (const { id, command: c } of proposals(g, week)) {
    if (c.type === "acquire") {
      if (blocked(g, id, c.target)) continue;
      const q = offerQuote(g, c, id);
      if (!q.reason) acquire(g, id, c, q);
    } else {
      if (c.type === "ipo" || c.type === "issue") {
        const x = g.economy.exchange![id],
          ref = x.listed ? Math.round(x.price) : ipoReference(g, id);
        if (total(capacity(g, x, c.price!, true, ref)) < c.qty!) continue;
      }
      dealing(g, id, c);
    }
  }
}
/** Native weekly auction: observe actual public events in a private draft,
 * generate the plan internally from that same week's state, then replay all
 * fund↔fund fills with local exact checks. Nothing externally supplied can
 * become a settlement; the actual world is committed only after final audit. */
function matchYenStocks(g:Game,w:number){
  check(g.moneyUnit==="JPY"&&Number.isSafeInteger(w)&&w>=1&&w===g.week,
    "円株式auctionの実週または通貨が不正です");
  const a=auditYenEquity(g),old=g.economy,home=g.companies.length,previous=old.auction;
  check(!previous||(previous.moneyUnit==="JPY"&&Number.isSafeInteger(previous.week)&&previous.week>=1&&
    previous.week<=w&&Number.isSafeInteger(previous.fills)&&previous.fills>=0),
    "円株式auctionの既存履歴が不正です");
  if(previous?.week===w)return;
  const e={...old,exchange:old.exchange!.slice(),firms:old.firms.slice(),investors:old.investors.slice()},
    draft={...g,economy:e},stopped=new Set<number>(),changedStocks=new Set<number>(),
    changedFirms=new Set<number>(),changedInvestors=new Set<number>();
  function stockDraft(id:number){
    if(!changedStocks.has(id)){e.exchange[id]=structuredClone(e.exchange[id]);changedStocks.add(id);}
    return e.exchange[id];
  }
  function investorDraft(id:number){
    if(!changedInvestors.has(id)){e.investors[id]={...e.investors[id]};changedInvestors.add(id);}
    return e.investors[id];
  }
  function firmDraft(id:number){
    if(id===home||changedFirms.has(id))return;
    const f=e.firms[id];e.firms[id]={...f,history:f.history.slice()};changedFirms.add(id);
  }
  for(const [id,original] of a.stocks.entries()){
    if(!original.listed)continue;
    const book=a.books[id],f=old.firms[id];
    if(book.failed!=null||book.closed||f?.business?.absorbed){
      stopped.add(id);
      if(book.failed!=null&&!book.closed&&!f?.business?.absorbed&&original.events[0]?.text!=="倒産・売買停止")
        event(stockDraft(id),w,"倒産・売買停止");
      continue;
    }
    // Publication is a true event independently of whether a trade follows.
    // No absent product data or incomplete closed quarter is filled in.
    const items=id===home?g.items:f?.business?.inventory?Object.values(f.business.inventory):undefined;
    let launchChanged=false;
    if(items){
      const value=issuerLaunchSignal(items,w),prior=original.releaseAttention?.value??0;
      check(Number.isFinite(value)&&Number.isFinite(prior),"円株式の発売観測が不正です");
      if(value!==prior){stockDraft(id).releaseAttention={week:w,value,change:value-prior};launchChanged=true;}
    }
    let published=false;
    if(w%13===0&&!original.outlook?.actuals.some(r=>r.moneyUnit==="JPY"&&r.last===w)){
      const actual=book.quarters.findLast(r=>r[A.Count+1]===w&&r[A.Count]>0);
      const observed=actual?closedStatements(book,13).find(r=>r.first===actual[A.Count]&&r.last===w&&
        r.complete===true&&r.observedWeeks===13):undefined;
      if(actual&&observed){
        const x=stockDraft(id);
        publishQuarter(draft,id,actual,w);
        published=!!x.outlook?.actuals.some(r=>r.moneyUnit==="JPY"&&r.last===w&&r.published===w);
        if(published){
          // Only actual current issuer weekly product sales observations are
          // eligible; old/incomplete product lists must not become public facts.
          if(f?.history.at(-1)?.week===w&&Array.isArray(f.products)&&f.products.every(i=>
            Number.isSafeInteger(i)&&i>=0&&Number.isSafeInteger(f.lastSales?.[i])&&f.lastSales[i]>=0&&
            Number.isSafeInteger(f.sold?.[i])&&f.sold[i]>=0))
            x.publicUnits=f.products.map(i=>[i,f.lastSales[i],f.sold[i]]);
          event(x,w,"四半期決算");
        }
      }
    }
    const ir=original.ir?.week===w;
    if(ir&&!original.irWeeks?.includes(w))(stockDraft(id).irWeeks??=[]).push(w);
    if((launchChanged||ir)&&e.exchange[id].outlook&&!published) {
      stockDraft(id);refreshExpectations(draft,id,w,false);
    }
  }
  const plan=planYenAuction(draft,w,stopped);
  const orders=new Map(plan.orders.map(o=>[o.investor+":"+o.target,{...o}]));
  for(const fill of plan.fills){
    const {issuer:id,buyer,seller,price,quantity,amount}=fill,x=e.exchange[id];
    check(Number.isSafeInteger(id)&&id>=0&&id<e.exchange.length&&x.listed&&!stopped.has(id)&&
      publicYenQuote(x,w)!=null&&Number.isSafeInteger(buyer)&&Number.isSafeInteger(seller)&&
      buyer>=0&&seller>=0&&buyer<e.investors.length&&seller<e.investors.length&&buyer!==seller&&
      Number.isSafeInteger(quantity)&&quantity>0&&yenStockAmount(nativeTerms(x),price,quantity)===amount,
      "円株式auctionの実約定が不正です");
    const bid=orders.get(buyer+":"+id),ask=orders.get(seller+":"+id);
    check(bid?.side==="buy"&&ask?.side==="sell"&&quantity<=bid.qty&&quantity<=ask.qty&&
      price<=bid.limit&&price>=ask.limit&&yenStockAuctionPrice(nativeTerms(x),a.stocks[id].price,bid.limit,ask.limit)===price,
      "円株式auctionの注文限度・価格・数量が不一致です");
    bid.qty=subtractMoney(bid.qty,quantity);ask.qty=subtractMoney(ask.qty,quantity);
    const pay=e.investors[buyer].budget,held=x.funds[seller];
    check(pay>=amount&&held>=quantity,"円株式auctionの実資金または保有株数が不足しています");
    const toWallet=addMoney(e.investors[seller].budget,amount),toHolding=addMoney(x.funds[buyer],quantity),
      fromWallet=subtractMoney(pay,amount),fromHolding=subtractMoney(held,quantity);
    const y=stockDraft(id);
    investorDraft(buyer).budget=fromWallet;investorDraft(seller).budget=toWallet;
    y.funds[buyer]=toHolding;y.funds[seller]=fromHolding;
    firmDraft(id);printYenOrder(draft,id,price,quantity);
  }
  const homeFunds=e.exchange[home].funds;
  for(const [i,v] of e.investors.entries())if(v.shares!==homeFunds[i])investorDraft(i).shares=homeFunds[i];
  check(e.investors.every((v,i)=>v.budget===plan.budgets[i])&&e.exchange.every((x,id)=>
    x.funds.length===plan.funds[id].length&&x.funds.every((q,i)=>q===plan.funds[id][i]))&&
    sumMoney(e.investors.map((v,i)=>subtractMoney(v.budget,old.investors[i].budget)))===0,
    "円株式auctionの計画と実決済が不一致です");
  check(draft.book===g.book&&e.firms.every((f,i)=>f.book===old.firms[i].book),
    "円株式auctionで法人帳簿が変更されています");
  auditYenEquity(draft);
  // Keep the outer Economy identity for the caller's weekly market loop.
  // No fills/no public event leave the original quote/history/wallet rows
  // intact; the actual auction observation alone makes this week idempotent.
  if(changedStocks.size)old.exchange=e.exchange;
  if(changedFirms.size)old.firms=e.firms;
  if(changedInvestors.size)old.investors=e.investors;
  if(draft.stock!==g.stock)g.stock=draft.stock;
  old.auction={moneyUnit:"JPY",week:w,fills:plan.fills.length};
}
export function matchStocks(g: Game, w: number) {
  if(g.moneyUnit==="JPY")return matchYenStocks(g,w);
  legacyStockWorld(g);
  const e = g.economy,
    stocks = e.exchange!;
  if (e.auction?.week === w) return;
  const auction = (e.auction = { week: w, fills: 0 });
  const halted = new Set<number>();
  for (const [id, x] of stocks.entries()) {
    if (!x.listed) continue;
    const b = bookOf(g, id);
    if (b.failed != null) {
      halted.add(id);
      if (x.events[0]?.text !== "倒産・売買停止") event(x, w, "倒産・売買停止");
      continue;
    }
    const value = issuerLaunchSignal(
      e.firms[id]
        ? Object.values(e.firms[id].business?.inventory ?? {})
        : g.items,
      w,
    );
    const priorValue = x.releaseAttention?.value ?? 0;
    const changed = value !== priorValue;
    if (changed)
      x.releaseAttention = { week: w, value, change: value - priorValue };
    if (w % 13 === 0 && x.report?.week !== w) {
      disclose(x, b, w);
      if (x.report?.week === w) {
        const f = e.firms[id];
        const actual = b.quarters.findLast((d) => d[A.Count + 1] === w);
        if (actual && w > 0) publishQuarter(g, id, actual, w);
        if (f)
          x.publicUnits = f.products.map((i) => [i, f.lastSales[i], f.sold[i]]);
        event(x, w, "四半期決算");
      }
    }
    if (x.ir?.week === w) {
      (x.irWeeks ??= []).push(w);
    }
    if ((changed || x.ir?.week === w) && x.outlook && x.report?.week !== w)
      refreshExpectations(g, id, w, false);
    bar(x, w);
  }
  auction.fills = clearMarket(e, w, halted, (id, price, qty) =>
    print(g, id, w, price, qty),
  );
  e.investors.forEach((v, i) => (v.shares = stocks.at(-1)!.funds[i]));
}
