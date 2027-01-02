import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, closeBook, equity, assets } from "../src/engine/accounting.ts";
import { stockOrder, offerQuote, distribute, ipoReference, yenListingFor, publicYenQuote, quoteStock, longCandles, matchStocks } from "../src/engine/stocks.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
import {recordStockIndex,indexPosition,reweightStockIndex,indexCapital} from "../src/engine/stockIndex.ts";
import {recordSectorIndex,reweightSectorIndex} from "../src/engine/sectorIndex.ts";
import {yenIndexCapital} from "../src/engine/yenIndices.ts";
import {publicYenStockSignal,investorMarket,investorIntents,investorProfile,prepareInvestorUniverse} from "../src/engine/investors.ts";
import {planYenAuction} from "../src/engine/yenAuction.ts";
import {clearMarket} from "../src/engine/auction.ts";
import {proposals} from "../src/engine/capitalPolicy.ts";
import {publishQuarter} from "../src/engine/disclosure.ts";
import {captureYenGroupBasis,auditYenGroupBasis,planYenOwnershipTransfer} from "../src/engine/yenGroupBasis.ts";
import {yenGroupReport} from "../src/engine/yenConsolidation.ts";
import {syncGroup,closeGroup,standalone,absorbPeriod} from "../src/engine/consolidation.ts";
import {groupAction,finance,directView,access} from "../src/engine/groupControl.ts";
import {establishYenInventoryContribution} from "../src/engine/yenFormationInventory.ts";
import {appendYenEmptyEntity,shiftHome,incorporate} from "../src/engine/startups.ts";
import {previewReorganization} from "../src/engine/reorganization.ts";
import { auditYenEquity, settleYenEquityTransfer } from "../src/engine/yenEquityTrade.ts";
const company=id=>({kind:"company",id}),fund=id=>({kind:"fund",id}),founder={kind:"founder"};
const leg=(party,quantity)=>({party,quantity});
const stock=(founder,funds,holders={})=>({moneyUnit:"JPY",price:300,lot:1,issued:10,treasury:0,
  founder,founderCash:0,funds,holders,listed:true,bars:[],events:[],payouts:[],quoteWeek:1});
function fixture(){
  const b0=openBook(1000,0,0,0,undefined,"JPY"),b1=openBook(1000,0,0,0,undefined,"JPY"),home=openBook(2000,0,0,0,undefined,"JPY");
  post(b1,A.Securities,A.Cash,1);post(home,A.Securities,A.Cash,300);post(b0,A.Cash,A.Loan,300);b0.internalDebt=300;
  const x0=stock(3,[2,1],{1:{qty:4,cost:1,realized:0,income:0}}),
    x1=stock(10,[0,0]),x2=stock(7,[2,1]);
  return {moneyUnit:"JPY",week:1,book:home,cash:1700,debt:0,companies:[{name:"A"},{name:"B"}],name:"Home",
    group:{moneyUnit:"JPY",loans:[{from:2,to:0,amount:300}],moves:[],basis:{},rows:[],sales:0,credit:0,income:0,previousMargin:0},
    economy:{exchange:[x0,x1,x2],firms:[{book:b0,assets:1300,history:[{week:1,price:300}]},{book:b1,assets:1000,history:[]}],
      investors:[{budget:2000,shares:2},{budget:2000,shares:1}]}};
}
const unchanged=(g,fn,p)=>{
  const before=JSON.stringify(g),x=g.economy.exchange[0],owner=x.holders,funds=x.funds,book=g.book;
  assert.throws(fn,p);assert.equal(JSON.stringify(g),before);
  assert.equal(x.holders,owner);assert.equal(x.funds,funds);assert.equal(g.book,book);
};
const totalCash=g=>[g.book.balance[A.Cash],...g.economy.firms.map(f=>f.book.balance[A.Cash]),...g.economy.investors.map(v=>v.budget),
  ...g.economy.exchange.map(x=>x.founderCash)].reduce((a,n)=>a+BigInt(n),0n);
test("同価格複数明細の法人・投資家・創業者の実取引、既存貸付を残し現金/保有原価/損益を同時確定",()=>{
  const g=fixture(),e=g.economy,x=e.exchange[0],cash=totalCash(g);
  assert.deepEqual(auditYenEquity(g).securities,[0,1,300]);
  const r=settleYenEquityTransfer(g,{issuer:0,price:300,
    buys:[leg(company(2),3),leg(fund(1),1)],sells:[leg(company(1),2),leg(fund(0),1),leg(founder,1)]});
  assert.deepEqual(r,{quantity:4,amount:1200,transferredBasis:1});
  assert.equal(totalCash(g),cash);assert.equal(g.cash,800);assert.equal(g.book.balance[A.Securities],1200);
  assert.equal(e.firms[1].book.balance[A.Cash],1599);
  assert.equal(e.firms[1].book.delta[A.Gain],-599);
  assert.deepEqual(x.holders[1],{qty:2,cost:0,realized:599,income:0});
  assert.deepEqual(x.holders[2],{qty:3,cost:900,realized:0,income:0});
  assert.equal(x.founderCash,300);assert.equal(x.founder,2);assert.deepEqual(x.funds,[1,2]);
  assert.deepEqual(e.investors.map(v=>v.budget),[2300,1700]);
  assert.equal(x.price,300);assert.equal(x.quoteWeek,1);assert.deepEqual(x.bars,[]);
  assert.deepEqual(auditYenEquity(g).securities,[0,0,1200]);
});
test("1円の持分取得原価を繰返し分割売却して最後の残余を完全解消、全現金保存",()=>{
  const g=fixture(),x=g.economy.exchange[0],cash=totalCash(g),parts=[];
  for(let i=0;i<4;i++){
    parts.push(settleYenEquityTransfer(g,{issuer:0,price:1,buys:[leg(fund(0),1)],sells:[leg(company(1),1)]}).transferredBasis);
    auditYenEquity(g);assert.equal(totalCash(g),cash);
  }
  assert.deepEqual(parts,[0,0,1,0]);
  assert.deepEqual(x.holders[1],{qty:0,cost:0,realized:3,income:0});
  assert.equal(g.economy.firms[1].book.balance[A.Securities],0);
});
test("投資家同士の本社株式取引は実walletと正本/表示sharesを一致",()=>{
  const g=fixture(),cash=totalCash(g);
  settleYenEquityTransfer(g,{issuer:2,price:300,buys:[leg(fund(0),1)],sells:[leg(fund(1),1)]});
  assert.deepEqual(g.economy.exchange[2].funds,[3,0]);
  assert.deepEqual(g.economy.investors.map(v=>v.shares),[3,0]);
  assert.deepEqual(g.economy.investors.map(v=>v.budget),[1700,2300]);
  assert.equal(totalCash(g),cash);auditYenEquity(g);
});
test("後続買手資金不足・明細重複/数量不一致・自己取得/創業者受取不明・overflowで全状態不変",()=>{
  const g=fixture(),op={issuer:0,price:300,buys:[leg(fund(0),1),leg(company(2),3)],sells:[leg(company(1),2),leg(founder,2)]};
  post(g.book,A.Admin,A.Cash,1600);g.cash=100;
  unchanged(g,()=>settleYenEquityTransfer(g,op),/資金が不足/);
  unchanged(g,()=>settleYenEquityTransfer(g,{...op,buys:[leg(fund(0),1),leg(fund(0),3)]}),/重複/);
  unchanged(g,()=>settleYenEquityTransfer(g,{...op,buys:[leg(fund(1),1)]}),/総数量/);
  unchanged(g,()=>settleYenEquityTransfer(g,{...op,buys:[leg(company(0),4)]}),/自己株式/);
  delete g.economy.exchange[0].founderCash;
  unchanged(g,()=>settleYenEquityTransfer(g,op),/安全/);
  g.economy.exchange[0].founderCash=MAX_MONEY;
  unchanged(g,()=>settleYenEquityTransfer(g,op),/安全/);
  g.economy.exchange[0].founderCash=0;
  const b=g.economy.firms[1].book;b.delta[A.Gain]=-MAX_MONEY;b.delta[A.Capital]=MAX_MONEY;
  unchanged(g,()=>settleYenEquityTransfer(g,op),/安全/);
});
test("未知Securities残高・実貸付・Book alias・所有合計・循環取得を事前拒否",()=>{
  const op={issuer:0,price:300,buys:[leg(company(2),1)],sells:[leg(founder,1)]};
  const g=fixture();post(g.economy.firms[1].book,A.Securities,A.Cash,1);
  unchanged(g,()=>settleYenEquityTransfer(g,op),/Securities/);
  const loan=fixture();loan.group.loans[0].amount--;
  unchanged(loan,()=>settleYenEquityTransfer(loan,op),/Securities|Loan/);
  const alias=fixture();alias.economy.firms[1].book=alias.book;
  unchanged(alias,()=>settleYenEquityTransfer(alias,op),/重複/);
  const rows=fixture();rows.economy.firms[0].book.balance=rows.economy.firms[1].book.balance;
  unchanged(rows,()=>settleYenEquityTransfer(rows,op),/配列が重複/);
  const ownRows=fixture();ownRows.book.delta=ownRows.book.balance;
  unchanged(ownRows,()=>settleYenEquityTransfer(ownRows,op),/配列が重複/);
  const bad=fixture();bad.economy.exchange[0].founder++;
  unchanged(bad,()=>settleYenEquityTransfer(bad,op),/所有総量/);
  const cycle=fixture(),home=cycle.economy.exchange[2];
  home.founder--;home.holders[0]={qty:1,cost:1,realized:0,income:0};
  post(cycle.economy.firms[0].book,A.Securities,A.Cash,1);
  unchanged(cycle,()=>settleYenEquityTransfer(cycle,op),/循環所有/);
});

test("実上場買付/売付はimmutable copyで現金・取得原価・実OHLC・quoteWeekと会社履歴を一度更新",()=>{
  const g=fixture(),before=JSON.stringify(g);
  const next=stockOrder(g,{type:"buy",target:0,qty:1});
  assert.equal(JSON.stringify(g),before);auditYenEquity(next);
  const x=next.economy.exchange[0];assert.equal(x.holders[2].qty,1);assert.equal(x.holders[2].cost,303);
  assert.equal(next.cash,1397);assert.equal(x.price,303);assert.equal(x.quoteWeek,1);
  assert.deepEqual(x.bars,[{week:1,open:303,high:303,low:303,close:303,volume:1}]);
  assert.equal(next.economy.firms[0].price,303);assert.equal(next.economy.firms[0].history[0].price,303);
  const sold=stockOrder(next,{type:"sell",target:0,qty:1});auditYenEquity(sold);
  assert.equal(sold.economy.exchange[0].holders[2].qty,0);
  assert.equal(sold.economy.exchange[0].holders[2].cost,0);
  assert.deepEqual(sold.economy.exchange[0].bars,[{week:1,open:303,high:303,low:299,close:299,volume:2}]);
  assert.equal(totalCash(g),totalCash(sold));
  assert.equal(next.economy.exchange[0].bars[0].volume,1);
});
test("非上場相対取引は実Bookから基準を算出して創業者財布に支払、公開履歴は作らない",()=>{
  const g=fixture();g.economy.exchange[1].listed=false;delete g.economy.exchange[1].quoteWeek;
  const op={type:"acquire",target:1,qty:1,minimum:1,price:300};
  const q=offerQuote(g,op);assert.equal(q.reference,100);assert.equal(q.qty,1);
  const before=JSON.stringify(g),next=stockOrder(g,op),x=next.economy.exchange[1];
  assert.equal(JSON.stringify(g),before);auditYenEquity(next);
  assert.equal(next.cash,1400);assert.equal(x.founderCash,300);assert.equal(x.founder,9);
  assert.equal(x.holders[2].cost,300);assert.equal(x.price,300);
  assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);
  assert.equal(x.publicFinancials,undefined);assert.equal(x.report,undefined);
  assert.equal(x.capitalHistory.length,1);
});
test("公開買付の同意・最低数量・関連持分と不整合basis/権限・資本政策の不正条件拒否は原本不変",()=>{
  const g=fixture();
  unchanged(g,()=>stockOrder(g,{type:"acquire",target:0,qty:1,minimum:1,price:301}),/同意/);
  const related=stockOrder(g,{type:"buy",target:0,qty:2});
  assert.equal(related.economy.exchange[0].holders[2].qty,2);assert.deepEqual(related.group.basis,{});
  auditYenGroupBasis(related);
  g.group.basis={0:{parent:2}};
  unchanged(g,()=>stockOrder(g,{type:"buy",target:0,qty:1}),/取得原価/);
  delete g.group.basis;
  g.controlledId=1;
  unchanged(g,()=>stockOrder(g,{type:"buy",target:0,qty:1}),/直接経営/);
  delete g.controlledId;
  unchanged(g,()=>stockOrder(g,{type:"split",qty:1}),/倍率/);
});
test("約定週不正・OHLC量overflowは先行決済も巻戻り、旧quoteと全財布を保持",()=>{
  const g=fixture(),x=g.economy.exchange[0],op={type:"buy",target:0,qty:1};
  x.quoteWeek=2;
  unchanged(g,()=>stockOrder(g,op),/約定週/);
  x.quoteWeek=1;
  x.bars=[{week:1,open:300,high:300,low:300,close:300,volume:MAX_MONEY}];
  unchanged(g,()=>stockOrder(g,op),/安全/);
});
test("100%直営子会社が自身の実財布で少数投資、ホームcash不変",()=>{
  const g=fixture(),x=g.economy.exchange[1];
  x.founder=0;x.holders[2]={qty:10,cost:1,realized:0,income:0};
  post(g.book,A.Securities,A.Cash,1);g.cash--;// existing explicit basis
  g.economy.firms[1].business={direct:true};
  g.group.basis[1]=captureYenGroupBasis(g,1);
  g.controlledId=1;
  // Choose a different issuer with no existing stake by this subsidiary.
  const home=g.economy.exchange[2];home.founder=7; // funds unchanged
  // Home ownership cycle remains forbidden.
  unchanged(g,()=>stockOrder(g,{type:"buy",target:2,qty:1}),/循環所有/);
  // Replace the existing related holding with founder shares before this fixture starts.
  const target=g.economy.exchange[0];delete target.holders[1];target.founder+=4;
  post(g.economy.firms[1].book,A.Cash,A.Securities,1);
  const next=stockOrder(g,{type:"buy",target:0,qty:1});
  assert.equal(next.cash,g.cash);assert.equal(next.economy.exchange[0].holders[1].cost,303);
  assert.equal(next.economy.firms[1].book.balance[A.Cash],697);auditYenEquity(next);
});

const profit=(g,id,amount)=>{
  const b=id===g.companies.length?g.book:g.economy.firms[id].book;
  post(b,A.Cash,A.Retained,amount);
  if(id===g.companies.length)g.cash=b.balance[A.Cash];
};
test("円配当はfund→法人→創業者のfloorと残余、実財布・元帳・配当収益・履歴が一致",()=>{
  const g=fixture(),x=g.economy.exchange[0],b=g.economy.firms[0].book,r=g.economy.firms[1].book;
  profit(g,0,20);
  const cash=totalCash(g),issuerCash=b.balance[A.Cash],receiverCash=r.balance[A.Cash];
  distribute(g,0,7);
  assert.equal(totalCash(g),cash);auditYenEquity(g);
  assert.equal(b.balance[A.Cash],issuerCash-7);assert.equal(b.delta[A.Dividend],7);
  assert.deepEqual(g.economy.investors.map(v=>v.budget),[2001,2000]);
  assert.equal(r.balance[A.Cash],receiverCash+2);assert.equal(r.delta[A.Income],-2);
  assert.equal(x.holders[1].income,2);assert.equal(x.holders[1].cost,1);
  assert.equal(x.founderCash,4);assert.equal(x.adjustment,-7);
  assert.deepEqual(x.payouts,[{week:1,per:.7,moneyUnit:"JPY",amount:7,components:[{revision:0,units:10,amount:7}],componentsComplete:true}]);
  assert.equal(x.price,300);assert.equal(x.quoteWeek,1);assert.deepEqual(x.bars,[]);
  distribute(g,0,7);
  assert.equal(x.payouts[0].amount,14);assert.equal(x.payouts[0].per,1.4);
  assert.equal(totalCash(g),cash);
  unchanged(g,()=>distribute(g,0,7),/利益剰余金/);
});
test("1円配当・自己株を除外、創業者ゼロの場合は最後の実法人が全残余受取",()=>{
  const g=fixture(),x=g.economy.exchange[0];profit(g,0,7);
  x.treasury=1;x.founder=2;
  const cash=totalCash(g);distribute(g,0,1);
  assert.equal(x.founderCash,1);assert.equal(x.payouts[0].per,1/9);
  assert.equal(totalCash(g),cash);
  x.funds[0]+=2;x.founder=0;
  distribute(g,0,1);assert.equal(x.holders[1].income,1);
  assert.equal(x.founderCash,1);assert.equal(totalCash(g),cash);
  auditYenEquity(g);
});
test("同週中に流通株数が変わった場合も各実配当単価の和を保持（過去の分母は置換しない）",()=>{
  const g=fixture(),x=g.economy.exchange[0];profit(g,0,20);
  distribute(g,0,7);
  x.issued+=10;x.founder+=10;
  distribute(g,0,7);
  assert.equal(x.payouts[0].amount,14);assert.equal(x.payouts[0].per,.7+.35);
});
test("実株式配当注文はnative取引単位額・既定100000円総額を分離し元world不変",()=>{
  const g=fixture();profit(g,2,100010);const cash=totalCash(g),before=JSON.stringify(g);
  const next=stockOrder(g,{type:"dividend",qty:1});
  assert.equal(JSON.stringify(g),before);auditYenEquity(next);
  assert.equal(next.book.delta[A.Dividend],10);
  const final=stockOrder(next,{type:"dividend"});auditYenEquity(final);
  assert.equal(final.book.delta[A.Dividend],100010);
  assert.equal(final.economy.exchange[2].payouts[0].amount,100010);
  assert.equal(final.economy.exchange[2].payouts[0].per,10001);
  assert.equal(totalCash(final),cash);
  unchanged(final,()=>stockOrder(final,{type:"dividend",qty:1}),/利益剰余金/);
});
function internalDividend(){
  const g=fixture(),x=g.economy.exchange[1];x.founder=0;
  x.holders[2]={qty:10,cost:1,realized:0,income:0};
  post(g.book,A.Securities,A.Cash,1);g.cash--;
  g.group.basis={1:captureYenGroupBasis(g,1)};
  g.group.income=0;
  g.economy.firms[1].business={direct:true};g.controlledId=1;
  profit(g,1,20);
  return g;
}
test("100%直営子企業の配当は本社の実Cash/Incomeと既存basisに基づくgroup.incomeを同時増加",()=>{
  const g=internalDividend(),cash=totalCash(g),before=JSON.stringify(g);
  const next=stockOrder(g,{type:"dividend",qty:1});
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(next),cash);auditYenEquity(next);
  assert.equal(next.cash,g.cash+10);assert.equal(next.book.delta[A.Income],-10);
  assert.equal(next.group.income,10);assert.equal(next.economy.exchange[1].holders[2].income,10);
  assert.equal(next.economy.firms[1].book.delta[A.Dividend],10);
  assert.equal(next.economy.exchange[1].price,300);assert.equal(next.economy.exchange[1].quoteWeek,1);
});
test("配当の後続受取overflow・履歴不正・閉鎖法人・不整合basis/group overflowで全状態不変",()=>{
  const g=fixture(),x=g.economy.exchange[0];profit(g,0,30);
  x.founderCash=MAX_MONEY;
  unchanged(g,()=>distribute(g,0,7),/安全/);
  x.founderCash=0;g.economy.investors[0].budget=MAX_MONEY;
  unchanged(g,()=>distribute(g,0,7),/安全/);g.economy.investors[0].budget=2000;
  x.payouts=[{week:1,per:1}];
  unchanged(g,()=>distribute(g,0,7),/履歴/);x.payouts=[];
  g.economy.firms[1].book.closed=true;
  unchanged(g,()=>distribute(g,0,7),/閉鎖/);
  delete g.economy.firms[1].book.closed;
  g.group.basis={0:{parent:2,ratio:1,cost:1,realized:0}};
  unchanged(g,()=>distribute(g,0,7),/連結取得原価/);
  g.group.basis={1:{parent:2,ratio:1,cost:1,realized:0}};
  unchanged(g,()=>distribute(g,0,7),/連結取得原価/);
  const inner=internalDividend();
  inner.group.basis[1].cost=2;
  unchanged(inner,()=>stockOrder(inner,{type:"dividend",qty:1}),/連結取得原価/);
  inner.group.basis[1].cost=1;inner.group.income=MAX_MONEY;
  unchanged(inner,()=>stockOrder(inner,{type:"dividend",qty:1}),/安全/);
});

