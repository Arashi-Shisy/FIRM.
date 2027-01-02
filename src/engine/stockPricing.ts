import { assertMoney, MAX_MONEY, multiplyMoney, transactionAmount, mulDivMoney, addMoney, subtractMoney } from "./money";
// Stock settlement stays in whole trading units and integer 万円.
// The displayed share count is a separate scale, not a source of cash or equity.
const limit = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));
const lots = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];

export function initialStockTerms(
  bookEquity: number,
  units: number,
  premium = 1,
) {
  // Pick a familiar share-price scale around 1,000円 at book value. Use
  // logarithmic distance so the relative scaling error is balanced.
  const desired = (Math.max(1, bookEquity) * 10000) / Math.max(1, units) / 1000;
  const lot = lots.reduce((best, next) =>
    Math.abs(Math.log(next / desired)) < Math.abs(Math.log(best / desired))
      ? next
      : best,
  );
  const price = limit(
    Math.round(
      (Math.max(0, bookEquity) / Math.max(1, units)) * limit(premium, 0.8, 1.3),
    ),
    1,
    1000000,
  );
  return { lot, price };
}

// All terms are 万円 per trading unit; blend published estimates only when available.
// A loss discounts positive book equity rather than subtracting an unbounded
// multiple of negative earnings. Insolvent firms can still approach the floor.
function fairValue(bps: number, eps: number, growth: number, forecast?: {eps:number;weight:number}) {
  if (forecast) eps += (forecast.eps - eps) * limit(forecast.weight, 0, 0.65);
  let value: number;
  if (bps > 0) {
    value =
      eps >= 0
        ? bps * 0.75 + eps * 4
        : bps * limit(0.75 - 0.55 * (-eps / bps), 0.1, 0.75);
  } else {
    // Positive earnings may support a turnaround, but with a risk discount.
    value = Math.max(0, eps) * 2;
  }
  return value * (1 + limit(growth, -0.5, 0.5) * 0.3);
}
export function fairStockPrice(
  bps: number,
  eps: number,
  growth: number,
  forecast?: { eps: number; weight: number },
) {
  return limit(fairValue(bps,eps,growth,forecast),1,1000000);
}

// A percentage-only band plus Math.round traps integer quotes at 5.
// Allow one integer tick on low-priced shares without changing cash precision.
export function stockOrderTarget(reference: number, target: number) {
  const move = Math.max(1, reference * 0.08);
  return limit(target, Math.max(1, reference - move), reference + move);
}

export function stockAuctionPrice(reference: number, bid: number, ask: number) {
  const move = Math.max(1, reference * 0.1);
  return limit(
    Math.round((bid + ask) / 2),
    Math.max(1, Math.ceil(reference - move)),
    Math.min(1000000, Math.floor(reference + move)),
  );
}

// Native yen prices are integer amounts per trading unit, not per physical
// share. Every issued trading unit must remain representable at this quote.
export interface YenStockTerms { issued: number; lot: number }
function positive(n:number) {
  if(assertMoney(n)<=0) throw Error("円株式の取引単位数またはlotが不正です");
  return n;
}
export function yenStockBounds(t:YenStockTerms) {
  const issued=positive(t.issued),lot=positive(t.lot);
  multiplyMoney(issued,lot); // Physical share count is dimensionless and exact.
  const max=mulDivMoney(MAX_MONEY,1,issued,"floor");
  if(max<lot)throw Error("1株1円の下限と発行総額の安全範囲が両立しません");
  return {min:lot,max};
}
export function assertYenStockPrice(t:YenStockTerms,price:number) {
  const {min,max}=yenStockBounds(t);
  if(assertMoney(price)<min||price>max)throw Error("円株式の単価が安全範囲外です");
  return price;
}
export function yenStockAmount(t:YenStockTerms,price:number,qty:number) {
  assertYenStockPrice(t,price);
  if(!Number.isSafeInteger(qty)||qty<0||qty>t.issued)throw Error("株式取引単位数が不正です");
  return transactionAmount(price,qty);
}
export function yenIssuedShares(t:YenStockTerms,qty:number) {
  yenStockBounds(t);
  if(!Number.isSafeInteger(qty)||qty<0)throw Error("株数が不正です");
  return multiplyMoney(qty,t.lot);
}
/** Displayed per-share amount is informational, not a settlement amount.
 * An explicit EPS/value may be signed or fractional; actual quotes are checked. */
export function displayedYenShare(t:YenStockTerms, amount:number) {
  yenStockBounds(t);
  if(!Number.isFinite(amount)||Math.abs(amount)>MAX_MONEY)
    throw Error("円株式の参考金額が不正です");
  return amount/t.lot;
}
export function boundedYenQuote(t:YenStockTerms,value:number,rounding:"round"|"floor"|"ceil"="round") {
  if(!Number.isFinite(value))throw Error("円株式の見積単価が非有限です");
  const {min,max}=yenStockBounds(t);
  const v=limit(value,min,max);
  return assertYenStockPrice(t,Math[rounding](v));
}
export function initialYenStockTerms(bookEquity:number,issued:number,premium=1) {
  assertMoney(bookEquity);positive(issued);
  if(!Number.isFinite(premium))throw Error("円株式の評価係数が不正です");
  const desired=Math.max(1,bookEquity)/issued/1000;
  const max=mulDivMoney(MAX_MONEY,1,issued,"floor");
  // Same preference for a familiar ~1,000 yen per share; a single-share lot
  // is available in the native world for the smallest issuers.
  const lot=[1,...lots].filter(l=>l<=max).reduce((best,next)=>
    Math.abs(Math.log(next/desired))<Math.abs(Math.log(best/desired))?next:best);
  return {lot,price:boundedYenQuote({issued,lot},Math.max(0,bookEquity)/issued*limit(premium,0.8,1.3))};
}
export function fairYenStockPrice(t:YenStockTerms,bps:number,eps:number,growth:number,forecast?:{eps:number;weight:number}) {
  if(![bps,eps,growth,...(forecast?[forecast.eps,forecast.weight]:[])].every(Number.isFinite))
    throw Error("円株式の公表評価が不正です");
  return boundedYenQuote(t,fairValue(bps,eps,growth,forecast));
}
export function yenStockOrderTarget(t:YenStockTerms,reference:number,target:number) {
  assertYenStockPrice(t,reference);
  if(!Number.isFinite(target))throw Error("円株式の目標価格が不正です");
  const {min,max}=yenStockBounds(t),move=Math.max(1,mulDivMoney(reference,8,100,"floor"));
  return boundedYenQuote(t,limit(target,subtractMoney(reference,Math.min(move,reference-min)),
    addMoney(reference,Math.min(move,max-reference))));
}
export function yenStockAuctionPrice(t:YenStockTerms,reference:number,bid:number,ask:number) {
  assertYenStockPrice(t,reference);assertYenStockPrice(t,bid);assertYenStockPrice(t,ask);
  const {min,max}=yenStockBounds(t),move=Math.max(1,mulDivMoney(reference,1,10,"floor"));
  const total=bid+ask;
  const midpoint=Number.isSafeInteger(total)?Math.ceil(total/2):assertMoney(Number((BigInt(bid)+BigInt(ask)+1n)/2n));
  return limit(midpoint,subtractMoney(reference,Math.min(move,reference-min)),
    addMoney(reference,Math.min(move,max-reference)));
}
