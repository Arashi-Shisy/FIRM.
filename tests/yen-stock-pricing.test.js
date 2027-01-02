import assert from "node:assert/strict";
import test from "node:test";
import { MAX_MONEY } from "../src/engine/money.ts";
import { yenStockBounds, assertYenStockPrice, yenStockAmount, yenIssuedShares, displayedYenShare,
  initialYenStockTerms, fairYenStockPrice, yenStockOrderTarget, yenStockAuctionPrice, initialStockTerms } from "../src/engine/stockPricing.ts";
import { shares, yen, sharePrice, yenMarketCap, quoteStock, stockOrder, capitalDecisions, matchStocks, initializeStocks, distribute, sellHolding, tradeRoom, offerQuote, valuation, ipoReference } from "../src/engine/stocks.ts";
import { recordStockIndex, indexCapital } from "../src/engine/stockIndex.ts";
import { recordSectorIndex } from "../src/engine/sectorIndex.ts";
import { openBook } from "../src/engine/accounting.ts";
function stock(t={}){return {moneyUnit:"JPY",lot:100,issued:1000,treasury:0,price:300,
  funds:[20,30],bars:[],holders:{},listed:true,...t};}
const unchanged=(x,fn,p)=>{const before=JSON.stringify(x);assert.throws(fn,p);assert.equal(JSON.stringify(x),before);};
test("取引単位price整数円、lot株数は数量、1株1円下限、実発行総額/流通総額",()=>{
  const x=stock({treasury:10});
  assert.equal(shares(x,2),200);assert.equal(yenIssuedShares(x,2),200);
  assert.equal(yen(x),3);assert.equal(sharePrice(x),"3円");
  assert.equal(yenStockAmount(x,x.price,2),600);
  assert.equal(yenMarketCap(x),990*300);
  assert.equal(displayedYenShare(x,-25),-.25);
  assert.equal(yen(stock({price:100})),1);
  assert.throws(()=>assertYenStockPrice(x,99),/単価/);
  assert.throws(()=>yenStockAmount(x,300,1001),/数量|単位数/);
  const one=stock({lot:1,issued:1,price:1,funds:[]});
  assert.equal(yen(one),1);assert.equal(yenStockAmount(one,1,1),1);
  const old={...x,moneyUnit:undefined};
  assert.equal(shares(old,2),200);assert.equal(yen(old),30000);
  assert.equal(initialStockTerms(100,100).price,1);
});
test("500兆円企業でも取引単位100万・株数不換算、旧100万万円上限で抑えない",()=>{
  const equity=500000000000000,issued=1000000;
  const {lot,price}=initialYenStockTerms(equity,issued);
  const t={lot,issued};
  assert.equal(price,500000000);assert.equal(yenStockAmount(t,price,issued),equity);
  assert.ok(yenStockBounds(t).max>=price);assert.ok(displayedYenShare(t,price)>=1);
  const high=initialYenStockTerms(equity,10);
  assert.equal(high.price,50000000000000);
  assert.equal(yenStockAmount({issued:10,lot:high.lot},high.price,10),equity);
  const small=initialYenStockTerms(300,300);
  assert.equal(small.lot,1);assert.equal(small.price,1);
});
test("安全上限と1株1円下限、危険な発行株数・不正price拒否",()=>{
  const t={issued:3,lot:1},max=yenStockBounds(t).max;
  assert.equal(max,Math.floor(MAX_MONEY/3));assert.equal(yenStockAmount(t,max,3),max*3);
  assert.throws(()=>assertYenStockPrice(t,max+1),/安全/);
  assert.throws(()=>yenStockBounds({issued:MAX_MONEY,lot:2}),/安全/);
  assert.throws(()=>yenStockBounds({issued:0,lot:1}),/不正/);
  assert.throws(()=>yenStockBounds({issued:1,lot:1.25}),/安全/);
  assert.throws(()=>yenStockAmount(t,1,1.5),/不正/);
  assert.throws(()=>yenMarketCap(stock({treasury:1001})),/流通/);
});
test("円公表価格計算、注文目標・auction値の整数域と巨大中間積",()=>{
  const t={issued:100000,lot:100};
  assert.equal(fairYenStockPrice(t,0,-100,0),100);
  const p=fairYenStockPrice(t,1000,500,0);
  assert.equal(p,2750);
  assert.equal(yenStockOrderTarget(t,100,1),100);
  assert.equal(yenStockOrderTarget(t,1000,99999),1080);
  assert.equal(yenStockAuctionPrice(t,1000,1200,1100),1100);
  const big={issued:1,lot:1};
  assert.equal(yenStockAuctionPrice(big,MAX_MONEY,MAX_MONEY-1,MAX_MONEY),MAX_MONEY);
  assert.equal(yenStockOrderTarget(big,MAX_MONEY,MAX_MONEY),MAX_MONEY);
  const x=stock({price:100});
  assert.equal(quoteStock(x,false,1),100);assert.equal(quoteStock(x,true,1),101);
  const before=JSON.stringify(x);quoteStock(x,true,1,5);assert.equal(JSON.stringify(x),before);
});
test("価格は純粋・実株式注文/成立/資本実行はJPY世界または混在銘柄で事前拒否",()=>{
  const x=stock(),b=openBook(1000,0,0,0,undefined,"JPY");
  const g={moneyUnit:"JPY",book:b,week:1,economy:{exchange:[x]},companies:[]};
  unchanged(g,()=>stockOrder(g,{type:"buy",target:0,qty:1}),/未接続/);
  unchanged(g,()=>matchStocks(g,1),/未接続/);
  unchanged(g,()=>capitalDecisions(g,1),/未接続/);
  unchanged(g,()=>initializeStocks(g),/未接続/);
  unchanged(g,()=>distribute(g,0,1),/未接続/);
  unchanged(g,()=>tradeRoom(g,x,true,1),/未接続/);
  unchanged(g,()=>offerQuote(g,{target:0,qty:1,price:300,minimum:1}),/未接続/);
  unchanged(g,()=>ipoReference(g,0),/未接続/);
  unchanged(g,()=>recordStockIndex(g,1),/未接続/);
  unchanged(g,()=>recordSectorIndex(g,1),/未接続/);
  unchanged(g,()=>indexCapital(g),/未接続/);
  const h={qty:1,cost:300,realized:0,income:0},pair={b,h};
  unchanged(pair,()=>sellHolding(b,h,1,300),/未接続/);
  unchanged(x,()=>valuation(x,1),/未接続/);
  const mixed={...g,moneyUnit:undefined,book:openBook(1000,0)};
  unchanged(mixed,()=>stockOrder(mixed,{type:"buy",target:0,qty:1}),/未接続/);
  unchanged(mixed,()=>recordStockIndex(mixed,1),/未接続/);
  unchanged(mixed,()=>recordSectorIndex(mixed,1),/未接続/);
});