test("円公募増資は真の投資家財布→実法人Cash/Capital、発行数・持株・quoteWeek/OHLCを同時確定",()=>{
  const g=fixture(),cash=totalCash(g),before=JSON.stringify(g);
  const next=stockOrder(g,{type:"issue",qty:2,price:300});auditYenEquity(next);
  const x=next.economy.exchange[2];
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(next),cash);
  assert.equal(next.cash,2300);assert.equal(next.book.delta[A.Capital],-600);
  assert.equal(x.issued,12);assert.equal(x.treasury,0);assert.equal(x.founder,7);
  assert.deepEqual(x.funds,[3,2]);assert.deepEqual(next.economy.investors.map(v=>v.shares),[3,2]);
  assert.deepEqual(next.economy.investors.map(v=>v.budget),[1700,1700]);
  assert.equal(x.adjustment,600);assert.equal(x.quoteWeek,1);
  assert.deepEqual(x.bars,[{week:1,open:300,high:300,low:300,close:300,volume:2}]);
});
test("発行後の時価安全上限を適用し、過去実価格には現issued制約を遡及しない",()=>{
  const g=fixture(),x=g.economy.exchange[2],prior=Math.floor(MAX_MONEY/10),newPrice=Math.floor(MAX_MONEY/11);
  x.price=prior;x.bars=[{week:1,open:prior,high:prior,low:prior,close:prior,volume:1}];
  g.economy.investors.forEach(v=>v.budget=newPrice+1);
  unchanged(g,()=>stockOrder(g,{type:"issue",qty:1,price:prior}),/安全/);
  const next=stockOrder(g,{type:"issue",qty:1,price:newPrice});
  assert.equal(next.economy.exchange[2].issued,11);assert.equal(next.economy.exchange[2].price,newPrice);
  assert.equal(next.economy.exchange[2].bars[0].high,prior);
  assert.equal(next.economy.exchange[2].bars[0].low,newPrice);
  assert.equal(totalCash(next),totalCash(g));auditYenEquity(next);
});
function ipoFixture(skip){
  const g=fixture(),x=g.economy.exchange[2];
  x.listed=false;delete x.quoteWeek;
  g.people=Array.from({length:5},()=>({hired:true}));g.playerFoundedWeek=1;
  g.week=14;
  for(let w=1;w<=13;w++){if(w===skip)continue;post(g.book,A.Cash,A.Sales,300000);closeBook(g.book,w);}
  g.cash=g.book.balance[A.Cash];
  g.economy.investors.forEach(v=>v.budget=20000000);
  return g;
}
test("IPO現行の13週/5名/300万円売上/100万円純資金をnative実額にし、事実のみ公開",()=>{
  const g=ipoFixture(),eligibility=yenListingFor(g);
  assert.deepEqual(eligibility,{age:13,staff:5,sales:3900000,netCash:g.cash,eligible:true});
  const price=ipoReference(g),before=JSON.stringify(g),cash=totalCash(g);
  const next=stockOrder(g,{type:"ipo",qty:2,price,guidance:{sales:4000000,operating:2000000,net:1600000}});
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(next),cash);auditYenEquity(next);
  const x=next.economy.exchange[2],amount=price*2;
  assert.equal(x.listed,true);assert.equal(x.issued,12);assert.equal(next.economy.listed,14);
  assert.equal(next.economy.proceeds,amount);assert.equal(next.cash,g.cash+amount);
  assert.equal(x.quoteWeek,14);assert.deepEqual(x.bars,[{week:14,open:price,high:price,low:price,close:price,volume:2}]);
  assert.equal(x.outlook.actuals[0].result.sales,3900000);
  assert.equal(x.outlook.actuals[0].moneyUnit,"JPY");assert.equal(x.publicFinancials[0].cash,g.cash);
  assert.equal(x.outlook.guidance[0].moneyUnit,"JPY");assert.equal(x.report,undefined);
});
test("IPO実観測を満たさない・価格帯/投資家余力・関連比率/自己株簿価の不整合は全状態不変",()=>{
  const g=ipoFixture();g.people.pop();
  unchanged(g,()=>stockOrder(g,{type:"ipo",qty:1}),/上場条件/);
  g.people.push({hired:true});g.book.weeks.splice(3,1);
  unchanged(g,()=>stockOrder(g,{type:"ipo",qty:1}),/実績が一致/);
  const missing=ipoFixture(4);
  assert.equal(yenListingFor(missing).eligible,false);
  unchanged(missing,()=>stockOrder(missing,{type:"ipo",qty:1}),/上場条件/);
  const listed=fixture(),x=listed.economy.exchange[2];
  unchanged(listed,()=>stockOrder(listed,{type:"issue",qty:1,price:209}),/70〜120/);
  listed.economy.investors.forEach(v=>v.budget=0);
  unchanged(listed,()=>stockOrder(listed,{type:"issue",qty:1,price:300}),/買付余力/);
  listed.economy.investors.forEach(v=>v.budget=2000);
  x.founder-=2;x.holders[0]={qty:2,cost:1,realized:0,income:0};
  post(listed.economy.firms[0].book,A.Securities,A.Cash,1);
  unchanged(listed,()=>stockOrder(listed,{type:"issue",qty:1}),/関連会社/);
  delete x.holders[0];x.founder+=2;post(listed.economy.firms[0].book,A.Cash,A.Securities,1);
  post(listed.book,A.Treasury,A.Cash,1);listed.cash--;
  unchanged(listed,()=>stockOrder(listed,{type:"issue",qty:1}),/自己株式/);
});

test("円自社株買いは投資家の実財布入金、Cash/Treasury、流通・約定・adjustmentだけを同時確定",()=>{
  const g=fixture(),before=JSON.stringify(g),cash=totalCash(g),capital=g.book.balance[A.Capital];
  const next=stockOrder(g,{type:"buyback",qty:2});
  const x=next.economy.exchange[2];
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(next),cash);auditYenEquity(next);
  assert.equal(x.issued,10);assert.equal(x.treasury,2);assert.equal(x.issued-x.treasury,8);
  assert.deepEqual(x.funds,[1,0]);assert.deepEqual(next.economy.investors.map(v=>v.shares),[1,0]);
  assert.deepEqual(next.economy.investors.map(v=>v.budget),[2303,2303]);
  assert.equal(next.cash,1094);assert.equal(next.book.balance[A.Treasury],606);
  assert.equal(next.book.balance[A.Capital],capital);assert.equal(x.adjustment,-606);
  assert.equal(x.price,303);assert.equal(x.quoteWeek,1);
  assert.deepEqual(x.bars,[{week:1,open:303,high:303,low:303,close:303,volume:2}]);
  assert.equal(equity(next.book.balance,"JPY"),equity(g.book.balance,"JPY")-606);
});
test("異単価買戻しの自己株取得原価を比例消却し、端数を最終残差0へ、資金/実OHLC/議決権不変",()=>{
  const g=fixture(),one=stockOrder(g,{type:"buyback",qty:2}),two=stockOrder(one,{type:"buyback",qty:1});
  const orig=two.economy.exchange[2],cost=two.book.balance[A.Treasury],cash=totalCash(two);
  assert.equal(cost,913);assert.equal(orig.price,307);assert.equal(orig.treasury,3);
  two.week=2;
  let cur=two,parts=[];
  for(let i=0;i<3;i++){
    const before=JSON.stringify(cur),b=cur.book.balance[A.Treasury],r=cur.book.balance[A.Retained],
      eq=equity(cur.book.balance,"JPY");
    const next=stockOrder(cur,{type:"cancel",qty:1}),x=next.economy.exchange[2],spent=b-next.book.balance[A.Treasury];
    assert.equal(JSON.stringify(cur),before);parts.push(spent);
    assert.equal(next.book.balance[A.Retained]-r,spent);
    assert.equal(equity(next.book.balance,"JPY"),eq);
    assert.equal(totalCash(next),cash);assert.equal(x.issued-x.treasury,7);
    assert.deepEqual(x.bars,orig.bars);assert.equal(x.price,orig.price);assert.equal(x.quoteWeek,2);
    assert.equal(x.adjustment,orig.adjustment);
    auditYenEquity(next);cur=next;
  }
  assert.deepEqual(parts,[304,305,304]);assert.equal(cur.book.balance[A.Treasury],0);
  assert.equal(cur.economy.exchange[2].issued,7);assert.equal(cur.economy.exchange[2].treasury,0);
  unchanged(cur,()=>stockOrder(cur,{type:"cancel",qty:1}),/自己株式/);
});
test("100%直営子会社の自己株消却は既存basisと親議決権/取得価・本社財布を変更しない",()=>{
  const g=internalDividend(),x=g.economy.exchange[1],b=g.economy.firms[1].book;
  x.issued=12;x.treasury=2;post(b,A.Treasury,A.Cash,601);
  const original=JSON.stringify(g),basis=JSON.stringify(g.group.basis),cash=totalCash(g),rootCash=g.cash;
  const next=stockOrder(g,{type:"cancel",qty:1});auditYenEquity(next);
  const y=next.economy.exchange[1];
  assert.equal(JSON.stringify(g),original);assert.equal(totalCash(next),cash);assert.equal(next.cash,rootCash);
  assert.equal(JSON.stringify(next.group.basis),basis);
  assert.equal(y.issued,11);assert.equal(y.treasury,1);assert.equal(y.holders[2].qty,10);
  assert.equal(y.holders[2].cost,1);assert.equal(next.economy.firms[1].book.balance[A.Treasury],300);
});
test("買戻り流通ゼロ・新関連持分・資金不足・配分不足・財布/volume overflow・aliasと非上場消却を事前拒否",()=>{
  const g=fixture(),x=g.economy.exchange[2],buy=qty=>stockOrder(g,{type:"buyback",qty});
  x.founder=0;x.funds=[5,5];g.economy.investors.forEach(v=>v.shares=5);
  unchanged(g,()=>buy(10),/流通数/);
  x.funds=[5,4];g.economy.investors[1].shares=4;
  x.holders[0]={qty:1,cost:1,realized:0,income:0};
  post(g.economy.firms[0].book,A.Securities,A.Cash,1);
  unchanged(g,()=>buy(5),/関連会社/);
  delete x.holders[0];post(g.economy.firms[0].book,A.Cash,A.Securities,1);
  x.founder=7;x.funds=[2,1];g.economy.investors[0].shares=2;g.economy.investors[1].shares=1;
  unchanged(g,()=>buy(4),/売り出し/);
  g.economy.investors[0].budget=MAX_MONEY;
  unchanged(g,()=>buy(2),/安全/);g.economy.investors[0].budget=2000;
  x.bars=[{week:1,open:300,high:300,low:300,close:300,volume:MAX_MONEY}];
  unchanged(g,()=>buy(1),/安全/);x.bars=[];
  const row=g.economy.firms[0].book.balance;g.economy.firms[0].book.balance=g.book.balance;
  unchanged(g,()=>buy(1),/配列が重複/);g.economy.firms[0].book.balance=row;
  post(g.book,A.Admin,A.Cash,1600);g.cash=100;
  unchanged(g,()=>buy(1),/買付資金/);
  const unlisted=fixture(),u=unlisted.economy.exchange[2];u.listed=false;delete u.quoteWeek;
  unchanged(unlisted,()=>stockOrder(unlisted,{type:"cancel",qty:1}),/上場/);
  assert.equal(u.quoteWeek,undefined);assert.deepEqual(u.bars,[]);
});

test("円株式分割・併合は全株数を正確に変え価格を逆比例、実Book・全財布・過去OHLC/配当・時価不変",()=>{
  const g=fixture(),x=g.economy.exchange[2];x.bars=[{week:1,open:300,high:300,low:300,close:300,volume:1}];
  assert.deepEqual(longCandles(x),x.bars);
  assert.deepEqual(longCandles({...x,moneyUnit:undefined}),x.bars);
  const before=JSON.stringify(g),cash=totalCash(g),cap=publicYenQuote(x,1).marketCap;
  const split=stockOrder(g,{type:"split",qty:2}),a=split.economy.exchange[2];
  assert.equal(JSON.stringify(g),before);auditYenEquity(split);
  assert.equal(totalCash(split),cash);assert.equal(split.book,g.book);
  assert.equal(a.issued,20);assert.equal(a.founder,14);assert.deepEqual(a.funds,[4,2]);assert.equal(a.price,150);
  assert.equal(split.stock,150);assert.equal(a.capitalRevision,1);assert.equal(a.quoteWeek,1);
  assert.deepEqual(a.bars,x.bars);assert.equal(publicYenQuote(a,1).marketCap,cap);
  assert.throws(()=>longCandles(a),/未接続/);
  assert.deepEqual(a.capitalRevisions,[{revision:1,week:1,type:"split",multiple:2,
    before:{issued:10,treasury:0,price:300,lot:1},after:{issued:20,treasury:0,price:150,lot:1}}]);
  const merged=stockOrder(split,{type:"merge",qty:2}),b=merged.economy.exchange[2];
  auditYenEquity(merged);assert.equal(totalCash(merged),cash);assert.equal(b.issued,10);assert.equal(b.price,300);
  assert.equal(b.capitalRevision,2);assert.deepEqual(b.bars,x.bars);assert.deepEqual(b.funds,[2,1]);
  assert.equal(publicYenQuote(b,1).marketCap,cap);assert.equal(a.capitalRevision,1);
});
test("分割の同週後続約定は新revisionの価格から形成し、旧価格/数量の実足と混合しない",()=>{
  const g=fixture(),x=g.economy.exchange[2];
  x.bars=[{week:1,open:300,high:300,low:300,close:300,volume:3}];
  const split=stockOrder(g,{type:"split",qty:2}),a=split.economy.exchange[2];
  assert.equal(quoteStock(a,true,1,1),152);
  const next=stockOrder(split,{type:"buyback",qty:1}),b=next.economy.exchange[2];
  assert.equal(b.price,152);assert.equal(b.capitalRevision,1);
  assert.deepEqual(b.bars,[{week:1,open:300,high:300,low:300,close:300,volume:3},
    {week:1,open:152,high:152,low:152,close:152,volume:1,revision:1}]);
  assert.equal(quoteStock(b,true,1,1),154);
  assert.equal(totalCash(next),totalCash(g));auditYenEquity(next);
  unchanged(next,()=>stockOrder(next,{type:"merge",qty:2}),/端株/);
});
test("実アーカイブ同一四半期・同週でも旧/新revisionの数量価格は別のまま",()=>{
  const g=fixture(),x=g.economy.exchange[2];g.week=104;x.quoteWeek=104;
  x.bars=[{week:104,open:300,high:300,low:300,close:300,volume:1}];
  const next=stockOrder(g,{type:"split",qty:2}),a=next.economy.exchange[2];
  // Synthetic history across the actual split boundary; first native bar at
  // week 104 will be archived alongside the prior revision's same-week bar.
  a.archive=[{...a.bars[0]}];a.bars=Array.from({length:104},(_,i)=>({week:104+i,open:150,high:150,low:150,close:150,volume:1,revision:1}));
  a.quoteWeek=207;next.week=208;
  const before=JSON.stringify(next),last=stockOrder(next,{type:"buyback",qty:1}),b=last.economy.exchange[2];
  assert.equal(JSON.stringify(next),before);assert.equal(b.bars.length,104);
  assert.deepEqual(b.archive,[{week:104,open:300,high:300,low:300,close:300,volume:1},
    {week:104,open:150,high:150,low:150,close:150,volume:1,revision:1}]);
  assert.equal(b.bars.at(-1).revision,1);auditYenEquity(last);
});
test("分割前後の同週配当は実額・当時分母・revisionの事実を保存し、過去perを書換えない",()=>{
  const g=fixture();profit(g,2,30);
  const before=stockOrder(g,{type:"dividend",qty:1}),p=before.economy.exchange[2].payouts[0];
  const split=stockOrder(before,{type:"split",qty:2}),a=split.economy.exchange[2];
  assert.deepEqual(a.payouts,before.economy.exchange[2].payouts);
  const after=stockOrder(split,{type:"dividend",qty:1}),q=after.economy.exchange[2].payouts[0];
  assert.equal(p.amount,10);assert.equal(p.per,1);
  assert.equal(q.amount,30);assert.equal(q.per,2);
  assert.deepEqual(q.components,[{revision:0,units:10,amount:10},{revision:1,units:20,amount:20}]);
  assert.equal(q.componentsComplete,true);assert.equal(totalCash(after),totalCash(g));
});
test("直営子会社の自己株/実保有簿価/議決権/basisは分割後も一致、不整合と端株/端価格/lot/株数拒否",()=>{
  const g=internalDividend(),x=g.economy.exchange[1],b=g.economy.firms[1].book;
  x.issued=12;x.treasury=2;post(b,A.Treasury,A.Cash,601);
  const next=stockOrder(g,{type:"split",qty:2}),a=next.economy.exchange[1];
  assert.equal(a.issued,24);assert.equal(a.treasury,4);assert.equal(a.holders[2].qty,20);
  assert.equal(a.holders[2].cost,1);assert.equal(next.economy.firms[1].book.balance[A.Treasury],601);
  assert.deepEqual(next.group.basis,g.group.basis);auditYenEquity(next);
  g.group.basis[1].cost=2;
  unchanged(g,()=>stockOrder(g,{type:"split",qty:2}),/連結取得原価/);
  const h=fixture(),y=h.economy.exchange[2];
  y.price=301;unchanged(h,()=>stockOrder(h,{type:"split",qty:2}),/割り切れない/);
  y.price=300;unchanged(h,()=>stockOrder(h,{type:"merge",qty:2}),/端株/);
  y.lot=200;unchanged(h,()=>stockOrder(h,{type:"split",qty:2}),/安全/);
  y.lot=1;y.issued=500001;y.founder=499998;
  unchanged(h,()=>stockOrder(h,{type:"split",qty:2}),/100万/);
});
test("破損revision・過去足の不正revisionは新資本/実売買を拒否し、公開quoteも未来推定しない",()=>{
  const g=fixture(),x=g.economy.exchange[2];x.capitalRevision=1;
  unchanged(g,()=>stockOrder(g,{type:"split",qty:2}),/revision/);
  assert.equal(publicYenQuote(x,1),undefined);
  delete x.capitalRevision;
  x.bars=[{week:1,open:300,high:300,low:300,close:300,volume:1,revision:1}];
  unchanged(g,()=>stockOrder(g,{type:"split",qty:2}),/履歴/);
});

const industry=(field="化学",published=14)=>({moneyUnit:"JPY",first:1,last:13,published,sales:100,
  lines:[{category:"実品目",field,wholesaleOwn:100}]});
