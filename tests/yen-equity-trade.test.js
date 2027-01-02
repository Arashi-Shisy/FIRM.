import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post } from "../src/engine/accounting.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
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
  return {moneyUnit:"JPY",week:1,book:home,cash:1700,debt:0,companies:[{},{}],
    group:{loans:[{from:2,to:0,amount:300}]},
    economy:{exchange:[x0,x1,x2],firms:[{book:b0,assets:1300},{book:b1,assets:1000}],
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