function indexReady(g,week=14){
  g.week=week;for(const x of g.economy.exchange)if(x.listed)x.publicSegments=[industry("化学",week)];
  return g;
}
function indexFixture(n=3){
  const g={moneyUnit:"JPY",week:14,companies:Array.from({length:n-1},(_,i)=>({name:"法人"+i})),
    book:openBook(1000,0,0,0,undefined,"JPY"),cash:1000,debt:0,
    economy:{firms:Array.from({length:n-1},()=>({book:openBook(1000,0,0,0,undefined,"JPY"),assets:1000,history:[]})),
      exchange:Array.from({length:n},()=>stock(10,[0,0])),investors:[{budget:2000,shares:0},{budget:2000,shares:0}]}};
  return indexReady(g);
}
const recordBoth=g=>{recordStockIndex(g,g.week);recordSectorIndex(g,g.week);};
const broad=g=>g.economy.stockIndex.points.at(-1);
const sector=(g,field="化学")=>g.economy.sectorIndex.sectors[field];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,String(a)+" != "+String(b));
test("円総合・業種指数は実公開時価で基準100、新株発行数だけの変化を中立化し実価格変化を反映",()=>{
  const g=indexReady(fixture());recordBoth(g);
  assert.equal(g.economy.stockIndex.moneyUnit,"JPY");assert.equal(g.economy.sectorIndex.moneyUnit,"JPY");
  assert.deepEqual(indexCapital(g),{cap:9000,listed:3});assert.equal(broad(g).value,100);
  assert.equal(sector(g).points.at(-1).value,100);g.week++;
  const before=JSON.stringify(g),next=stockOrder(g,{type:"issue",qty:2,price:330});
  assert.equal(JSON.stringify(g),before);
  recordBoth(next);
  near(broad(next).value,9300/90);near(sector(next).points.at(-1).value,9300/90);
  assert.deepEqual(indexCapital(next),{cap:9960,listed:3});
  assert.equal(broad(g).week,14);assert.equal(sector(g).points.at(-1).week,14);
});
test("円買戻の実価格変化のみ指数反映、消却/分割は中立、次週の実売買価格は指数に反映",()=>{
  const g=indexReady(fixture());recordBoth(g);g.week++;
  const one=stockOrder(g,{type:"buyback",qty:2}),two=stockOrder(one,{type:"cancel",qty:1});
  assert.equal(two.economy.stockIndex.divisor,one.economy.stockIndex.divisor);
  const three=stockOrder(two,{type:"split",qty:3});recordBoth(three);
  near(broad(three).value,9030/90);near(sector(three).points.at(-1).value,9030/90);
  assert.equal(three.economy.exchange[2].price,101);
  three.week++;
  const next=stockOrder(three,{type:"buy",target:0,qty:1});recordBoth(next);
  assert.ok(broad(next).value>broad(three).value);
  near(broad(next).value,sector(next).points.at(-1).value);
});
test("円IPOは新時価そのものを指数上昇にせず、業種3社条件で初回実指数を開始",()=>{
  const g=ipoFixture();g.week=13;indexReady(g,13);recordBoth(g);
  assert.equal(broad(g).value,100);assert.equal(broad(g).listed,2);assert.equal(sector(g),undefined);
  g.week=14;
  const next=stockOrder(g,{type:"ipo",qty:1});
  // Native public segment evidence only; no private industry inference.
  next.economy.exchange[2].publicSegments=[industry("化学",14)];
  recordBoth(next);
  near(broad(next).value,100);assert.equal(broad(next).listed,3);
  assert.equal(sector(next).points.at(-1).value,100);assert.equal(sector(next).points.at(-1).listed,3);
});
test("円自然破綻は価値喪失を一度含め、業種3社未満は終端、明示資本退場は指数中立",()=>{
  const g=indexFixture();recordBoth(g);g.week++;
  const prior=indexPosition(g,0);g.economy.firms[0].book.failed=g.week;
  reweightStockIndex(g,0,prior);reweightSectorIndex(g,0,prior);
  recordBoth(g);
  near(broad(g).value,200/3);
  const end=sector(g).points.at(-1);near(end.value,200/3);assert.equal(end.terminal,true);assert.equal(end.listed,3);
  const exit=indexFixture(4);recordBoth(exit);exit.week++;
  const before=indexPosition(exit,0);
  exit.economy.firms[0].book.closed=true;exit.economy.exchange[0].listed=false;
  reweightStockIndex(exit,0,before);reweightSectorIndex(exit,0,before);
  recordBoth(exit);near(broad(exit).value,100);near(sector(exit).points.at(-1).value,100);
});
test("円業種移籍は旧採用企業の実価格変化後に新構成へ中立化、未知/他通貨の公表業種は不採用",()=>{
  const g=indexFixture(4);recordBoth(g);g.week++;
  g.economy.exchange[0].publicSegments=[industry("電機",g.week)];
  recordBoth(g);near(sector(g).points.at(-1).value,100);
  g.week++;g.economy.exchange[1].price=600;g.economy.exchange[1].quoteWeek=g.week;
  recordBoth(g);near(sector(g).points.at(-1).value,400/3);
  g.week++;g.economy.exchange[2].publicSegments=[{...industry("化学",g.week),moneyUnit:undefined}];
  recordBoth(g);assert.equal(g.economy.sectorIndex.adopted["firm:2"],undefined);
});
test("円指数の未観測/未来quote/時価総額overflowは欠測、再開時は旧系列に接続しない",()=>{
  const g=indexFixture();recordBoth(g);g.week++;
  delete g.economy.exchange[0].quoteWeek;
  recordBoth(g);assert.equal(g.economy.stockIndex.missing.reason,"株価未観測");
  assert.equal(g.economy.stockIndex.points.length,1);assert.equal(sector(g).missing.reason,"株価未観測");
  g.week++;g.economy.exchange[0].quoteWeek=g.week;
  recordBoth(g);assert.equal(broad(g).series,1);assert.equal(broad(g).value,100);
  assert.equal(sector(g).points.at(-1).series,2);assert.equal(sector(g).points.at(-1).value,100);
  assert.deepEqual(g.economy.stockIndex.points.map(p=>p.week),[14,16]);
  const huge=indexFixture();huge.economy.exchange.forEach(x=>x.price=Math.floor(MAX_MONEY/x.issued));
  recordBoth(huge);assert.equal(yenIndexCapital(huge).cap,undefined);
  assert.equal(huge.economy.stockIndex.missing.reason,"時価総額安全上限");
  assert.equal(sector(huge).missing.reason,"時価総額安全上限");
  assert.throws(()=>indexCapital(huge),/安全上限/);
  const future=indexFixture();future.economy.exchange[0].quoteWeek=future.week+1;recordBoth(future);
  assert.equal(future.economy.stockIndex.missing.reason,"株価未観測");
});
test("円指数は旧系列・混在銘柄・過去の今日値からの再構築を拒否して全状態不変",()=>{
  const g=indexFixture();g.economy.stockIndex={series:0,points:[],divisor:90};
  unchanged(g,()=>recordStockIndex(g,g.week),/旧株価指数/);delete g.economy.stockIndex;
  g.economy.sectorIndex={lastWeek:13,adopted:{},sectors:{}};
  unchanged(g,()=>recordSectorIndex(g,g.week),/旧業種指数/);delete g.economy.sectorIndex;
  g.economy.exchange[0].moneyUnit=undefined;
  unchanged(g,()=>recordStockIndex(g,g.week),/不正/);g.economy.exchange[0].moneyUnit="JPY";
  unchanged(g,()=>recordStockIndex(g,g.week-1),/不正/);
  recordBoth(g);const before=JSON.stringify(g);recordBoth(g);assert.equal(JSON.stringify(g),before);
});

test("新業種構成だけの欠測は旧構成の実価格終端を消さず、欠測を併記して別系列で再開",()=>{
  const g=indexFixture(4);g.economy.exchange[3].publicSegments=[industry("電機",14)];
  recordBoth(g);assert.equal(sector(g).points[0].listed,3);
  g.week++;g.economy.exchange[3].publicSegments=[industry("化学",g.week)];
  delete g.economy.exchange[3].quoteWeek;g.economy.exchange[1].price=600;g.economy.exchange[1].quoteWeek=g.week;
  recordBoth(g);
  const end=sector(g).points.at(-1);near(end.value,400/3);assert.equal(end.terminal,true);
  assert.equal(end.week,15);assert.equal(sector(g).missing.week,15);
  assert.equal(sector(g).missing.reason,"株価未観測");assert.equal(sector(g).divisor,undefined);
  g.week++;g.economy.exchange[3].quoteWeek=g.week;recordBoth(g);
  assert.equal(sector(g).points.at(-1).series,2);assert.equal(sector(g).points.at(-1).value,100);
  assert.equal(sector(g).points.length,3);
});

const intent=(investor,target,side,limit,qty=1)=>({investor,target,side,limit,qty,score:0});
test("円public signalは完備実績と同単位予想だけ使用、52週未観測は旧年換算reportを混ぜない",()=>{
  const x=stock(100,[0,0]);x.issued=100;x.price=1000;x.lot=100;x.quoteWeek=52;
  const actuals=[],publicFinancials=[];
  for(let first=1;first<=52;first+=13){
    const last=first+12;
    actuals.push({moneyUnit:"JPY",complete:true,first,last,published:last,result:{sales:100000,operating:10000,net:5000}});
    publicFinancials.push({moneyUnit:"JPY",first,last,published:last,startAssets:120000,endAssets:120000,startEquity:100000,
      endEquity:100000,cash:300,debt:100,depreciation:200,dividend:1,operatingCF:1200,equipmentAcquired:200,
      equipmentSold:0,freeCashFlow:1000});
  }
  x.outlook={actuals,guidance:[],consensus:[],reviews:[],surprises:[]};x.publicFinancials=publicFinancials;
  const q=publicYenStockSignal(x,52);assert.equal(q.fair,1550);assert.equal(q.observations.financial,true);
  x.adjustment=999999;assert.deepEqual(publicYenStockSignal(x,52),q);
  const result={sales:500000,operating:60000,net:25000};
  const forecast={moneyUnit:"JPY",week:52,forward:{first:53,last:104,range:{low:result,median:result,high:result}}};
  x.outlook.consensus=[forecast];assert.ok(publicYenStockSignal(x,52).fair>q.fair);
  x.outlook.consensus=[{...forecast,week:53}];assert.deepEqual(publicYenStockSignal(x,52),q);
  x.outlook.consensus=[{...forecast,moneyUnit:undefined}];assert.equal(publicYenStockSignal(x,52),undefined);
  x.outlook.consensus=[];x.outlook.actuals=actuals.slice(-1);
  x.report={week:52,annual:999999999,equity:999999999,sales:100000,growth:.5};
  const unknown=publicYenStockSignal(x,52);assert.equal(unknown.fair,1000);assert.equal(unknown.observations.financial,false);
});
test("円分割前の実足/配当を現revisionの比率で比較し、架空momentumや配当増減を作らない",()=>{
  const g=fixture(),x=g.economy.exchange[2];g.week=1;profit(g,2,20);
  const paid=stockOrder(g,{type:"dividend",qty:1}),a=paid.economy.exchange[2];
  a.bars=[{week:1,open:300,high:300,low:300,close:300,volume:1}];
  paid.week=5;
  const prior=publicYenStockSignal(a,5);
  const split=stockOrder(paid,{type:"split",qty:2}),b=split.economy.exchange[2],after=publicYenStockSignal(b,5);
  assert.equal(after.momentum,0);assert.equal(after.observations.momentum,true);
  near(after.yield,prior.yield);assert.equal(after.observations.yield,true);assert.deepEqual(b.bars,a.bars);
  delete b.payouts[0].componentsComplete;delete b.payouts[0].components;
  const unknown=publicYenStockSignal(b,5);
  assert.equal(unknown.yield,0);assert.equal(unknown.observations.yield,false);
});
test("円投資意図は旧style/候補/ハッシュ/数量stepと決定性を維持、予算を限度価格で留保",()=>{
  const g=fixture(),stocks=g.economy.exchange;g.week=13;
  g.economy.demand=100;g.economy.rate=20;
  for(const [i,v] of g.economy.investors.entries())v.profile={...investorProfile(42,i,"機関"),risk:1,reserve:0,maxPosition:1,targetHoldings:10,activity:1};
  const market=investorMarket(stocks,2,13),legacy=investorMarket(stocks.map(x=>({...x,moneyUnit:undefined})),2,13);
  for(const [i,v] of g.economy.investors.entries()){
    const a=investorIntents(market,v,i,42,13),b=investorIntents(legacy,v,i,42,13);
    assert.deepEqual(a,b);
    assert.ok(a.filter(o=>o.side==="buy").reduce((n,o)=>n+o.limit*o.qty,0)<=v.budget);
    assert.ok(a.every(o=>o.qty<=4&&Number.isSafeInteger(o.limit)));
  }
  const before=JSON.stringify(g),one=planYenAuction(g,13),two=planYenAuction(g,13);
  assert.deepEqual(one,two);assert.equal(JSON.stringify(g),before);
});
test("円投資家portfolioの未観測・安全上限超過では架空余力を生成しない",()=>{
  const huge=stock(0,[10]);huge.price=Math.floor(MAX_MONEY/huge.issued);
  const market=investorMarket([huge,{...huge,funds:[10]}],1,13);
  const v={budget:100,shares:10,profile:investorProfile(42,0,"機関")};
  assert.equal(market.portfolioValue[0],undefined);assert.deepEqual(investorIntents(market,v,0,42,13),[]);
  const missing={...huge,quoteWeek:undefined};
  const m=investorMarket([missing],1,13);
  assert.equal(m.portfolioValue[0],undefined);assert.equal(m.positions.get(0).get(0),10);
  assert.deepEqual(investorIntents(m,v,0,42,13),[]);
});
test("円純粋auction計画は同価格生成順・価格優先・クロス/残余を保持、実財布/全株数計画と原本不変",()=>{
  const g=fixture(),x=g.economy.exchange[0];
  for(let i=0;i<2;i++){g.economy.investors.push({budget:2000,shares:0});g.economy.exchange.forEach(y=>y.funds.push(0));}
  x.founder--;x.funds[2]=1;
  const orders=[intent(3,0,"buy",310),intent(0,0,"buy",310),intent(1,0,"sell",295),intent(2,0,"sell",290)];
  const before=JSON.stringify(g),raw=JSON.stringify(orders),r=planYenAuction(g,1,new Set(),orders);
  assert.equal(JSON.stringify(g),before);assert.equal(JSON.stringify(orders),raw);
  assert.deepEqual(r.fills,[{issuer:0,buyer:3,seller:2,price:300,quantity:1,amount:300},
    {issuer:0,buyer:0,seller:1,price:303,quantity:1,amount:303}]);
  assert.deepEqual(r.budgets,[1697,2303,2300,1700]);assert.deepEqual(r.funds[0],[3,0,0,1]);
  const noncross=planYenAuction(g,1,new Set(),[intent(3,0,"buy",290),intent(2,0,"sell",310)]);
  assert.deepEqual(noncross.fills,[]);assert.deepEqual(noncross.budgets,g.economy.investors.map(v=>v.budget));
  assert.deepEqual(noncross.funds,g.economy.exchange.map(x=>x.funds));
});
test("円auctionの複数注文過剰予約・同一銘柄両注文・売株数/停止・財布overflowを原子的に拒否",()=>{
  const g=fixture(),run=orders=>planYenAuction(g,1,new Set(),orders);
  g.economy.investors[0].budget=500;
  unchanged(g,()=>run([intent(0,0,"buy",300),intent(0,1,"buy",300)]),/予約/);
  g.economy.investors[0].budget=2000;
  unchanged(g,()=>run([intent(0,0,"buy",300),intent(0,0,"sell",300)]),/重複/);
  unchanged(g,()=>run([intent(1,0,"sell",300,2)]),/保有株数/);
  unchanged(g,()=>planYenAuction(g,1,new Set([0]),[intent(0,0,"buy",300)]),/注文/);
  g.economy.investors[1].budget=MAX_MONEY;
  unchanged(g,()=>run([intent(0,0,"buy",310),intent(1,0,"sell",290)]),/安全/);
  unchanged(g,()=>clearMarket(g.economy,1,new Set(),()=>{}),/未接続/);
  unchanged(g,()=>prepareInvestorUniverse(g,"seed"),/未接続/);
  unchanged(g,()=>Array.from(proposals(g,14)),/未接続/);
});

function actualAuctionFixture(){
  const g=indexReady(fixture());g.economy.demand=100;g.economy.rate=20;
  recordBoth(g);g.week=15;
  for(let i=0;i<2;i++){g.economy.investors.push({budget:2000,shares:0});g.economy.exchange.forEach(x=>x.funds.push(0));}
  for(const [i,v] of g.economy.investors.entries())v.profile={
    ...investorProfile(42,i,"機関"),risk:1,reserve:0,maxPosition:i<2 ? .01 : 1,targetHoldings:10,activity:1};
  for(let seed=0;seed<100;seed++){
    g.economy.capitalSeed=seed;const p=planYenAuction(g,g.week);
    if(p.fills.length)return {g,p};
  }
  assert.fail("決定的な実auction交差fixtureを生成できません");
}
test("円週次実auctionは原本から同週純粋計画を再生成、実fund財布/保有/price-OHLC/quoteWeekを一括確定",()=>{
  const {g,p}=actualAuctionFixture(),cash=totalCash(g),e=g.economy,old=e.exchange,book=g.book,
    books=e.firms.map(f=>f.book),index=JSON.stringify([e.stockIndex,e.sectorIndex]);
  const ledger=JSON.stringify([book,...books]),actual=p.fills;
  matchStocks(g,g.week);
  assert.equal(g.economy,e);assert.deepEqual(e.auction,{moneyUnit:"JPY",week:g.week,fills:actual.length});
  assert.deepEqual(e.investors.map(v=>v.budget),p.budgets);assert.deepEqual(e.exchange.map(x=>x.funds),p.funds);
  assert.equal(totalCash(g),cash);assert.equal(g.book,book);
  assert.ok(e.firms.every((f,i)=>f.book===books[i]));assert.equal(JSON.stringify([g.book,...e.firms.map(f=>f.book)]),ledger);
  assert.equal(JSON.stringify([e.stockIndex,e.sectorIndex]),index);auditYenEquity(g);
  for(const [id,x] of e.exchange.entries()){
    const trades=actual.filter(r=>r.issuer===id);
    if(!trades.length){assert.equal(x,old[id]);assert.equal(x.quoteWeek,old[id].quoteWeek);assert.deepEqual(x.bars,old[id].bars);continue;}
    const prices=trades.map(r=>r.price),last=prices.at(-1);
    assert.equal(x.price,last);assert.equal(x.quoteWeek,g.week);
    assert.deepEqual(x.bars.at(-1),{week:g.week,open:prices[0],high:Math.max(...prices),low:Math.min(...prices),close:last,
      volume:trades.reduce((n,r)=>n+r.quantity,0)});
    assert.equal(x.issued,old[id].issued);assert.equal(x.treasury,old[id].treasury);assert.equal(x.founder,old[id].founder);
    assert.deepEqual(x.holders,old[id].holders);
  }
  const after=JSON.stringify(g);matchStocks(g,g.week);assert.equal(JSON.stringify(g),after);
  const cap=indexCapital(g).cap,divisor=e.stockIndex.divisor;recordBoth(g);near(broad(g).value,cap/divisor);
});
test("円実auction後続足volume overflowは全fill/財布/保有/指数/auction観測を原子拒否",()=>{
  const {g,p}=actualAuctionFixture(),id=p.fills.at(-1).issuer,x=g.economy.exchange[id];
  x.bars=[{week:g.week,open:x.price,high:x.price,low:x.price,close:x.price,volume:MAX_MONEY}];x.quoteWeek=g.week;
  assert.ok(planYenAuction(g,g.week).fills.some(f=>f.issuer===id));
  const before=JSON.stringify(g),stocks=g.economy.exchange,investors=g.economy.investors,book=g.book;
  assert.throws(()=>matchStocks(g,g.week),/安全/);
  assert.equal(JSON.stringify(g),before);assert.equal(g.economy.exchange,stocks);
  assert.equal(g.economy.investors,investors);assert.equal(g.book,book);
});
test("円未成立auctionは実価格・履歴・wallet/株数/参照を維持し同週一度のみ、旧/未来記録は拒否",()=>{
  const g=fixture();g.economy.demand=100;g.economy.rate=20;
  const e=g.economy,stocks=e.exchange,investors=e.investors,firms=e.firms,book=g.book;
  const before=JSON.stringify([stocks,investors,firms,book]);
  matchStocks(g,1);
  assert.deepEqual(e.auction,{moneyUnit:"JPY",week:1,fills:0});assert.equal(e.exchange,stocks);
  assert.equal(e.investors,investors);assert.equal(e.firms,firms);assert.equal(g.book,book);
  assert.equal(JSON.stringify([stocks,investors,firms,book]),before);
  const after=JSON.stringify(g);matchStocks(g,1);assert.equal(JSON.stringify(g),after);
  e.auction={week:1,fills:0};unchanged(g,()=>matchStocks(g,1),/既存履歴/);
  e.auction={moneyUnit:"JPY",week:2,fills:0};unchanged(g,()=>matchStocks(g,1),/既存履歴/);
});
function disclosureAuction(){
  const g=fixture();g.economy.demand=100;g.economy.rate=20;g.week=13;
  for(let w=1;w<=13;w++){post(g.book,A.Cash,A.Sales,300);closeBook(g.book,w);}
  g.cash=g.book.balance[A.Cash];return g;
}
test("実公開決算イベントは未約定でも独立、同週実auction/公開の二重実行はしない",()=>{
  const g=disclosureAuction(),book=JSON.stringify(g.book),price=g.economy.exchange[2].price;
  matchStocks(g,13);const x=g.economy.exchange[2];
  assert.equal(g.economy.auction.fills,0);assert.equal(x.outlook.actuals.length,1);
  assert.equal(x.outlook.actuals[0].result.sales,3900);assert.equal(x.outlook.actuals[0].moneyUnit,"JPY");
  assert.equal(x.publicFinancials[0].cash,g.cash);assert.equal(x.report,undefined);
  assert.equal(x.events[0].text,"四半期決算");
  assert.equal(x.price,price);assert.equal(x.quoteWeek,1);assert.deepEqual(x.bars,[]);
  assert.equal(JSON.stringify(g.book),book);
  const after=JSON.stringify(g);matchStocks(g,13);assert.equal(JSON.stringify(g),after);
  const already=disclosureAuction();publishQuarter(already,2,already.book.quarters[0],13);
  already.economy.exchange[2].ir={week:13,message:"製品 発売",impact:.2,clarity:80};
  matchStocks(already,13);const y=already.economy.exchange[2];
  assert.equal(y.outlook.actuals.length,1);assert.deepEqual(y.irWeeks,[13]);
  const done=JSON.stringify(already);matchStocks(already,13);assert.equal(JSON.stringify(already),done);
});
test("円実auctionでは実停止銘柄の約定/quoteを更新せず、真の破綻停止ログだけ一度記録",()=>{
  const g=fixture();g.economy.demand=100;g.economy.rate=20;g.week=2;
  g.economy.firms[0].book.failed=2;
  const x=g.economy.exchange[0],other=g.economy.exchange[1],prior=JSON.stringify(x.funds);
  matchStocks(g,2);
  const stopped=g.economy.exchange[0];
  assert.equal(JSON.stringify(stopped.funds),prior);assert.equal(stopped.price,x.price);assert.equal(stopped.quoteWeek,x.quoteWeek);
  assert.deepEqual(stopped.bars,x.bars);assert.equal(stopped.events[0].text,"倒産・売買停止");
  assert.equal(g.economy.exchange[1],other);
  const after=JSON.stringify(g);matchStocks(g,2);assert.equal(JSON.stringify(g),after);
});

function acquisitionFixture(){
  const g=fixture(),x=g.economy.exchange[1],f=g.economy.firms[1];
  x.listed=false;delete x.quoteWeek;
  f.business={inventory:{},direct:false,groups:[]};
  return g;
}
test("円実支配取得1社：株式代金は実売手へ、実当週PL込純資産・取得原価・Goodwill・openingを同一取引で記録",()=>{
  const g=acquisitionFixture(),target=g.economy.firms[1].book;
  post(target,A.Cash,A.Sales,100);
  const before=JSON.stringify(g),cash=totalCash(g),q=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6});
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),cash);auditYenEquity(q);
  const x=q.economy.exchange[1],basis=q.group.basis[1];
  assert.equal(x.holders[2].qty,6);assert.equal(x.holders[2].cost,1200);assert.equal(x.founderCash,1200);
  assert.equal(q.cash,500);assert.equal(q.book.balance[A.Securities],1500);
  assert.equal(basis.moneyUnit,"JPY");assert.equal(basis.parent,2);assert.equal(basis.week,1);
  assert.equal(basis.net,1100);assert.equal(basis.cost,1200);assert.equal(basis.ratio,.6);
  assert.equal(basis.goodwill,540);assert.equal(basis.acquiredUnits,6);assert.equal(basis.acquiredOutstanding,10);
  assert.equal(basis.acquiredCost,1200);assert.deepEqual(basis.opening,target.delta);
  assert.deepEqual(q.economy.firms[1].book,target);assert.equal(q.economy.firms[1].assets,1100);
  assert.equal(q.economy.firms[1].business.direct,false);assert.equal(access(q,1).maySupervise,true);
  assert.equal(access(q,1).mayDirect,false);auditYenGroupBasis(q);
  assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);
  assert.deepEqual(q.group.rows,[]);
});
test("円100%取得は実議決権と正確な取得basis、既定は自律経営のまま",()=>{
  const g=acquisitionFixture(),before=JSON.stringify(g),cash=totalCash(g);
  const q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),cash);auditYenGroupBasis(q);
  const x=q.economy.exchange[1],b=q.group.basis[1];
  assert.equal(x.holders[2].qty,10);assert.equal(x.founder,0);assert.equal(b.ratio,1);
  assert.equal(b.goodwill,200);assert.equal(b.acquiredCost,1200);assert.equal(access(q,1).mayDirect,true);
  assert.equal(q.economy.firms[1].business.direct,false);
});
test("円支配取得の実basisは負の純資産も保持、現金等の旧万円連結関数へ誤流入しない",()=>{
  const g=acquisitionFixture(),target=g.economy.firms[1].book;
  post(target,A.Admin,A.Unpaid,2000);
  const q=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6}),b=q.group.basis[1];
  assert.equal(b.net,-1000);assert.equal(b.goodwill,1800);auditYenGroupBasis(q);
  for(const action of [()=>syncGroup(q),()=>standalone(q,1,1),
    ()=>absorbPeriod(q,1),()=>groupAction(q,{type:"groupAction",action:"mode",id:1,direct:true}),
    ()=>finance(q,2,1,"loan",1),()=>directView(q,1),()=>previewReorganization(q,{})])
    unchanged(q,action,/未接続/);
});
test("円支配離脱・内輪移管、対象が持つ別子会社・未接続貸付/内部利益・不整合basisを拒否",()=>{
  const original=acquisitionFixture();
  const q=stockOrder(original,{type:"acquire",target:1,price:200,qty:6,minimum:6});
  unchanged(q,()=>planYenOwnershipTransfer(q,1,[leg(company(0),1)],[leg(company(2),1)]),/支配離脱|直接親会社/);
  q.economy.exchange[1].listed=true;q.economy.exchange[1].quoteWeek=1;
  unchanged(q,()=>stockOrder(q,{type:"sell",target:1,qty:1}),/支配離脱/);
  const bad=acquisitionFixture(),x=bad.economy.exchange[0];
  x.holders[1].qty=6;x.founder-=2;
  unchanged(bad,()=>stockOrder(bad,{type:"acquire",target:1,price:200,qty:6,minimum:6}),/複数社/);
  const deferred=acquisitionFixture();
  deferred.economy.firms[1].business.inventory={p:{deferred:1}};
  unchanged(deferred,()=>stockOrder(deferred,{type:"acquire",target:1,price:200,qty:6,minimum:6}),/内部利益/);
  const loan=acquisitionFixture();
  post(loan.book,A.Securities,A.Cash,1);loan.cash--;
  post(loan.economy.firms[1].book,A.Cash,A.Loan,1);loan.economy.firms[1].book.internalDebt=1;
  loan.group.loans.push({from:2,to:1,amount:1});
  unchanged(loan,()=>stockOrder(loan,{type:"acquire",target:1,price:200,qty:6,minimum:6}),/貸付/);
  const mixed=acquisitionFixture();delete mixed.group.moneyUnit;
  unchanged(mixed,()=>stockOrder(mixed,{type:"acquire",target:1,price:200,qty:6,minimum:6}),/単位/);
  q.group.basis[1].goodwill++;
  unchanged(q,()=>stockOrder(q,{type:"buy",target:0,qty:1}),/取得原価/);
});

test("円支配維持の追加取得は実支払額とminorityCash、元取得事実・のれんを維持",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6});
  const original=structuredClone(q.group.basis[1]),before=JSON.stringify(q),cash=totalCash(q);
  const next=stockOrder(q,{type:"acquire",target:1,price:200,qty:1,minimum:1}),b=next.group.basis[1];
  assert.equal(JSON.stringify(q),before);assert.equal(totalCash(next),cash);
  assert.equal(next.cash,q.cash-200);assert.equal(next.group.minorityCash,-200);assert.equal(next.group.exitGain,0);
  assert.deepEqual(b,{...original,cost:1400,ratio:.7});auditYenGroupBasis(next);
  assert.equal(next.economy.exchange[1].holders[2].qty,7);
  assert.deepEqual(next.economy.firms[1].book,q.economy.firms[1].book);
});
test("円新規100%上場取得から外部部分売却へ、実原価・現金・損益と直営権・focus解除",()=>{
  const g=acquisitionFixture(),a=g.economy.firms[0].book,x=g.economy.exchange[1];
  post(g.book,A.Cash,A.Securities,300);post(a,A.Loan,A.Cash,300);a.internalDebt=0;
  post(g.book,A.Cash,A.Capital,3000);g.cash=g.book.balance[A.Cash];delete g.group;
  x.listed=true;x.quoteWeek=1;
  const q=stockOrder(g,{type:"acquire",target:1,price:400,qty:10,minimum:10});
  assert.equal(q.group.moneyUnit,"JPY");assert.equal(q.group.basis[1].ratio,1);
  q.economy.firms[1].business.direct=true;q.economy.firms[1].business.groups=[{proposal:{id:1},delegation:{id:1}}];q.group.focus=1;
  const original=structuredClone(q.group.basis[1]),prev=JSON.stringify(q),cash=totalCash(q);
  const next=stockOrder(q,{type:"sell",target:1,qty:1}),b=next.group.basis[1],price=next.economy.exchange[1].price,gain=price-400;
  assert.equal(JSON.stringify(q),prev);assert.equal(totalCash(next),cash);assert.equal(price,396);
  assert.equal(next.cash,q.cash+price);assert.equal(next.group.minorityCash,price);assert.equal(next.group.exitGain,-gain);
  assert.deepEqual(b,{...original,cost:3600,ratio:.9,realized:gain});
  assert.equal(next.group.focus,undefined);assert.equal(next.economy.firms[1].business.direct,undefined);
  assert.deepEqual(next.economy.firms[1].business.groups,[{proposal:undefined,delegation:undefined}]);
  assert.equal(access(next,1).mayDirect,false);assert.equal(access(next,1).maySupervise,true);auditYenGroupBasis(next);
  // From majority to majority, accumulator overflow must leave the source untouched.
  next.group.minorityCash=MAX_MONEY;
  unchanged(next,()=>stockOrder(next,{type:"sell",target:1,qty:1}),/安全/);
});

test("円実グループ貸付・分割返済・最終残額、実財布/Loan/Securities/内部Debt・CFと貸借の共同確定",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  const cash=totalCash(q),prior=JSON.stringify(q),basis=structuredClone(q.group.basis),stock=q.economy.exchange[1];
  const loan=groupAction(q,{type:"groupAction",action:"loan",id:1,amount:301});
  assert.equal(JSON.stringify(q),prior);assert.equal(totalCash(loan),cash);
  assert.equal(loan.cash,q.cash-301);assert.equal(loan.book.balance[A.Securities],q.book.balance[A.Securities]+301);
  const b=loan.economy.firms[1].book;
  assert.equal(b.balance[A.Cash],q.economy.firms[1].book.balance[A.Cash]+301);
  assert.equal(b.balance[A.Loan],-301);assert.equal(b.internalDebt,301);assert.equal(loan.economy.firms[1].debt,0);
  assert.deepEqual(loan.group.loans,[...q.group.loans,{from:2,to:1,amount:301}]);assert.equal(loan.group.capital,301);
  assert.deepEqual(loan.group.basis,basis);auditYenGroupBasis(loan);
  assert.equal(loan.economy.exchange[1].price,stock.price);assert.deepEqual(loan.economy.exchange[1].bars,stock.bars);
  assert.equal(loan.news[0].title,"B 貸付 301円");
  const partial=groupAction(loan,{type:"groupAction",action:"repay",id:1,amount:300});
  assert.equal(partial.group.loans.at(-1).amount,1);assert.equal(partial.group.capital,1);
  auditYenGroupBasis(partial);assert.equal(totalCash(partial),cash);
  const done=groupAction(partial,{type:"groupAction",action:"repay",id:1,amount:1});
  assert.equal(done.group.loans.at(-1).amount,0);assert.equal(done.group.capital,0);
  assert.equal(done.cash,q.cash);assert.equal(done.book.balance[A.Securities],q.book.balance[A.Securities]);
  assert.deepEqual(done.economy.firms[1].book.balance,q.economy.firms[1].book.balance);
  assert.equal(done.economy.firms[1].book.internalDebt,0);auditYenGroupBasis(done);
});
test("円内部金融の少数株主保護・外部/停止・貸付/返済不足・overflowを原子拒否",()=>{
  const g=acquisitionFixture(),major=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6}),
    full=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  const command=(g,action,amount,id=1)=>groupAction(g,{type:"groupAction",action,id,amount});
  unchanged(major,()=>command(major,"loan",1),/完全支配/);
  unchanged(full,()=>command(full,"loan",1,0),/実子会社/);
  unchanged(full,()=>command(full,"loan",501),/資金不足/);
  unchanged(full,()=>command(full,"loan",1.1),/金額/);
  unchanged(full,()=>command(full,"repay",1),/貸付残高/);
  unchanged(full,()=>command(full,"mode",1),/未接続/);
  const q=command(full,"loan",1);
  unchanged(q,()=>command(q,"repay",2),/貸付残高/);
  const overflow=structuredClone(full);overflow.group.capital=MAX_MONEY;
  unchanged(overflow,()=>command(overflow,"loan",1),/安全/);
  full.economy.firms[1].book.failed=1;
  unchanged(full,()=>command(full,"loan",1),/完全支配/);
});

test("円完全子会社への実内部出資：全払込額301円と最低1単位、実Book/basis/内部CFのみ増加",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  const original=structuredClone(q.group.basis[1]),before=JSON.stringify(q),cash=totalCash(q);
  const fund=(g,amount)=>groupAction(g,{type:"groupAction",action:"fund",id:1,amount});
  const a=fund(q,301),x=a.economy.exchange[1];
  assert.equal(JSON.stringify(q),before);assert.equal(totalCash(a),cash);
  assert.equal(x.issued,11);assert.equal(x.holders[2].qty,11);assert.equal(x.holders[2].cost,1501);
  assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);
  assert.equal(a.cash,q.cash-301);assert.equal(a.book.balance[A.Securities],q.book.balance[A.Securities]+301);
  assert.equal(a.economy.firms[1].book.balance[A.Cash],q.economy.firms[1].book.balance[A.Cash]+301);
  assert.equal(a.economy.firms[1].book.balance[A.Capital],q.economy.firms[1].book.balance[A.Capital]-301);
  assert.equal(a.group.capital,301);assert.deepEqual(a.group.basis[1],{...original,cost:1501});auditYenGroupBasis(a);
  const b=fund(a,1);assert.equal(b.economy.exchange[1].issued,12);assert.equal(b.group.capital,302);
  assert.equal(b.group.basis[1].cost,1502);assert.equal(totalCash(b),cash);auditYenGroupBasis(b);
  unchanged(b,()=>fund(b,199),/出資余力/);
});
test("円上場内部出資は現株価・実足不変、現在資本snapshotの実週と総合/業種指数を中立化",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  const x=q.economy.exchange[1];x.listed=true;x.quoteWeek=1;
  indexReady(q);recordBoth(q);q.week=15;
  const prior=JSON.stringify(q),old=q.economy.stockIndex.divisor,cap=indexCapital(q).cap;
  const r=groupAction(q,{type:"groupAction",action:"fund",id:1,amount:301}),after=r.economy.exchange[1];
  assert.equal(JSON.stringify(q),prior);assert.equal(after.quoteWeek,15);assert.equal(after.price,x.price);
  assert.deepEqual(after.bars,x.bars);assert.equal(after.adjustment,301);
  near(indexCapital(r).cap/r.economy.stockIndex.divisor,cap/old);
  recordBoth(r);near(broad(r).value,100);near(sector(r).points.at(-1).value,100);
});
test("円監督下の非上場少数株主付き子会社に実総額配当：実親6割・外部創業者4割、同じpayout履歴",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6});profit(q,1,100);
  const before=JSON.stringify(q),cash=totalCash(q),b=q.group.basis[1];
  const command=(amount)=>groupAction(q,{type:"groupAction",action:"dividend",id:1,amount});
  const r=command(100),x=r.economy.exchange[1];
  assert.equal(JSON.stringify(q),before);assert.equal(totalCash(r),cash);
  assert.equal(r.cash,q.cash+60);assert.equal(r.group.income,60);assert.equal(x.founderCash,q.economy.exchange[1].founderCash+40);
  assert.equal(x.holders[2].income,60);assert.equal(x.payouts.at(-1).amount,100);
  assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);assert.deepEqual(r.group.basis[1],b);
  assert.equal(r.group.capital,undefined);auditYenGroupBasis(r);
  unchanged(q,()=>command(11),/倍数/);unchanged(q,()=>command(110),/剰余金/);
  unchanged(q,()=>groupAction(q,{type:"groupAction",action:"fund",id:1,amount:10}),/完全支配/);
  q.group.income=MAX_MONEY;unchanged(q,()=>command(10),/安全/);
});

function closeGroupFixture(g,week){
  g.week=week;g.items??=[];
  closeBook(g.book,week);g.cash=g.book.balance[A.Cash];
  for(const f of g.economy.firms)if(f.business)closeBook(f.book,week);
  return g;
}
test("円純粋連結実報告：取得前売上を除外、取得時純資産/現金と取得後税・営業CFを区別",()=>{
  const g=acquisitionFixture();post(g.economy.firms[1].book,A.Cash,A.Sales,100);
  const q=stockOrder(g,{type:"acquire",target:1,price:200,qty:6,minimum:6});
  post(q.economy.firms[1].book,A.Cash,A.Sales,200);closeGroupFixture(q,1);
  const before=JSON.stringify(q),r=yenGroupReport(q,1);
  assert.equal(JSON.stringify(q),before);assert.equal(r.moneyUnit,"JPY");
  assert.equal(r.sales,200);assert.equal(r.operating,200);assert.equal(r.net,140);
  assert.equal(r.goodwill,540);assert.equal(r.minority,496);assert.equal(r.minorityProfit,56);
  assert.equal(r.cash,1739);assert.equal(r.assets,2580);assert.equal(r.liabilities,0);assert.equal(r.equity,2084);
  // Real parent opening cash 2,000: outside loan -300, acquisition -1,200, acquired cash +1,099; post-acquisition operating cash +140.
  assert.equal(r.operatingCF,140);assert.equal(r.investingCF,-401);assert.equal(r.financingCF,0);
  assert.equal(q.group.rows.length,0);
});
test("円純粋連結の内部貸付/出資/配当/掛売買と実在庫未実現利益を同時消去・CF一致",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  post(q.economy.firms[1].book,A.Cash,A.Sales,100);closeGroupFixture(q,1);
  const opening=yenGroupReport(q,1),cash=opening.cash;q.week=2;
  const action=(g,action,amount)=>groupAction(g,{type:"groupAction",action,id:1,amount});
  // The 1 yen internal contribution adds one trading unit: 11 units × 4 yen = 44; home taxable ordinary 40+44, tax floor=16.
  const r=action(action(action(q,"loan",301),"fund",1),"dividend",44),b=r.economy.firms[1].book;
  post(r.book,A.Inventory,A.Cash,60);
  post(r.book,A.Receivable,A.Sales,100);post(r.book,A.Cost,A.Inventory,60);
  post(b,A.Inventory,A.Payable,100);
  r.economy.firms[1].business.inventory={product:{qty:1,book:100,deferred:40}};
  r.group.sales=100;r.group.credit=100;
  closeGroupFixture(r,2);
  const before=JSON.stringify(r),report=yenGroupReport(r,2);
  assert.equal(JSON.stringify(r),before);assert.equal(report.sales,0);assert.equal(report.operating,0);
  assert.equal(report.net,-16);assert.equal(report.internalSales,100);assert.equal(report.deferred,40);
  assert.equal(report.credit,100);assert.equal(report.loans,301);assert.equal(report.income,44);
  assert.equal(report.minority,0);assert.equal(report.minorityProfit,0);
  assert.equal(report.operatingCF,-76);assert.equal(report.investingCF,0);assert.equal(report.financingCF,0);
  assert.equal(report.cash,cash-76);assert.equal(report.assets,report.equity+report.liabilities);
  assert.equal(r.group.capital,302);assert.equal(r.group.previousMargin,0);assert.equal(r.group.rows.length,0);
});
test("円連結の実議決権の入れ子は有理比で少数持分を計算、内部保有原価/貸付も消去",()=>{
  const g=acquisitionFixture(),x=g.economy.exchange;
  x[0].holders[1].qty=6;x[0].founder=1;
  x[1].founder=4;x[1].holders[2]={qty:6,cost:1200,realized:0,income:0};
  post(g.book,A.Securities,A.Cash,1200);g.cash-=1200;
  g.economy.firms[0].business={inventory:{},groups:[]};g.items=[];
  g.group.basis={1:captureYenGroupBasis(g,1),0:captureYenGroupBasis(g,0)};
  closeGroupFixture(g,1);closeGroupFixture(g,2);
  const r=yenGroupReport(g,2);
  assert.equal(r.minority,1040);assert.equal(r.loans,300);
  assert.equal(r.goodwill,1);assert.equal(r.assets,r.equity+r.liabilities+r.minority);
  assert.equal(r.operatingCF,0);assert.equal(r.investingCF,0);assert.equal(r.financingCF,0);
});
test("円純粋連結は未閉鎖/欠測、実在庫/内部消去過大、再編未接続の状態を変更せず拒否",()=>{
  const g=acquisitionFixture(),q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  unchanged(q,()=>yenGroupReport(q,1),/実閉鎖|実決算/);
  closeGroupFixture(q,1);
  unchanged(q,()=>yenGroupReport(q,2),/実決算週/);
  const missing=structuredClone(q);missing.economy.firms[1].book.weeks=[];
  unchanged(missing,()=>yenGroupReport(missing,1),/実決算/);
  const inv=structuredClone(q);inv.economy.firms[1].business.inventory={p:{qty:1,book:1}};
  unchanged(inv,()=>yenGroupReport(inv,1),/在庫簿価/);
  const credit=structuredClone(q);credit.group.credit=1;
  unchanged(credit,()=>yenGroupReport(credit,1),/内部売上/);
  const reorg=structuredClone(q);reorg.group.noncash={operating:0,investing:0,financing:0};
  unchanged(reorg,()=>yenGroupReport(reorg,1),/再編/);
});

test("円実連結週確定：取得週の真のPLから連続実週の内部掛売買・在庫未実現利益解消、累計は一度のみリセット",()=>{
  const g=acquisitionFixture();post(g.economy.firms[1].book,A.Cash,A.Sales,100);
  const q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  closeGroupFixture(q,1);const old=q.group,first=yenGroupReport(q,1);
  closeGroup(q,1);assert.notEqual(q.group,old);assert.equal(old.rows.length,0);
  assert.deepEqual(q.group.rows,[first]);assert.equal(q.group.previousMargin,0);
  unchanged(q,()=>closeGroup(q,1),/二重決算/);
  const action=(g,action,amount)=>groupAction(g,{type:"groupAction",action,id:1,amount});
  q.week=2;
  const r=action(action(action(q,"loan",301),"fund",1),"dividend",44),b=r.economy.firms[1].book;
  post(r.book,A.Inventory,A.Cash,60);post(r.book,A.Receivable,A.Sales,100);post(r.book,A.Cost,A.Inventory,60);
  post(b,A.Inventory,A.Payable,100);
  r.economy.firms[1].business.inventory={product:{qty:1,book:100,deferred:40}};
  r.group.sales=100;r.group.credit=100;closeGroupFixture(r,2);
  const bad=structuredClone(r);bad.group.rows[0].cash++;
  unchanged(bad,()=>closeGroup(bad,2),/前回現金/);
  const wrong=structuredClone(r);wrong.group.previousMargin=1;
  unchanged(wrong,()=>closeGroup(wrong,2),/前週未実現利益/);
  const pre=r.group,report=yenGroupReport(r,2);closeGroup(r,2);
  assert.deepEqual(r.group.rows,[first,report]);assert.equal(r.group.previousMargin,40);
  assert.equal(pre.sales,100);assert.equal(pre.capital,302);assert.equal(pre.income,44);
  assert.equal(r.group.sales,0);assert.equal(r.group.credit,0);assert.equal(r.group.income,0);assert.equal(r.group.capital,0);
  assert.equal(r.group.loans.at(-1).amount,301);
  assert.equal(report.cash,first.cash-76);
  r.week=3;
  post(r.book,A.Cash,A.Receivable,100);post(b,A.Payable,A.Cash,100);
  post(b,A.Cash,A.Sales,150);post(b,A.Cost,A.Inventory,100);
  r.economy.firms[1].business.inventory={product:{qty:0,book:0,deferred:0}};
  closeGroupFixture(r,3);closeGroup(r,3);
  const last=r.group.rows.at(-1);
  assert.equal(last.sales,150);assert.equal(last.operating,90);assert.equal(last.net,80);
  assert.equal(last.cash,report.cash+140);assert.equal(last.deferred,0);assert.equal(r.group.previousMargin,0);
  assert.equal(r.group.rows.length,3);assert.deepEqual(r.group.rows.map(row=>row.week),[1,2,3]);
  r.week=5;unchanged(r,()=>closeGroup(r,5),/欠測週/);
});
test("円連結初観測は実週だけ保存・欠測/旧単位履歴拒否、非グループ状態は架空報告を生成しない",()=>{
  const empty=fixture(),prior=JSON.stringify(empty);closeGroup(empty,1);assert.equal(JSON.stringify(empty),prior);
  const g=acquisitionFixture();g.week=5;
  const q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  closeGroupFixture(q,5);closeGroup(q,5);assert.deepEqual(q.group.rows.map(row=>row.week),[5]);
  q.week=6;closeGroupFixture(q,6);
  const old=structuredClone(q);delete old.group.rows[0].moneyUnit;
  unchanged(old,()=>closeGroup(old,6),/既存実週履歴/);
  closeGroup(q,6);assert.deepEqual(q.group.rows.map(row=>row.week),[5,6]);
  // Reverse relative to latest report, but not before the real acquisition week.
  q.week=5;unchanged(q,()=>closeGroup(q,5),/逆順/);
});

function exitFixture(zero=false){
  const g=acquisitionFixture(),x=g.economy.exchange[1],b=g.economy.firms[1].book;
  x.listed=true;x.quoteWeek=1;post(g.book,A.Cash,A.Capital,3000);g.cash+=3000;
  if(zero){
    post(b,A.Inventory,A.Cash,b.balance[A.Cash]);
    g.economy.firms[1].business.inventory={p:{qty:1,book:b.balance[A.Inventory]}};
  }
  const q=stockOrder(g,{type:"acquire",target:1,price:400,qty:10,minimum:10});
  if(!zero)post(q.economy.firms[1].book,A.Cash,A.Sales,100);
  closeGroupFixture(q,1);closeGroup(q,1);q.week=2;
  q.economy.firms[1].business.direct=true;q.economy.firms[1].business.reserve=1;
  q.economy.firms[1].business.groups=[{proposal:{id:1},delegation:{id:1}}];q.group.focus=1;
  return q;
}
test("円上場単体子会社の支配離脱：実外部売却、残持分原価と売却実損益、exitCF/連結損益を同時確定",()=>{
  const g=exitFixture(),prior=JSON.stringify(g),cash=totalCash(g),old=g.group.rows[0],target=g.economy.firms[1].book;
  const q=stockOrder(g,{type:"sell",target:1,qty:6}),x=q.economy.exchange[1],h=x.holders[2],r=q.group.exits[0];
  assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);assert.equal(h.qty,4);assert.equal(h.cost,1600);
  assert.equal(x.price,336);assert.equal(r.cash,1079);assert.equal(r.net,1080);
  assert.equal(r.soldBasis,2400);assert.equal(r.amount,2016);assert.equal(r.gain,-384);assert.equal(r.adjustment,-80);
  assert.equal(q.group.exitCash,1079);assert.equal(q.group.exitGain,-80);assert.deepEqual(q.group.basis,{});
  assert.equal(q.group.focus,undefined);assert.equal(q.economy.firms[1].business.direct,undefined);
  assert.equal(q.economy.firms[1].business.reserve,undefined);assert.deepEqual(q.economy.firms[1].business.groups,[{proposal:undefined,delegation:undefined}]);
  assert.equal(access(q,1).maySupervise,false);assert.deepEqual(q.economy.firms[1].book,target);auditYenGroupBasis(q);
  closeGroupFixture(q,2);closeGroup(q,2);
  const report=q.group.rows.at(-1);assert.equal(report.net,-464);assert.equal(report.operatingCF,0);
  assert.equal(report.investingCF,937);assert.equal(report.financingCF,0);assert.equal(report.cash,old.cash+937);
  assert.equal(report.goodwill,0);assert.equal(report.minority,0);assert.deepEqual(report.exits,[r]);
  assert.equal(q.group.exitCash,0);assert.equal(q.group.exitGain,0);assert.equal(q.group.exits,undefined);
  q.week=3;closeBook(q.book,3);q.cash=q.book.balance[A.Cash];closeGroup(q,3);
  assert.deepEqual(q.group.rows.map(row=>row.week),[1,2,3]);assert.equal(q.group.rows[2].cash,report.cash);
  assert.equal(q.group.rows[2].exits,undefined);
});
test("円0現金退去でも実退出記録・連結CF、未決内部金融/当週活動/前回現金/連続再取得の原子拒否",()=>{
  const g=exitFixture(true),old=g.group.rows[0],sell=g=>stockOrder(g,{type:"sell",target:1,qty:6});
  const pending=structuredClone(g);post(pending.economy.firms[1].book,A.Cash,A.Sales,1);
  unchanged(pending,()=>sell(pending),/支配離脱/);
  const bad=structuredClone(g);bad.group.rows[0].cash++;
  unchanged(bad,()=>sell(bad),/前回連結現金/);
  const loan=groupAction(g,{type:"groupAction",action:"loan",id:1,amount:1});
  unchanged(loan,()=>sell(loan),/支配離脱/);
  const q=sell(g),r=q.group.exits[0];assert.equal(r.cash,0);assert.equal(q.group.exitCash,0);
  unchanged(q,()=>stockOrder(q,{type:"acquire",target:1,price:500,qty:2,minimum:2}),/支配離脱/);
  closeGroupFixture(q,2);closeGroup(q,2);
  assert.deepEqual(q.group.rows.at(-1).exits,[r]);assert.equal(q.group.rows.at(-1).cash,old.cash+r.amount);
});

function privateSaleFixture(){
  const g=acquisitionFixture();
  const q=stockOrder(g,{type:"acquire",target:1,price:120,qty:10,minimum:10});
  post(q.economy.firms[1].book,A.Cash,A.Sales,100);closeGroupFixture(q,1);closeGroup(q,1);q.week=2;
  return q;
}
test("円非上場groupAction相対売却：実簿価参考108円×90%=97円、実投資家順/引受枠・退出・公表値なし",()=>{
  const g=privateSaleFixture(),sell=(g,qty)=>groupAction(g,{type:"groupAction",action:"sell",id:1,amount:qty});
  unchanged(g,()=>sell(g,6),/引受資金不足/);
  g.economy.investors.forEach(v=>v.budget=5000);
  const prior=JSON.stringify(g),cash=totalCash(g),old=g.group.rows[0],oldStock=g.economy.exchange[1],
    q=sell(g,6),x=q.economy.exchange[1],r=q.group.exits[0];
  assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);
  assert.deepEqual(x.funds,[5,1]);assert.equal(q.economy.investors[0].budget,4515);assert.equal(q.economy.investors[1].budget,4903);
  assert.equal(r.listed,false);assert.equal(r.amount,582);assert.equal(r.soldBasis,720);assert.equal(r.gain,-138);assert.equal(r.adjustment,-80);
  assert.equal(x.holders[2].qty,4);assert.equal(x.holders[2].cost,480);
  assert.equal(x.price,oldStock.price);assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);assert.equal(x.archive,undefined);
  assert.equal(q.news[0].title,"B 株式売却 6単位・582円");
  auditYenGroupBasis(q);closeGroupFixture(q,2);closeGroup(q,2);
  const report=q.group.rows.at(-1);assert.equal(report.net,-218);
  assert.equal(report.investingCF,582-r.cash);assert.equal(report.cash,old.cash+582-r.cash);
  assert.deepEqual(report.exits,[r]);
});
test("円非上場支配維持の部分売却・上場groupAction売却の実決済は直接取引と一致、架空quoteなし",()=>{
  const g=privateSaleFixture(),cash=totalCash(g);
  const q=groupAction(g,{type:"groupAction",action:"sell",id:1,amount:1}),x=q.economy.exchange[1];
  assert.equal(totalCash(q),cash);assert.equal(x.holders[2].qty,9);assert.equal(x.holders[2].cost,1080);
  assert.equal(q.group.minorityCash,97);assert.equal(q.group.exitGain,23);
  assert.equal(q.group.basis[1].ratio,.9);assert.equal(q.group.basis[1].goodwill,g.group.basis[1].goodwill);
  assert.equal(q.group.exits,undefined);assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);
  auditYenGroupBasis(q);
  const listed=exitFixture(),a=stockOrder(listed,{type:"sell",target:1,qty:6}),
    b=groupAction(listed,{type:"groupAction",action:"sell",id:1,amount:6});
  assert.deepEqual(b.book,a.book);assert.deepEqual(b.economy.investors,a.economy.investors);assert.deepEqual(b.group,a.group);
  assert.deepEqual(b.economy.exchange[1].bars,a.economy.exchange[1].bars);
});
test("円グループ売却の実親構造権限：完全所有の親会社は直接view未使用でも実持株を外部売却、貸借未精算は拒否",()=>{
  const g=fixture(),x=g.economy.exchange;
  x[0].holders[1].qty=6;x[0].founder=1;
  x[1].founder=0;x[1].holders[2]={qty:10,cost:1,realized:0,income:0};
  post(g.book,A.Securities,A.Cash,1);g.cash--;
  g.economy.firms[0].business={inventory:{},groups:[]};g.economy.firms[1].business={inventory:{},groups:[],direct:false};
  g.group.basis={1:captureYenGroupBasis(g,1),0:captureYenGroupBasis(g,0)};
  closeGroupFixture(g,1);closeGroup(g,1);g.week=2;
  const sell=g=>groupAction(g,{type:"groupAction",action:"sell",id:0,amount:1});
  unchanged(g,()=>sell(g),/先に貸付/);
  // Repay that fixture opening loan with actual Book and ledger entries in a
  // preceding settlement before building a fresh prior consolidated week.
  const b=fixture(),y=b.economy.exchange;
  y[0].holders[1].qty=6;y[0].founder=1;y[1].founder=0;y[1].holders[2]={qty:10,cost:1,realized:0,income:0};
  post(b.book,A.Securities,A.Cash,1);
  post(b.book,A.Cash,A.Securities,300);post(b.economy.firms[0].book,A.Loan,A.Cash,300);
  b.economy.firms[0].book.internalDebt=0;b.group.loans=[];b.cash=b.book.balance[A.Cash];
  b.economy.firms[0].business={inventory:{},groups:[]};b.economy.firms[1].business={inventory:{},groups:[],direct:false};
  b.group.basis={1:captureYenGroupBasis(b,1),0:captureYenGroupBasis(b,0)};
  closeGroupFixture(b,1);closeGroup(b,1);b.week=2;
  const before=JSON.stringify(b),q=sell(b),r=q.group.exits[0];
  assert.equal(JSON.stringify(b),before);assert.equal(r.parent,1);assert.equal(r.id,0);
  assert.equal(q.economy.exchange[0].holders[1].qty,5);assert.equal(q.cash,b.cash);
  assert.equal(q.economy.firms[1].book.balance[A.Cash],b.economy.firms[1].book.balance[A.Cash]+r.amount);
  assert.equal(q.economy.firms[1].business.direct,false);auditYenGroupBasis(q);
});

function remapRefFixture(g){
  const home=g.companies.length,e=g.economy;
  g.seed=42;g.controlledId=home;g.people=[{name:"P",gender:"male",hired:true,skills:[1],salary:1}];
  e.profiles=[{employer:null,assignments:[{company:home}],executive:undefined}];
  g.items=[{name:"自社品",own:true,price:300,q:50,qty:1,book:300,batches:[{qty:1,manufacturer:"home",revision:{quality:50}}]}];
  post(g.book,A.Inventory,A.Cash,300);g.cash=g.book.balance[A.Cash];
  for(const f of e.firms){f.business??={inventory:{},groups:[]};f.business.units??=[];}
  e.firms[0].business.inventory={0:{name:"仕入れ",price:300,q:50,qty:1,book:300,supplier:home,
    origins:[{company:home,sku:0,qty:1,manufacturer:"home",revision:{quality:50}}]}};
  post(e.firms[0].book,A.Inventory,A.Cash,300);
  const sel={kind:"product",ref:{company:home,sku:0}};
  g.units=[{name:"営業",role:2,ids:[0],task:{role:2,item:0,label:"営業",company:home,buy:false,count:1,
    backups:[-1,home,0],selection:sel},trades:[{company:home,count:1,amount:300}]}];
  e.firms[0].business.units=[{name:"調達",role:6,ids:[],task:{role:6,item:0,label:"調達",company:home,buy:true,count:1,selection:sel}},
    {name:"小売",role:3,ids:[],task:{role:3,label:"小売",name:"店舗",list:[0],rate:100,selections:{0:[{kind:"maker",company:home},sel]}}}];
  e.contracts=[{id:1,owner:home,buyer:0,seller:home,sku:0,item:0,selection:sel,price:300,count:1,term:13,credit:false,status:"active"}];
  e.trades=[{week:1,from:g.name,to:"A",item:0,qty:1,products:[{ref:{company:home,sku:0},qty:1}],amount:300}];
  e.markets=[{products:[{ref:{company:home,sku:0}}]}];
  g.news=[{key:"ref-home",week:g.week,title:"参照",body:"参照",section:"企業",companies:[home,0],internal:home,
    product:{company:home,sku:0},relations:["自社"],importance:1}];
  e.exchange[0].capitalHistory=[{week:1,target:home,text:"参照"}];
  return g;
}
test("円空法人slot挿入：実既存Book/投資家財布/保有原価/価格履歴・乱数、home参照と製造者の安定識別",()=>{
  const g=remapRefFixture(exitFixture()),home=g.companies.length,prior=JSON.stringify(g),cash=totalCash(g);
  const q=appendYenEmptyEntity(g,"新法人");
  assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);assert.equal(q.seed,g.seed);
  assert.equal(q.companies.length,home+1);assert.equal(q.controlledId,home+1);
  assert.equal(q.economy.exchange[home].moneyUnit,"JPY");assert.equal(q.economy.exchange[home].quoteWeek,undefined);
  assert.equal(q.economy.exchange[home].founderCash,0);assert.deepEqual(q.economy.exchange[home].bars,[]);
  assert.ok(q.economy.firms[home].book.balance.every(v=>v===0));assert.equal(q.economy.firms[home].ceo.name,"");
  assert.deepEqual(q.book,g.book);assert.equal(q.economy.exchange[1].holders[home+1].cost,g.economy.exchange[1].holders[home].cost);
  assert.equal(q.economy.exchange[1].holders[home],undefined);assert.equal(q.group.basis[1].parent,home+1);
  assert.equal(q.group.loans[0].from,home+1);assert.equal(q.units[0].task.company,home+1);
  assert.deepEqual(q.units[0].task.backups,[-1,home+1,0]);assert.equal(q.units[0].trades[0].company,home+1);
  assert.equal(q.economy.contracts[0].seller,home+1);assert.equal(q.economy.contracts[0].selection.ref.company,home+1);
  assert.equal(q.economy.markets[0].products[0].ref.company,home+1);
  assert.equal(q.economy.trades[0].products[0].ref.company,home+1);assert.equal(q.economy.profiles[0].assignments[0].company,home+1);
  assert.equal(q.news[0].internal,home+1);assert.deepEqual(q.news[0].companies,[home+1,0]);assert.equal(q.news[0].product.company,home+1);
  assert.equal(q.economy.exchange[0].capitalHistory[0].target,home+1);
  const origin=q.economy.firms[0].business.inventory[0].origins[0];
  assert.equal(origin.company,home+1);assert.equal(origin.manufacturer,"home");assert.equal(q.items[0].batches[0].manufacturer,"home");
  assert.deepEqual(q.economy.firms[0].business.units[1].task.selections[0],[{kind:"maker",company:home+1},{kind:"product",ref:{company:home+1,sku:0}}]);
  auditYenGroupBasis(q);
  unchanged(g,()=>appendYenEmptyEntity(g,g.name),/会社名/);
  unchanged(g,()=>shiftHome(g,1),/未接続/);unchanged(g,()=>incorporate(g),/未接続/);
  const bad=structuredClone(g);bad.economy.contracts[0].owner=home+1;
  unchanged(bad,()=>appendYenEmptyEntity(bad,"衝突"),/会社ID/);
  const falseMaker=structuredClone(g);falseMaker.items[0].batches[0].manufacturer="firm:"+home;
  unchanged(falseMaker,()=>appendYenEmptyEntity(falseMaker,"偽製造者"),/NPC所属/);
});
test("円新法人slot追加は実退出pendingと閉鎖済み退出履歴の親home IDも保持し、次実連結を確定",()=>{
  const g=exitFixture(),q=stockOrder(g,{type:"sell",target:1,qty:6});remapRefFixture(q);
  const old=q.companies.length,original=structuredClone(q.group.exits[0]),r=appendYenEmptyEntity(q,"新法人甲");
  assert.deepEqual(r.group.exits[0],{...original,parent:old+1});auditYenGroupBasis(r);
  closeGroupFixture(r,2);closeGroup(r,2);
  assert.equal(r.group.rows[1].exits[0].parent,old+1);
  const after=appendYenEmptyEntity(r,"新法人乙");
  assert.deepEqual(after.group.rows[1].exits[0],{...original,parent:old+2});
  assert.equal(r.group.rows[1].exits[0].parent,old+1);auditYenGroupBasis(after);
});

function formationFixture(){
  const g=fixture();g.week=1;g.items=[];g.units=[{name:"営業",role:2,ids:[0],task:{role:2,item:0,label:"営業",company:0,buy:false,count:1}}];
  g.people=[{name:"実在社員",gender:"male",salary:301,skills:[50,60,70],hired:true,unit:"営業"}];
  g.economy.profiles=[{age:35,employer:null,executive:undefined,retired:false,job:2,preference:2,experience:99,
    familiarity:{2:{p:55}},career:["入社"],assignments:[]}];
  g.economy.groups=[];g.economy.contracts=[];g.economy.trades=[];g.economy.markets=[];g.controlledId=g.companies.length;g.seed=42;
  for(const f of g.economy.firms)f.business={units:[],groups:[],inventory:{},bank:0,brand:0};
  closeGroupFixture(g,1);g.week=2;
  g.economy.profiles[0].assignments=[{from:1,to:1,company:g.companies.length,place:"営業",job:"営業",active:1}];
  return g;
}
const establish=(g,overrides={},allocation)=>groupAction(g,{type:"groupAction",action:"reorganize",draft:{
  kind:"establish",source:g.companies.length,name:"新会社",capital:301,mode:"direct",ceo:0,
  selected:[g.companies.length+":person:0"],placement:{},...overrides},allocation});
test("円実現金子会社設立：301円親出資、実内部CEO移籍・現金総額・100%取得basis・非上場、取得週CF相殺",()=>{
  const g=formationFixture(),old=g.companies.length,prior=JSON.stringify(g),cash=totalCash(g),q=establish(g),
    f=q.economy.firms[old],x=q.economy.exchange[old],b=q.group.basis[old];
  assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);
  assert.equal(q.companies.length,old+1);assert.equal(q.cash,g.cash-301);
  assert.equal(q.book.balance[A.Securities],g.book.balance[A.Securities]+301);
  assert.equal(f.book.balance[A.Cash],301);assert.equal(f.book.balance[A.Capital],-301);assert.ok(f.book.delta.every(v=>v===0));
  assert.equal(x.issued,100);assert.equal(x.founder,0);assert.equal(x.holders[old+1].cost,301);
  assert.equal(x.price,3);assert.equal(x.quoteWeek,undefined);assert.deepEqual(x.bars,[]);
  assert.equal(b.cost,301);assert.equal(b.net,301);assert.equal(b.goodwill,0);assert.equal(b.parent,old+1);assert.equal(b.ratio,1);
  assert.equal(q.group.capital,undefined);assert.equal(f.business.direct,true);assert.equal(access(q,old).mayDirect,true);
  assert.equal(f.ceo.person,0);assert.equal(f.ceo.name,g.people[0].name);assert.equal(q.people[0].salary,g.people[0].salary);
  assert.equal(q.people[0].hired,false);assert.equal(q.people[0].unit,null);assert.equal(q.economy.profiles[0].employer,old);
  assert.equal(q.economy.profiles[0].executive,old);assert.equal(q.economy.profiles[0].experience,99);
  assert.deepEqual(q.economy.profiles[0].familiarity,g.economy.profiles[0].familiarity);
  assert.equal(q.economy.profiles[0].assignments[0].company,old+1);assert.equal(q.economy.profiles[0].assignments[0].to,1);
  assert.deepEqual(q.units[0].ids,[]);assert.equal(f.business.units.length,0);auditYenGroupBasis(q);
  closeGroupFixture(q,2);closeGroup(q,2);const row=q.group.rows.at(-1);
  assert.equal(row.cash,g.cash);assert.equal(row.investingCF,0);assert.equal(row.financingCF,0);assert.equal(row.operatingCF,0);
  assert.equal(row.goodwill,0);assert.equal(row.minority,0);assert.equal(row.sales,0);
});
test("円実親法人からの資本・CEO移籍：homeは未出資、実親のBook/所属のみ、合併・外部CEO・複数移管は拒否",()=>{
  const g=exitFixture(),parent=1;
  g.items=[];g.units=[];g.economy.groups=[];g.economy.markets=[];g.economy.contracts=[];g.economy.trades=[];
  g.people=[{name:"親法人社員",gender:"male",skills:[50],salary:123,hired:false,unit:"生産"}];
  g.economy.profiles=[{age:40,employer:parent,executive:undefined,retired:false,career:[],assignments:[],experience:20}];
  for(const [i,f] of g.economy.firms.entries()){
    f.business??={inventory:{},units:[],groups:[],bank:0,brand:0};f.business.units=[];
    if(i===parent){f.business.groups=[];f.business.units=[{name:"生産",role:1,ids:[0],task:{role:1,item:0,label:"生産"}}];}
  }
  const before=JSON.stringify(g),capital=100,d={source:parent,selected:[parent+":person:0"],capital,mode:"autonomous"};
  unchanged(g,()=>establish(g,{...d,ceo:undefined,externalCEO:0,selected:[]}),/実所属/);
  unchanged(g,()=>establish(g,{...d,selected:[parent+":person:0",parent+":unit:0"]}),/稼働タスク/);
  unchanged(g,()=>establish(g,d,{inventory:{0:1}}),/内部CEO/);
  unchanged(g,()=>establish(g,{...d,capital:2000}),/実現預金/);
  const corrupt=structuredClone(g);corrupt.units=[{name:"別会社",role:1,ids:[0]}];
  unchanged(corrupt,()=>establish(corrupt,d),/別法人/);
  const q=establish(g,d),id=g.companies.length,f=q.economy.firms[id];
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),totalCash(g));assert.deepEqual(q.book,g.book);
  assert.equal(q.economy.firms[parent].book.balance[A.Cash],g.economy.firms[parent].book.balance[A.Cash]-capital);
  assert.equal(q.group.basis[id].parent,parent);assert.equal(q.group.basis[id].goodwill,0);
  assert.equal(f.ceo.person,0);assert.equal(q.economy.profiles[0].employer,id);assert.equal(q.people[0].salary,123);
  assert.deepEqual(q.economy.firms[parent].business.units[0].ids,[]);assert.equal(f.business.direct,false);
  auditYenGroupBasis(q);closeGroupFixture(q,2);closeGroup(q,2);
  assert.equal(q.group.rows.at(-1).cash,g.group.rows.at(-1).cash);
  assert.equal(q.group.rows.at(-1).investingCF,0);
});

function seekingFormation(salary=60001,skill=85,wage=60001,industrial=true){
  const g=formationFixture();g.industrial=industrial;g.economy.wage=wage;
  g.people.push({name:"求職中の実在者",gender:"female",salary,skills:[skill],hired:false,unit:null});
  g.economy.profiles.push({age:39,employer:null,executive:undefined,retired:false,founder:"",preference:0,job:2,
    experience:123,loyalty:12,satisfaction:33,career:["過去企業退職"],
    assignments:[{from:1,to:1,company:0,place:"開発",job:"開発",active:1}],familiarity:{0:{product:55}}});
  return g;
}
const externalFormation=g=>establish(g,{ceo:undefined,externalCEO:1,selected:[]});
test("円求職中の外部CEOの実採用・給与最低条件：旧万円定数だけ明示換算、即時給与仕訳なし",()=>{
  for(const [salary,skill,wage,industrial,expected] of [
    [60001,85,60001,true,60001],[60001,84,60001,true,50001],
    [60001,85,60000,true,50001],[35001,85,40000,true,50000],
    [1,85,0,false,10000]
  ]){
    const g=seekingFormation(salary,skill,wage,industrial),prior=JSON.stringify(g),cash=totalCash(g),q=externalFormation(g),
      id=g.companies.length,f=q.economy.firms[id],p=q.economy.profiles[1];
    assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);
    assert.equal(q.cash,g.cash-301);assert.equal(f.book.balance[A.Cash],301);
    assert.equal(f.book.balance[A.Wages],0);assert.equal(f.book.delta[A.Wages],0);
    assert.equal(f.ceo.person,1);assert.equal(q.people[1].salary,expected);
    assert.equal(q.people[1].hired,false);assert.equal(q.people[1].unit,null);
    assert.equal(p.employer,id);assert.equal(p.executive,id);assert.equal(p.job,p.preference);
    assert.equal(p.satisfaction,75);assert.equal(p.loyalty,55);assert.equal(p.experience,123);
    assert.deepEqual(p.familiarity,g.economy.profiles[1].familiarity);assert.deepEqual(p.assignments,g.economy.profiles[1].assignments);
    assert.equal(p.career[0],"過去企業退職");assert.match(p.career[1],/入社・/);assert.match(p.career[2],/代表就任/);
    assert.equal(q.people[0].hired,true);assert.deepEqual(q.units[0].ids,[0]);auditYenGroupBasis(q);
    closeGroupFixture(q,2);closeGroup(q,2);
    const row=q.group.rows.at(-1);assert.equal(row.cash,g.cash);assert.equal(row.investingCF,0);
  }
});
test("円外部CEOは所属あり・求職条件外・旧/不明給与・重複配置・別の組織選択を原子的に拒否",()=>{
  const g=seekingFormation(),badCases=[
    q=>{q.economy.profiles[1].employer=0;},q=>{q.economy.profiles[1].founder="候補起業家";},
    q=>{q.economy.profiles[1].retired=true;},q=>{q.economy.profiles[1].executive=0;},
    q=>{q.people[1].hired=true;},q=>{q.people[1].unit="旧所属";},
  ];
  for(const mutate of badCases){const q=structuredClone(g);mutate(q);unchanged(q,()=>externalFormation(q),/実所属/);}
  const wage=structuredClone(g);wage.economy.wage=undefined;
  unchanged(wage,()=>externalFormation(wage),/給与条件/);
  const skill=structuredClone(g);skill.economy.profiles[1].preference=9;
  unchanged(skill,()=>externalFormation(skill),/給与条件/);
  const duplicate=structuredClone(g);duplicate.units[0].ids.push(1);
  unchanged(duplicate,()=>externalFormation(duplicate),/重複所属/);
  unchanged(g,()=>establish(g,{ceo:0,externalCEO:1,selected:[]}),/内部CEO/);
  unchanged(g,()=>establish(g,{ceo:undefined,externalCEO:1,selected:[g.companies.length+":person:99"]}),/実選択対象/);
});

function organizationFixture(){
  const g=formationFixture(),home=g.companies.length;
  for(let i=1;i<=7;i++){
    g.people.push({name:"社員"+i,gender:"male",salary:301+i,skills:[50,70],hired:true,
      unit:i===3||i===4?"休止生産":i===5?"残留開発":null});
    g.economy.profiles.push({age:30+i,employer:null,executive:undefined,retired:false,job:1,preference:1,
      experience:10+i,career:["入社"],assignments:[{from:1,to:1,company:home,place:"配属",job:"実務",active:1}]});
  }
  const fieldStaff={count:3,target:3,weeklyWage:301,experience:10,itemExperience:{p:10},mastery:{p:50}};
  g.economyScale="expanded-v1";g.fieldStaffPool={1:{population:5,available:{count:2,experience:10,itemExperience:{p:10},mastery:{p:50}}},
    3:{population:0,available:{count:0,experience:0,itemExperience:{},mastery:{}}}};
  g.units.push({name:"休止生産",role:1,ids:[3,4],fieldStaff},{name:"残留開発",role:0,ids:[5]},{name:"空ユニット",role:0,ids:[]});
  g.economy.groups=[{name:"事業部",division:true,children:[1,2],manager:1},
    {name:"移管部署",division:false,children:[1,2],manager:2},
    {name:"残留部署",division:false,children:[3],manager:7}];
  return g;
}
const orgSelection=g=>["person:0","division:0","department:1","unit:1","person:1","person:3","person:5","person:6"].map(s=>g.companies.length+":"+s);
test("円現金設立の部門/ユニット/実人員とwhole field cohort移管：選択の境界を保ち実予定給与・所属と履歴を維持",()=>{
  const g=organizationFixture(),home=g.companies.length,before=JSON.stringify(g),cash=totalCash(g);
  const q=establish(g,{selected:orgSelection(g)}),f=q.economy.firms[home],b=f.business;
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),cash);
  assert.deepEqual(q.units.map(u=>u.name),["営業","残留開発","空ユニット"]);
  assert.deepEqual(q.units[1].ids,[]);assert.deepEqual(q.economy.groups,[{name:"残留部署",division:false,children:[2],manager:7}]);
  assert.deepEqual(b.units.map(u=>u.name),["休止生産"]);assert.deepEqual(b.units[0].ids,[3]);
  assert.deepEqual(b.groups,[{name:"事業部",division:true,children:[1],manager:1},
    {name:"移管部署",division:false,children:[0],manager:null}]);
  assert.deepEqual(b.units[0].fieldStaff,g.units[1].fieldStaff);assert.deepEqual(q.fieldStaffPool,g.fieldStaffPool);
  for(const id of [1,3,5,6]){
    assert.equal(q.people[id].hired,false);assert.equal(q.people[id].unit,null);
    assert.equal(q.economy.profiles[id].employer,home);assert.equal(q.economy.profiles[id].executive,undefined);
    assert.equal(q.people[id].salary,g.people[id].salary);assert.equal(q.economy.profiles[id].experience,g.economy.profiles[id].experience);
    assert.equal(q.economy.profiles[id].assignments[0].company,home+1);
  }
  for(const id of [2,4,7]){assert.equal(q.people[id].hired,true);assert.equal(q.people[id].unit,null);assert.equal(q.economy.profiles[id].employer,null);}
  assert.equal(f.ceo.person,0);auditYenGroupBasis(q);
  closeGroupFixture(q,2);closeGroup(q,2);assert.equal(q.group.rows.at(-1).cash,g.cash);assert.equal(q.group.rows.at(-1).investingCF,0);
});
test("円組織移管のactive/task・実階層/人員/field population・資産/提案未接続は原子拒否",()=>{
  const g=organizationFixture(),selected=orgSelection(g);
  const bad=structuredClone(g);bad.units[1].task={role:1,item:0,label:"稼働"};
  unchanged(bad,()=>establish(bad,{selected}),/稼働タスク/);
  const prop=structuredClone(g);prop.economy.groups[1].proposal={id:1};
  unchanged(prop,()=>establish(prop,{selected}),/計画・委任/);
  const hierarchy=structuredClone(g);hierarchy.economy.groups[2].children=[1,3];
  unchanged(hierarchy,()=>establish(hierarchy,{selected}),/実階層/);
  const duplicate=structuredClone(g);duplicate.units[2].ids.push(3);
  unchanged(duplicate,()=>establish(duplicate,{selected}),/実人員所属/);
  const pool=structuredClone(g);pool.fieldStaffPool[1].population=6;
  unchanged(pool,()=>establish(pool,{selected}),/労働人口/);
  unchanged(g,()=>establish(g,{selected:[...selected,selected[1]]}),/選択/);
  unchanged(g,()=>establish(g,{selected},{inventory:{0:1}}),/接続/);
});
test("円外部CEOで実社員1人のみ移管、選ばなかった元の稼働ユニットは残留",()=>{
  const g=seekingFormation(),home=g.companies.length,q=establish(g,{ceo:undefined,externalCEO:1,selected:[home+":person:0"]});
  assert.equal(q.economy.firms[home].ceo.person,1);assert.equal(q.economy.profiles[0].employer,home);
  assert.equal(q.economy.profiles[0].executive,undefined);assert.equal(q.people[0].hired,false);
  assert.deepEqual(q.units[0].ids,[]);assert.equal(q.units[0].name,"営業");assert.equal(q.economy.firms[home].business.units.length,0);
});

function inventoryFormation(cost=100,deferred=0){
  const g=formationFixture(),home=g.companies.length;
  g.items=[{name:"素材",mat:true,price:300,q:50,qty:3,book:cost,quality:50,deferred,
      origins:[{company:home,sku:1,qty:1,manufacturer:"home",revision:{quality:40}},
        {company:home,sku:1,qty:1,manufacturer:"firm:0",revision:{quality:40}}]},
    {name:"旧自社品",own:true,category:"素材",price:300,q:50,qty:0,book:0}];
  post(g.book,A.Inventory,A.Cash,cost);g.cash=g.book.balance[A.Cash];
  return g;
}
const formationDraft=g=>({kind:"establish",source:g.companies.length,name:"素材移管",capital:301,mode:"direct",ceo:0,
  selected:[g.companies.length+":person:0"],placement:{}});
const contribute=(g,n)=>establishYenInventoryContribution(g,formationDraft(g),new Set([0]),[{sku:0,quantity:n,original:g.items[0]}]);
test("円設立現物出資：100円/3個の実ロット2個67円、安定製造者を保持、取得時原価と実非現金CFを一度消去",()=>{
  const g=inventoryFormation(),home=g.companies.length,prior=JSON.stringify(g),cash=totalCash(g),
    q=contribute(g,2),f=q.economy.firms[home],target=f.business.inventory[0],x=q.economy.exchange[home],basis=q.group.basis[home];
  assert.equal(JSON.stringify(g),prior);assert.equal(totalCash(q),cash);
  assert.equal(q.items[0].qty,1);assert.equal(q.items[0].book,33);assert.equal(target.qty,2);assert.equal(target.book,67);
  assert.deepEqual(target.origins,[{company:home+1,sku:1,qty:1,manufacturer:"home",revision:{quality:40}},
    {company:home+1,sku:1,qty:1,manufacturer:"firm:0",revision:{quality:40}}]);
  assert.deepEqual(q.book.stock,{0:[1,33]});assert.deepEqual(f.book.stock,{0:[2,67]});
  assert.equal(q.book.balance[A.Inventory],33);assert.equal(f.book.balance[A.Inventory],67);
  assert.equal(q.book.balance[A.Securities],g.book.balance[A.Securities]+368);assert.equal(f.book.balance[A.Capital],-368);
  assert.equal(f.book.balance[A.Cash],301);assert.equal(x.holders[home+1].cost,368);
  assert.equal(x.price,4);assert.equal(basis.net,368);assert.equal(basis.acquiredCost,368);assert.equal(basis.goodwill,0);
  assert.equal(basis.opening[A.Inventory],67);assert.equal(basis.opening[A.Capital],-67);
  assert.deepEqual(basis.formationNoncash,{inventory:67,plant:0});
  const record=q.group.formationNoncash[0];assert.deepEqual(record,{week:2,from:home+1,to:home,cash:301,inventory:67,plant:0,
    lines:[{sku:0,quantity:2,cost:67,deferred:0}]});
  assert.equal(q.book.equipmentCash.pending.noncash,true);assert.equal(f.book.equipmentCash.pending.noncash,true);
  assert.equal(q.group.capital,undefined);auditYenGroupBasis(q);
  const corrupted=structuredClone(q);delete corrupted.group.formationNoncash;
  unchanged(corrupted,()=>auditYenGroupBasis(corrupted),/欠落/);
  closeGroupFixture(q,2);closeGroup(q,2);
  const report=q.group.rows.at(-1);
  assert.equal(report.operatingCF,-100);assert.equal(report.investingCF,0);assert.equal(report.financingCF,0);
  assert.equal(report.cash,g.cash);assert.equal(report.net,0);assert.deepEqual(report.formationNoncash,[record]);
  assert.equal(q.group.formationNoncash,undefined);auditYenGroupBasis(q);
  const moved=appendYenEmptyEntity(q,"追加slot");
  assert.deepEqual(moved.group.rows.at(-1).formationNoncash,[{...record,from:home+2}]);auditYenGroupBasis(moved);
});
test("円現物出資のゼロ円端数・最終枯渇・符号付き未実現利益、重複依存/原本違い/一般入口は原子拒否",()=>{
  const g=inventoryFormation(1,-3),move=contribute(g,1),id=g.companies.length,
    p=move.economy.firms[id].business.inventory[0];
  assert.equal(p.book,0);assert.equal(p.deferred,-1);assert.equal(move.items[0].book,1);
  assert.equal(move.items[0].deferred,-2);assert.equal(move.group.formationNoncash[0].inventory,0);
  assert.equal(move.group.basis[id].acquiredCost,301);
  const all=contribute(g,3),t=all.economy.firms[id].business.inventory[0];
  assert.equal(t.book,1);assert.equal(t.deferred,-3);assert.equal(all.items[0].qty,0);assert.equal(all.items[0].book,0);
  assert.equal(all.items[0].deferred,0);assert.deepEqual(all.book.stock,{});
  const d=formationDraft(g),r={sku:0,quantity:1,original:g.items[0]};
  unchanged(g,()=>establishYenInventoryContribution(g,d,new Set(),[r]),/依存在庫/);
  unchanged(g,()=>establishYenInventoryContribution(g,d,new Set([0]),[r,r]),/依存在庫/);
  unchanged(g,()=>establishYenInventoryContribution(g,d,new Set([0]),[{...r,original:{...r.original}}]),/依存在庫/);
  unchanged(g,()=>contribute(g,4),/依存在庫/);
  unchanged(g,()=>establish(g,{name:"任意"},{inventory:{0:1}}),/接続/);
  const bad=structuredClone(g);bad.items[0].book=2;
  unchanged(bad,()=>contribute(bad,1),/簿価/);
});

import {newProductProfitBook as rightProfitBook,recordProfit as recordRightProfit} from "../src/engine/productProfit.ts";
function rightFormation(){
  const g=inventoryFormation(),home=g.companies.length,p=g.items[1];
  Object.assign(p,{qty:2,book:301,deferred:-1,life:{since:1,events:[{week:1,text:"発売"}],rows:[[1,2,1,300,120,2,null,null]],total:[2,1,300,120,0],best:[],bestWeek:[]}});
  g.items.push({name:"残留品",own:true,category:"素材",price:500,q:60,qty:0,book:0});
  post(g.book,A.Inventory,A.Cash,301);g.cash=g.book.balance[A.Cash];
  g.items[0].origins.push({company:home,sku:2,qty:1,manufacturer:"home"});
  const ref={company:home,sku:1};
  g.news=[{key:"right",week:1,section:"製品",title:"原発売",body:"原法人",importance:3,companies:[home],product:ref,relations:["自社"]}];
  g.economy.trades=[{week:1,from:"原法人",to:"相手",item:0,qty:1,amount:300,products:[{ref,qty:1}]}];
  g.productProfit={owner:"home",nextProject:1,projects:{},history:rightProfitBook(1)};
  recordRightProfit(g.productProfit.history.total.entries,"item:1",{sales:300,cost:180});
  recordRightProfit(g.productProfit.history.total.entries,"item:2",{sales:400,cost:200});
  return g;
}
const transferRights=(g,ids=[1])=>establishYenInventoryContribution(g,formationDraft(g),new Set(ids),[],ids.map(sku=>({sku,original:g.items[sku]})));
test("円製品権利は実在庫301円のみ出資、製造者・商品履歴を保持し旧法人採算をarchive/残留SKUへ",()=>{
  const g=rightFormation(),before=JSON.stringify(g),home=g.companies.length,q=transferRights(g),f=q.economy.firms[home],p=f.business.inventory[1];
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),totalCash(g));
  assert.equal(q.items[1].name,"残留品");assert.equal(p.name,"旧自社品");assert.deepEqual(p.life,g.items[1].life);
  assert.equal(p.qty,2);assert.equal(p.book,301);assert.equal(p.deferred,-1);
  assert.equal(q.book.balance[A.Inventory],100);assert.equal(f.book.balance[A.Inventory],301);
  assert.equal(f.book.balance[A.Capital],-602);assert.equal(q.group.basis[home].acquiredCost,602);
  assert.equal(q.group.basis[home].goodwill,0);
  assert.deepEqual(q.items[0].origins.map(x=>[x.company,x.sku,x.manufacturer]),[[home,1,"home"],[home,1,"firm:0"],[home+1,1,"home"]]);
  assert.deepEqual(q.news.find(n=>n.key==="right").product,{company:home,sku:1});
  assert.deepEqual(q.news.find(n=>n.key==="right").companies,[home+1]);
  assert.deepEqual(q.economy.trades[0].products[0].ref,{company:home,sku:1});
  assert.equal(q.economy.trades[0].amount,300);
  assert.equal(q.productProfit.history.total.entries["archived:1"].sales,300);
  assert.equal(q.productProfit.history.total.entries["item:1"].sales,400);
  assert.equal(q.productProfit.archived[1].priorSku,1);
  assert.equal(f.business.productProfit,undefined);
  assert.deepEqual(q.group.formationNoncash[0].lines,[{sku:1,destinationSku:1,right:true,quantity:2,cost:301,deferred:-1}]);
  auditYenGroupBasis(q);
  closeGroupFixture(q,2);closeGroup(q,2);
  assert.equal(q.group.rows.at(-1).investingCF,0);
  assert.equal(q.group.rows.at(-1).operatingCF,-401);
});
test("円製品権利の在庫なし・複数権利、別側前世代/契約/実依存は拒否",()=>{
  const g=rightFormation(),home=g.companies.length;
  const q=transferRights(g,[2]);assert.equal(q.group.basis[home].acquiredCost,301);
  assert.equal(q.group.formationNoncash[0].lines[0].quantity,0);
  const both=transferRights(g,[1,2]);assert.equal(both.items.length,1);
  assert.equal(both.economy.firms[home].business.inventory[2].name,"残留品");
  const predecessor=rightFormation();predecessor.items[2].life={...predecessor.items[1].life,predecessor:1};
  unchanged(predecessor,()=>transferRights(predecessor),/前世代/);
  const task=rightFormation();task.units.push({name:"実生産",role:1,ids:[],task:{role:1,item:1,label:"実生産"}});
  unchanged(task,()=>transferRights(task),/稼働依存/);
  const contract=rightFormation();contract.economy.contracts.push({seller:home,buyer:0,owner:home,sku:1,item:0,status:"closed"});
  unchanged(contract,()=>transferRights(contract),/契約履歴/);
  unchanged(g,()=>transferRights(g,[1,1]),/検証済SKU/);
  unchanged(g,()=>establishYenInventoryContribution(g,formationDraft(g),new Set(),[],[{sku:1,original:g.items[1]}]),/検証済SKU/);
  unchanged(g,()=>establish(g,{name:"任意"},{products:[1]}),/接続/);
});

function equipmentFormation(){
  const g=inventoryFormation();
  // Actual cash acquisition this week; original lot and cohort records are native yen.
  g.book.equipment.push([350,10,{key:"素材生産設備",capacity:10,fee:5,cost:350,life:10,used:0}]);
  g.book.facilityCohorts=[{id:"free",key:"素材生産設備",kind:"production",acquiredWeek:2,capacity:10,unitCost:100,unitFee:1,life:10,count:3,remaining:10,unitValue:100,usageWeek:2,allocations:[]}];
  post(g.book,A.Plant,A.Cash,650);g.cash=g.book.balance[A.Cash];
  return g;
}
const contributeEquipment=(g,opts)=>establishYenInventoryContribution(g,formationDraft(g),new Set([0]),[],[],opts??{eligible:new Set([0,"free"]),requests:[{kind:"individual",index:0,original:g.book.equipment[0]},{kind:"cohort",id:"free",count:2,original:g.book.facilityCohorts[0]}]});
test("円設備現物出資：実個別lot＋free cohort、取得週・原価・残存期間維持、投資CFは実現金取得のみ",()=>{
  const g=equipmentFormation(),before=JSON.stringify(g),id=g.companies.length,q=contributeEquipment(g),f=q.economy.firms[id];
  assert.equal(JSON.stringify(g),before);assert.equal(totalCash(q),totalCash(g));
  assert.deepEqual(f.book.equipment,g.book.equipment);assert.deepEqual(q.book.equipment,[]);
  assert.deepEqual(f.book.facilityCohorts,[{...g.book.facilityCohorts[0],count:2}]);
  assert.deepEqual(q.book.facilityCohorts,[{...g.book.facilityCohorts[0],count:1}]);
  assert.equal(q.book.balance[A.Plant],100);assert.equal(f.book.balance[A.Plant],550);
  assert.equal(f.book.balance[A.Capital],-851);assert.equal(q.group.basis[id].acquiredCost,851);
  assert.equal(q.group.basis[id].opening[A.Plant],550);assert.equal(q.group.basis[id].goodwill,0);
  assert.equal(q.group.formationNoncash[0].plant,550);assert.deepEqual(q.group.formationNoncash[0].lines,[]);
  assert.equal(q.group.formationNoncash[0].equipment.length,2);
  const corrupted=structuredClone(q);delete corrupted.group.formationNoncash[0].equipment;
  unchanged(corrupted,()=>auditYenGroupBasis(corrupted),/現物出資/);
  closeGroupFixture(q,2);closeGroup(q,2);
  const r=q.group.rows.at(-1);
  assert.equal(r.cash,g.cash);assert.equal(r.operatingCF,-100);
  assert.equal(r.investingCF,-650);assert.equal(r.financingCF,0);
  assert.equal(q.book.balance[A.Plant],90);assert.equal(f.book.balance[A.Plant],495);
  assert.equal(f.book.equipment[0][1],9);assert.equal(f.book.facilityCohorts[0].remaining,9);
  assert.equal(r.formationNoncash[0].plant,550);auditYenGroupBasis(q);
});
test("円設備現物出資：稼働済・専用予約・不明原本・free不足は原子拒否",()=>{
  const g=equipmentFormation(),r={kind:"individual",index:0,original:g.book.equipment[0]};
  unchanged(g,()=>contributeEquipment(g,{eligible:new Set([0]),requests:[r,r]}),/重複/);
  unchanged(g,()=>contributeEquipment(g,{eligible:new Set([0]),requests:[{...r,original:structuredClone(r.original)}]}),/個別設備/);
  const used=equipmentFormation();used.book.equipment[0][2].used=.5;
  unchanged(used,()=>contributeEquipment(used),/予約\/稼働/);
  const dedicated=equipmentFormation();dedicated.units.push({name:"専用",role:1,ids:[],facilityLine:"small",task:{role:1,item:0,label:"専用"}});
  unchanged(dedicated,()=>contributeEquipment(dedicated),/予約\/稼働/);
  const free=equipmentFormation();free.units.push({name:"集約",role:1,ids:[],facilityAllocationId:"allocated",task:{role:1,item:0,label:"集約"}});
  free.book.facilityCohorts[0].allocations=[{unitId:"allocated",count:2,used:0}];
  unchanged(free,()=>contributeEquipment(free),/freeコホート/);
  const one=contributeEquipment(free,{eligible:new Set(["free"]),requests:[{kind:"cohort",id:"free",count:1,original:free.book.facilityCohorts[0]}]});
  assert.deepEqual(one.book.facilityCohorts[0].allocations,free.book.facilityCohorts[0].allocations);
  assert.deepEqual(one.economy.firms[free.companies.length].book.facilityCohorts[0].allocations,[]);
  unchanged(g,()=>establish(g,{name:"任意"},{equipment:[0]}),/接続/);
});

function operatingFixture(){
  const g=organizationFixture(),base=equipmentFormation();
  g.book=base.book;g.items=base.items;g.cash=base.cash;
  g.units[1].task={role:1,item:0,label:"生産",target:8};
  g.units[1].facilityLine="small";g.book.equipment[0][2].used=4;
  g.economy.groups[1].plan={budget:301,production:[{item:0,quantity:8}]};
  return g;
}
test("円稼働設立：実人員・計画・専用機使用量・実在庫の同時出資と翌決算",()=>{
  const g=operatingFixture(),id=g.companies.length,before=JSON.stringify(g);
  const q=establish(g,{selected:orgSelection(g)},{equipment:[0],inventory:{0:2}}),child=q.economy.firms[id];
  assert.equal(JSON.stringify(g),before);
  assert.deepEqual(child.business.units[0].task,g.units[1].task);
  assert.deepEqual(child.business.groups[1].plan,g.economy.groups[1].plan);
  assert.deepEqual(child.book.equipment,g.book.equipment);
  assert.deepEqual(child.business.units[0].fieldStaff,g.units[1].fieldStaff);
  assert.equal(child.book.balance[A.Inventory],67);
  assert.equal(q.group.basis[id].acquiredCost,718);
  closeGroupFixture(q,2);closeGroup(q,2);
  assert.equal(child.book.equipment[0][0],315);
  assert.equal(q.group.rows.at(-1).investingCF,-650);
  assert.equal(q.group.rows.at(-1).operatingCF,-100);
  auditYenGroupBasis(q);
});
test("円稼働設立：集計予約の使用量と残留割当を分離、選択漏れ・過大台数は原子拒否",()=>{
  const g=operatingFixture(),id=g.companies.length,d={selected:orgSelection(g)};
  delete g.units[1].facilityLine;g.units[1].facilityAllocationId="A";
  g.units.push({role:1,ids:[],name:"残留",facilityAllocationId:"B",vacancy:{role:1,item:0,label:"生産"}});
  const a={unitId:"A",count:2,used:19},b={unitId:"B",count:1,used:6};
  g.book.facilityCohorts[0].allocations=[a,b];
  for(const count of [0,1,3])unchanged(g,()=>establish(g,d,{cohorts:{free:count}}),/コホート/);
  unchanged(g,()=>establish(g,d,{}),/実設備/);
  const q=establish(g,d,{cohorts:{free:2}}),child=q.economy.firms[id];
  assert.deepEqual(child.book.facilityCohorts,[{...g.book.facilityCohorts[0],count:2,allocations:[a]}]);
  assert.deepEqual(q.book.facilityCohorts,[{...g.book.facilityCohorts[0],count:1,allocations:[b]}]);
  assert.equal(q.group.basis[id].acquiredCost,501);
  closeGroupFixture(q,2);closeGroup(q,2);
  assert.equal(child.book.balance[A.Plant],180);
  assert.equal(q.group.rows.at(-1).investingCF,-650);
});
test("円稼働設立：欠員の卸売SKU再索引と明示契約、履行履歴・製造者を保存",()=>{
  const g=rightFormation(),id=g.companies.length;
  const selection={kind:"product",ref:{company:id,sku:2}};
  g.units.push({role:2,ids:[],name:"卸売",vacancy:{role:2,buy:false,company:0,item:2,count:1,label:"卸売",contractId:3,selection,
    more:[{role:2,buy:false,company:0,item:0,count:2,label:"素材"}]}});
  const c={id:3,owner:id,seller:id,buyer:0,item:0,sku:2,selection:structuredClone(selection),price:300,count:1,term:4,
    status:"pending",opened:2,start:3,end:6,due:0,delivered:0,amount:0,profit:0,misses:{},trust:50,credit:false};
  g.economy.contracts=[c,{...c,id:2,status:"closed",due:1,delivered:1,amount:300,profit:1,history:[{week:1,delivered:1,missing:0}]}];
  const d={selected:[id+":person:0",id+":unit:1"]},a={products:[2],contracts:[3]};
  unchanged(g,()=>establish(g,d,{products:[2]}),/承継/);
  c.delivered=1;unchanged(g,()=>establish(g,d,a),/履行/);c.delivered=0;
  const q=establish(g,d,a),t=q.economy.firms[id].business.units[0].vacancy;
  assert.equal(t.item,1);assert.equal(t.more[0].item,0);
  assert.deepEqual(t.selection.ref,{company:id,sku:1});
  assert.equal(q.economy.contracts[0].seller,id);assert.equal(q.economy.contracts[0].sku,1);
  assert.deepEqual(q.economy.contracts[1],{...g.economy.contracts[1],owner:id+1,seller:id+1,selection:{kind:"product",ref:{company:id+1,sku:2}}});
  assert.equal(q.items[0].origins.at(-1).manufacturer,"home");
  assert.equal(q.group.basis[id].acquiredCost,301);
});

function settledLeaf(){
  const base=operatingFixture(),id=base.companies.length;
  const g=establish(base,{selected:orgSelection(base)},{equipment:[0],inventory:{0:2}});
  closeGroupFixture(g,2);closeGroup(g,2);g.week=3;
  const q=groupAction(g,{type:"groupAction",action:"loan",id,amount:300});
  post(q.economy.firms[id].book,A.Cash,A.Loan,1);q.economy.firms[id].debt=1;
  closeGroupFixture(q,3);closeGroup(q,3);q.week=4;
  q.economy.firms[id].assets=assets(q.economy.firms[id].book.balance,"JPY");
  return q;
}
const absorbLeaf=g=>groupAction(g,{type:"groupAction",action:"reorganize",draft:{
  kind:"absorb",source:g.companies.length-1,name:"",capital:0,mode:"direct",selected:[],placement:{}}});
test("円吸収：完全子会社の人員・専用機・在庫と外部債務を承継、内部貸付を消去して連結実CFを保持",()=>{
  const g=settledLeaf(),id=g.companies.length-1,prior=g.group.rows.at(-1),before=JSON.stringify(g);
  const q=absorbLeaf(g),f=q.economy.firms[id];
  assert.equal(JSON.stringify(g),before);
  assert.equal(totalCash(q),totalCash(g));assert.equal(q.cash,prior.cash);
  assert.equal(q.debt,1);assert.deepEqual(q.group.loans,g.group.loans.filter(l=>l.to!==id));
  assert.equal(q.group.basis[id],undefined);assert.equal(q.group.absorption.loan,300);
  assert.deepEqual(q.group.absorption.basis,g.group.basis[id]);
  assert.equal(q.items[0].qty,3);assert.equal(q.items[0].book,100);
  assert.deepEqual(q.book.equipment,g.economy.firms[id].book.equipment);
  assert.deepEqual(q.units.at(-1).fieldStaff,g.economy.firms[id].business.units[0].fieldStaff);
  assert.equal(q.people[3].unit,"休止生産");assert.equal(q.people[0].hired,true);
  assert.equal(f.formerExecutives.at(-1).person,0);assert.equal(f.book.closed,true);
  assert.ok(f.book.balance.every(n=>n===0));assert.deepEqual(f.business.inventory,{});
  assert.equal(q.economy.exchange[id].treasury,q.economy.exchange[id].issued);
  assert.deepEqual(q.group.rows,g.group.rows);auditYenGroupBasis(q);
  post(q.book,A.Cash,A.Loan,300);q.cash+=300;q.debt+=300;
  closeBook(q.book,4);closeGroup(q,4);
  const r=q.group.rows.at(-1);
  assert.equal(r.operatingCF,0);assert.equal(r.investingCF,0);assert.equal(r.financingCF,300);
  assert.equal(r.cash,prior.cash+300);assert.equal(r.absorption.id,id);assert.equal(q.group.absorption,undefined);
  auditYenGroupBasis(q);
});
test("円吸収：未精算・設備不一致・不明所属・二重吸収と履歴改変を原子拒否",()=>{
  const g=settledLeaf(),id=g.companies.length-1;
  for(const change of [q=>post(q.economy.firms[id].book,A.Cash,A.Sales,1),
    q=>q.economy.firms[id].book.equipment[0][0]++,
    q=>q.economy.firms[id].business.units[0].ids.push(0),
    q=>q.economy.contracts.push({seller:id,status:"active"})]){
    const bad=structuredClone(g);change(bad);unchanged(bad,()=>absorbLeaf(bad),/帳簿|設備|所属|契約|簿価/);
  }
  const q=absorbLeaf(g);unchanged(q,()=>absorbLeaf(q),/完全支配/);
  q.group.absorption.movement[A.Cash]++;
  unchanged(q,()=>auditYenGroupBasis(q),/吸収履歴/);
});
test("円吸収：外部取得の実のれんを維持し、同じ現金を二重計上しない",()=>{
  const g=acquisitionFixture(),f=g.economy.firms[1];
  g.items=[];g.units=[];g.economy.groups=[];g.economy.contracts=[];g.economy.markets=[];g.economy.trades=[];
  g.economy.firms[0].business={inventory:{},units:[],groups:[]};f.business.units=[];
  f.debt=0;
  g.people=[{name:"社長",hired:false,salary:300,unit:null}];
  g.economy.profiles=[{employer:1,executive:1,career:[],assignments:[]}];f.ceo={person:0,name:"社長"};
  delete g.economy.exchange[0].holders[1];g.economy.exchange[0].founder+=4;
  post(f.book,A.Cash,A.Securities,1);
  post(g.book,A.Cash,A.Capital,3000);g.cash+=3000;
  const q=stockOrder(g,{type:"acquire",target:1,price:200,qty:10,minimum:10});
  closeGroupFixture(q,1);closeGroup(q,1);q.week=2;
  const prior=q.group.rows[0],after=absorbLeaf(q);
  closeBook(after.book,2);closeGroup(after,2);
  const r=after.group.rows[1];
  assert.equal(r.goodwill,1000);assert.equal(r.goodwill,prior.goodwill);assert.equal(r.assets,prior.assets);
  assert.equal(r.cash,prior.cash);assert.equal(r.investingCF,0);assert.equal(r.financingCF,0);
  const restored=JSON.parse(JSON.stringify(after));auditYenGroupBasis(restored);
  delete restored.group.rows[1].absorption;
  unchanged(restored,()=>auditYenGroupBasis(restored),/吸収記録/);
});

test("精算済みの履行契約は旧IDで終了、残期間だけ新IDへ承継し、旧法人・SKU・履行額を固定",()=>{
  const g=rightFormation(),home=g.companies.length;
  g.economy.sequence=17;
  const selection={kind:"product",ref:{company:home,sku:2}};
  const old={id:3,owner:home,seller:home,buyer:0,item:0,sku:2,selection,price:300,count:2,term:13,
    status:"active",opened:1,start:1,end:13,due:2,last:1,delivered:1,amount:300,profit:-1,misses:{"在庫不足":1},
    trust:0.25,credit:true,history:[{week:1,delivered:1,missing:1,reason:"在庫不足"}]};
  g.economy.contracts=[old];
  g.units.push({role:2,ids:[],name:"契約卸売",vacancy:{role:2,buy:false,company:0,item:2,count:2,label:"継続契約 #3",
    contractId:3,selection,credit:true}});
  const run=q=>establish(q,{selected:[home+":person:0",home+":unit:1"]},{products:[2],contracts:[3]});
  for(const change of [q=>post(q.book,A.Receivable,A.Sales,1),
    q=>post(q.economy.firms[0].book,A.Cost,A.Payable,1),
    q=>q.economy.contracts[0].amount++,q=>q.economy.contracts[0].history[0].week++,
    q=>q.economy.sequence=Number.MAX_SAFE_INTEGER]){
    const bad=structuredClone(g);change(bad);unchanged(bad,()=>run(bad),/精算|安全|整数|範囲/);
  }
  const before=JSON.stringify(g),q=run(g),[prior,next]=q.economy.contracts;
  assert.equal(JSON.stringify(g),before);
  assert.deepEqual(prior,{...old,owner:home+1,seller:home+1,selection:{kind:"product",ref:{company:home+1,sku:2}},
    status:"closed",reason:"再編により契約 #18 へ承継"});
  assert.equal(next.id,18);assert.equal(q.economy.sequence,18);
  assert.deepEqual([next.start,next.end,next.term,next.count,next.price,next.credit],[2,13,12,2,300,true]);
  assert.deepEqual([next.owner,next.seller,next.buyer,next.sku],[home,home,0,1]);
  assert.deepEqual([next.delivered,next.amount,next.profit,next.due,next.history],[0,0,0,0,undefined]);
  const line=q.economy.firms[home].business.units[0].vacancy;
  assert.equal(line.contractId,18);assert.equal(line.label,"継続契約 #18");
  assert.deepEqual(line.selection,next.selection);
});

import {startYenFirm,closeYenStartup} from "../src/engine/yenStartup.ts";
import {advanceYenSettlementWeek} from "../src/engine/yenSettlementWeek.ts";
function startupFixture(){
  const g=seekingFormation();
  Object.assign(g.economy.profiles[1],{founder:"実創業",management:75,knowledge:70,sense:70});
  g.items=[{name:"素材",mat:true,q:50,price:300,qty:0,book:0}];
  g.economy.rate=1;g.economy.bank=0;g.units[0].task=null;
  for(const f of g.economy.firms)f.debt=0;
  return g;
}
test("円創業から実決算週・復元翌週・創業者への残余財産分配まで、現金・給与・株数を照合",()=>{
  const g=startupFixture(),before=JSON.stringify(g),id=g.companies.length;
  const q=startYenFirm(g,1,0),x=q.economy.exchange[id];
  assert.equal(JSON.stringify(g),before);assert.equal(q.economy.firms[id].book.balance[A.Cash],10000000);
  assert.equal(x.founder*x.price,10000000);assert.equal(x.founderCash,0);assert.equal(q.cash,g.cash);
  unchanged(q,()=>startYenFirm(q,1,0),/創業/);
  const r=advanceYenSettlementWeek(q);
  assert.equal(r.week,3);assert.equal(r.cash,g.cash-301);assert.equal(r.book.weeks.at(-1)[A.Wages],301);
  const loaded=JSON.parse(JSON.stringify(r));
  assert.equal(JSON.stringify(advanceYenSettlementWeek(loaded)),JSON.stringify(advanceYenSettlementWeek(r)));
  r.economy.firms[id].business.management.entry.closing=true;
  const closed=advanceYenSettlementWeek(r),f=closed.economy.firms[id],y=closed.economy.exchange[id];
  assert.ok(f.book.closed);assert.ok(f.book.balance.every(n=>n===0));
  assert.equal(y.founderCash,10000000);assert.equal(y.issued,y.treasury);
  assert.equal(closed.economy.profiles[1].executive,undefined);auditYenGroupBasis(closed);
  unchanged(closed,()=>closeYenStartup(closed,id),/廃業/);
});
test("円創業後の実支払不能と整理決算、営業依存・精算不足の原子拒否",()=>{
  const g=startupFixture(),id=g.companies.length,q=startYenFirm(g,1,0);
  const b=q.economy.firms[id].book;
  post(b,A.Admin,A.Cash,10000001);
  const r=advanceYenSettlementWeek(q),failed=r.economy.firms[id].book;
  assert.equal(failed.failed,2);assert.equal(failed.balance[A.Unpaid],-1);assert.equal(failed.balance[A.Cash],0);
  post(failed,A.Receivable,A.Income,300);
  const s=advanceYenSettlementWeek(r);
  assert.equal(s.economy.firms[id].book.balance[A.Cash],300);assert.equal(s.economy.firms[id].book.balance[A.Receivable],0);
  const bad=startYenFirm(g,1,0);bad.economy.firms[id].business.management.entry.closing=true;
  bad.economy.contracts.push({seller:id,status:"pending"});
  unchanged(bad,()=>closeYenStartup(bad,id),/未精算/);
  unchanged(bad,()=>advanceYenSettlementWeek(bad),/営業/);
});

test("円吸収：明示した精算済み契約を親へ承継し旧子会社の取引記録を保持",()=>{
  const g=settledLeaf(),id=g.companies.length-1,home=id+1;
  const old={id:5,owner:id,seller:id,buyer:0,item:0,sku:0,price:300,count:1,term:13,status:"active",opened:3,start:3,end:15,
    due:1,last:1,delivered:1,amount:300,profit:100,misses:{},trust:0,credit:false,history:[{week:3,delivered:1,missing:0}]};
  g.economy.contracts=[old];g.economy.sequence=5;
  g.economy.firms[id].business.units.push({name:"子会社の営業",role:2,ids:[],vacancy:{
    role:2,buy:false,item:0,company:0,count:1,label:"継続契約 #5",contractId:5}});
  unchanged(g,()=>absorbLeaf(g),/契約/);
  const q=groupAction(g,{type:"groupAction",action:"reorganize",draft:{
    kind:"absorb",source:id,name:"",capital:0,mode:"direct",selected:[],placement:{}},allocation:{contracts:[5]}});
  const [before,after]=q.economy.contracts;
  assert.deepEqual(before,{...old,status:"closed",reason:"再編により契約 #6 へ承継"});
  assert.equal(after.owner,home);assert.equal(after.seller,home);assert.equal(after.id,6);
  assert.equal(after.term,12);assert.equal(after.end,15);assert.equal(after.amount,0);
  assert.equal(q.units.at(-1).vacancy.contractId,6);
});

import {encodeYenCheckpoint,decodeYenCheckpoint} from "../src/storage/yenCheckpoint.ts";
import {encode,decode} from "../src/storage/cloud.ts";
import {createFieldLaborPool,emptyFieldCohort} from "../src/engine/fieldStaff.ts";
function checkpointFixture(){
  const g=startYenFirm(startupFixture(),1,0);
  Object.assign(g,{id:"internal",history:[],economyScale:"expanded-v1",
    fieldStaffPool:createFieldLaborPool({1:emptyFieldCohort(),3:emptyFieldCohort()})});
  return advanceYenSettlementWeek(g);
}
test("円検証保存：gzip・復元・翌週の完全一致と旧ロード経路の公開拒否",async()=>{
  const g=checkpointFixture(),before=JSON.stringify(g),packed=await encodeYenCheckpoint(g);
  const restored=await decodeYenCheckpoint(packed);
  assert.equal(JSON.stringify(restored),before);assert.equal(JSON.stringify(g),before);
  assert.equal(JSON.stringify(advanceYenSettlementWeek(g)),JSON.stringify(advanceYenSettlementWeek(restored)));
  assert.equal(packed.moneyUnit,"JPY");assert.equal(packed.economyScale,"expanded-v1");
  await assert.rejects(decode({state:packed,revision:2}),/未接続/);
  await assert.rejects(decodeYenCheckpoint({...packed,cash:packed.cash+1}),/概要/);
  await assert.rejects(decodeYenCheckpoint({...packed,moneyUnit:undefined}),/形式/);
});
test("円検証保存：混在単位・実原価・雇用・株式・設備・安全整数の不正な原本とgzipを拒否",async()=>{
  const g=checkpointFixture();
  for(const change of [s=>delete s.economy.firms[0].book.moneyUnit,s=>delete s.economyScale,
    s=>s.book.balance[A.Inventory]++,s=>s.economy.exchange[1].founder++,s=>s.people[0].salary=1.01,
    s=>s.items[0].price=Number.MAX_SAFE_INTEGER+1,s=>s.fieldStaffPool[1].population++,
    s=>s.book.equipment.push([300,1]),s=>s.units[0].ids.push(0),s=>s.seed=-1]){
    const bad=structuredClone(g);change(bad);const before=JSON.stringify(bad);
    await assert.rejects(encodeYenCheckpoint(bad));
    await assert.rejects(decodeYenCheckpoint({...await encode(bad),moneyUnit:"JPY",economyScale:"expanded-v1"}));
    assert.equal(JSON.stringify(bad),before);
  }
});

test("円実稼働週で給与・集計設備・原価・専門職と現場の経験を保存し翌週再現",async()=>{
  const g=checkpointFixture(),u=g.units[0],b=g.book;
  Object.assign(g.economy.profiles[0],{management:50,diligence:60,growth:60,motivation:60,sense:60,knowledge:60,job:1});
  Object.assign(u,{role:1,task:{role:1,item:0,label:"生産"},facilityAllocationId:"line",
    fieldStaff:{...emptyFieldCohort(),count:14,target:14,weeklyWage:300}});
  g.fieldStaffPool[1].population=14;
  post(b,A.Cash,A.Loan,1000000);g.debt+=1000000;
  post(b,A.Plant,A.Cash,300);g.cash=b.balance[A.Cash];
  b.facilityCohorts=[{id:"batch",key:"素材生産設備",kind:"production",acquiredWeek:g.week,capacity:10,unitCost:100,unitFee:1,life:10,count:3,remaining:10,unitValue:100,usageWeek:g.week,allocations:[{unitId:"line",count:3,used:0}]}];
  const before=JSON.stringify(g),q=advanceYenSettlementWeek(g);
  assert.equal(JSON.stringify(g),before);
  // 未経験品の専門能力は60×70%=42。基本6ptに管理可能10人の10ptを加算。
  assert.equal(q.items[0].qty,16);assert.equal(q.items[0].book,160000);
  assert.equal(q.book.balance[A.Inventory],160000);assert.equal(q.book.balance[A.Plant],270);
  assert.equal(q.book.weeks.at(-1)[A.Wages],4501);
  assert.equal(q.units[0].fieldStaff.experience,10/14);
  assert.equal(q.economy.profiles[0].productExperience[1]["素材"],1);
  assert.equal(q.book.facilityCohorts[0].allocations[0].used,0);
  const restored=await decodeYenCheckpoint(await encodeYenCheckpoint(q));
  assert.equal(JSON.stringify(advanceYenSettlementWeek(q)),JSON.stringify(advanceYenSettlementWeek(restored)));
  g.economy.profiles[0].management=101;
  unchanged(g,()=>advanceYenSettlementWeek(g),/管理能力/);
});

test("円実稼働週で消費者の店頭購入・原価・週間実績・経験・翌週を照合",async()=>{
  const g=checkpointFixture(),u=g.units[0],b=g.book;
  g.brand=50;g.economy.prices=[100];g.economy.demand=100;
  g.items=[{name:"シャンプー",q:70,price:300,qty:60,book:60}];
  g.people[0].skills[3]=60;
  Object.assign(g.economy.profiles[0],{management:50,diligence:60,growth:60,motivation:60,sense:60,knowledge:60,job:3});
  Object.assign(u,{role:3,task:{role:3,list:[0],rate:100,name:"店",label:"店"},facilityAllocationId:"store",
    fieldStaff:{...emptyFieldCohort(),count:5,target:5,weeklyWage:1}});
  g.fieldStaffPool[3].population=5;
  post(b,A.Inventory,A.Cash,60);post(b,A.Plant,A.Cash,100);g.cash=b.balance[A.Cash];
  b.facilityCohorts=[{id:"batch",key:"小売店舗",kind:"retail",acquiredWeek:g.week,capacity:10,unitCost:100,unitFee:1,life:10,count:1,remaining:10,unitValue:100,usageWeek:g.week,allocations:[{unitId:"store",count:1,used:0}]}];
  const before=JSON.stringify(g),q=advanceYenSettlementWeek(g),m=q.economy.markets[0];
  assert.equal(JSON.stringify(g),before);
  const sold=m.products[0].sold;
  assert.ok(sold>0&&sold<=60);assert.equal(m.average,300);
  assert.equal(q.items[0].qty,60-sold);assert.equal(q.book.balance[A.Inventory],60-sold);
  assert.equal(q.book.weeks.at(-1)[A.Sales],-sold*300);
  assert.equal(q.units[0].retailSales.items[0].amount,sold*300);
  assert.ok(q.units[0].fieldStaff.experience>0);
  const restored=await decodeYenCheckpoint(await encodeYenCheckpoint(q));
  assert.equal(JSON.stringify(advanceYenSettlementWeek(q)),JSON.stringify(advanceYenSettlementWeek(restored)));
  g.items[0].price=Number.MAX_SAFE_INTEGER;
  unchanged(g,()=>advanceYenSettlementWeek(g),/範囲/);
});

test("円実稼働週の契約納入は実在庫・原価・双方の管理枠・旧契約・復元後の満了まで一致",async()=>{
  const g=checkpointFixture(),e=g.economy,b=g.book,home=g.companies.length;
  g.items[0].qty=2;g.items[0].book=101;post(b,A.Inventory,A.Cash,101);g.cash=b.balance[A.Cash];
  const id=g.people.length;
  g.people.push({name:"担当",hired:false,salary:1,skills:[0,0,0,0,0,0,60],unit:"仕入"});
  e.profiles.push({employer:0,job:6,preference:6,diligence:60,growth:60,career:[],assignments:[]});
  Object.assign(e.profiles[0],{diligence:60,growth:60,sense:60,motivation:60,knowledge:60});
  const line={role:2,buy:false,item:0,company:0,count:1,label:"継続契約 #2",contractId:2};
  g.units[0].task=line;
  e.firms[0].business.units=[{name:"仕入",role:6,ids:[id],task:{...line,role:6,buy:true,company:home}}];
  const deal={id:2,seller:home,owner:home,buyer:0,item:0,sku:0,count:1,price:300,
    term:2,status:"active",start:g.week,opened:g.week,end:g.week+1,due:0,amount:0,delivered:0,profit:0,misses:{},trust:0,credit:false};
  const old={...deal,id:1,status:"closed",start:g.week-1,opened:g.week-1,delivered:1,due:1,amount:300,profit:250,
    history:[{week:g.week-1,delivered:1,missing:0}],reason:"再編により契約 #2 へ承継"};
  e.contracts=[old,deal];e.sequence=2;
  const before=JSON.stringify(g),q=advanceYenSettlementWeek(g),buyer=q.economy.firms[0];
  assert.equal(JSON.stringify(g),before);assert.deepEqual(q.economy.contracts[0],old);
  assert.equal(q.economy.trades.at(-1).contractId,2);
  assert.equal(q.units[0].managed,1);assert.equal(buyer.business.units[0].managed,1);
  assert.equal(q.items[0].book,50);assert.equal(buyer.business.inventory[0].book,300);
  assert.equal(q.economy.contracts[1].profit,249);
  const r=advanceYenSettlementWeek(await decodeYenCheckpoint(await encodeYenCheckpoint(q)));
  assert.equal(JSON.stringify(r),JSON.stringify(advanceYenSettlementWeek(q)));
  assert.equal(r.economy.contracts[1].status,"expired");assert.equal(r.economy.contracts[1].profit,499);
  assert.equal(r.economy.contracts[1].amount,600);assert.deepEqual(r.economy.contracts[0],old);
  e.firms[0].business.units[0].task.company=1;
  unchanged(g,()=>advanceYenSettlementWeek(g),/取引先/);
});

import {seedYenCatalog} from "../src/engine/yenCatalog.ts";
import {facility as yenMachine} from "../src/engine/facilities.ts";
import {yenOperatingCost as processing} from "../src/engine/yenProduction.ts";
import {catalogue as firmCatalogue} from "../src/engine/business.ts";
import {materials as inputRecipe} from "../src/engine/catalog.ts";

test("拡張150品目の円売価・個別操業費と既存BOMの原価を全件監査、旧品目は従来通り",()=>{
  for(const seed of [42,7,2026]){
    const items=seedYenCatalog({seed});
    assert.equal(items.length,150);
    const copy=firmCatalogue({moneyUnit:"JPY",items});
    for(const [i,p] of items.entries()){
      const inputs=inputRecipe(p);
      assert.equal(processing(copy[i]),p.yenProcessing);
      assert.ok(Number.isSafeInteger(p.price)&&Number.isSafeInteger(p.yenProcessing)&&p.yenProcessing>0);
      assert.ok(p.price>processing(p)+inputs.reduce((sum,r)=>sum+r.count*items[r.id].price,0));
    }
    assert.deepEqual(seedYenCatalog({seed}),items);
  }
  assert.equal(processing({name:"食器用洗剤",price:300}),10000);
});

test("円実稼働週で後置の材料ラインから先に製造、300円品に操業費と材料を一度だけ計上",async()=>{
  const g=checkpointFixture(),b=g.book,e=g.economy;
  g.items=seedYenCatalog({seed:g.seed});
  const item=g.items.findIndex(p=>p.name==="食器用洗剤"),raw=inputRecipe(g.items[item])[0].id;
  g.units=[];b.facilityCohorts=[];
  for(const [index,id] of [item,raw].entries()){
    const name="生産"+id;
    if(index){g.people.push(structuredClone(g.people[0]));e.profiles.push(structuredClone(e.profiles[0]));}
    const person=index?g.people.length-1:0;
    g.people[person].unit=name;
    Object.assign(e.profiles[person],{job:1,management:50,diligence:60,growth:60,motivation:60,sense:60,knowledge:60});
    g.units.push({role:1,name,ids:[person],task:{role:1,item:id,label:"生産",target:1},facilityAllocationId:name});
    b.facilityCohorts.push({id:name,key:yenMachine(g.items[id]),kind:"production",acquiredWeek:g.week,capacity:10,
      unitCost:100,unitFee:1,life:10,count:1,remaining:10,unitValue:100,usageWeek:g.week,allocations:[{unitId:name,count:1,used:0}]});
    post(b,A.Plant,A.Cash,100);
  }
  g.cash=b.balance[A.Cash];
  const q=advanceYenSettlementWeek(g);
  assert.equal(q.items[item].price,300);assert.equal(q.items[raw].qty,0);
  assert.equal(q.items[item].qty,1);assert.equal(q.items[item].book,9+8);
  assert.equal(q.book.balance[A.Inventory],17);
  assert.equal(q.book.weeks.at(-1)[A.Wages],602);assert.equal(q.book.balance[A.Plant],180);
  const restored=await decodeYenCheckpoint(await encodeYenCheckpoint(q));
  assert.equal(restored.items[item].yenProcessing,8);
  for(const amount of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1]){
    g.items[item].yenProcessing=amount;
    unchanged(g,()=>advanceYenSettlementWeek(g),/操業費|範囲|不正/);
  }
});
