import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, closeBook } from "../src/engine/accounting.ts";
import { publishQuarter, publishGuidance, guidanceOrder, refreshExpectations, npcGuidance } from "../src/engine/disclosure.ts";
import { emptyOutlook, estimateConsensus, recordGuidance, recordPublicQuarter, predictedValuation, surpriseFor, actualPeriod } from "../src/engine/stockOutlook.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
const facts=(first=1,n=3900)=>({moneyUnit:"JPY",complete:true,first,last:first+12,published:first+12,result:{sales:n,operating:n,net:n}});
const context={moneyUnit:"JPY",seed:42,issuer:-1,analysts:3,founded:1,beforeClose:false};
const stock=()=>({listed:true,price:100,issued:100,treasury:0,holders:{},lot:1000,outlook:emptyOutlook(),funds:[],founder:100});
function fixture(){
  const b=openBook(1000,0,0,0,undefined,"JPY"),other=openBook(1000,0,0,0,undefined,"JPY");
  return {moneyUnit:"JPY",week:13,book:b,companies:[{}],economy:{firms:[{book:other,foundedWeek:1}],exchange:[stock(),stock()],demand:100,rate:20}};
}
function unchanged(g,fn,p){const before=JSON.stringify(g);assert.throws(fn,p);assert.equal(JSON.stringify(g),before);}
test("同一公開JPY入力から安定した3アナリストの安全整数見通し・過去予想との差",()=>{
  const a=facts(),first=recordPublicQuarter(undefined,a,context);
  assert.equal(first.actuals.length,1);assert.equal(first.consensus.length,1);
  const c=first.consensus[0];assert.equal(c.moneyUnit,"JPY");assert.equal(c.analysts,3);
  assert.deepEqual(c,estimateConsensus({...context,week:13,actuals:[a]}));
  for(const r of [c.quarter,c.forward,c.fiscal].filter(Boolean))
    for(const key of ["sales","operating","net"]){
      assert.ok(Number.isSafeInteger(r.range.low[key]));
      assert.ok(Number.isSafeInteger(r.range.median[key]));
      assert.ok(Number.isSafeInteger(r.range.high[key]));
      assert.ok(r.range.low[key]<=r.range.median[key]&&r.range.median[key]<=r.range.high[key]);
    }
  const next=facts(14,4000),after=recordPublicQuarter(first,next,context);
  assert.equal(after.surprises.length,1);assert.equal(after.surprises[0].moneyUnit,"JPY");
  assert.equal(after.surprises[0].expectedWeek,13);
  assert.equal(after.surprises[0].difference.net,4000-c.quarter.range.median.net);
  assert.equal(predictedValuation(10,100,c).per,null);
});
test("異通貨・将来・不完全実績は誤予想しない、巨額で未算出でも実公表事実を保持",()=>{
  const a=facts(),first=recordPublicQuarter(undefined,a,context);
  assert.equal(estimateConsensus({...context,moneyUnit:undefined,week:13,actuals:[a]}),undefined);
  assert.equal(estimateConsensus({...context,week:12,actuals:[a]}),undefined);
  assert.equal(estimateConsensus({...context,week:13,actuals:[{...a,complete:undefined}]}),undefined);
  assert.equal(estimateConsensus({...context,week:13,actuals:[a,{...a,moneyUnit:undefined}]}),undefined);
  assert.throws(()=>recordGuidance(first,{first:1,last:52,published:13,result:{sales:300,operating:1,net:1}}),/単位/);
  const huge=facts(1,MAX_MONEY);
  const result=recordPublicQuarter(undefined,huge,context);
  assert.equal(result.actuals[0].result.sales,MAX_MONEY);assert.equal(result.consensus.length,0);
  assert.equal(surpriseFor({...a,result:{sales:1,operating:1,net:-MAX_MONEY}},
    [{...first.consensus[0],week:1,quarter:{...first.consensus[0].quarter,first:1,last:13}}]),undefined);
});
test("手動の円公表予想は上場・実法人権限・同単位と期間・整数金額、操作はimmutable",()=>{
  const g=fixture(),x=g.economy.exchange[1];
  for(let w=1;w<=13;w++){post(g.book,A.Cash,A.Sales,300);closeBook(g.book,w);}
  publishQuarter(g,1,g.book.quarters[0],13);
  assert.equal(x.outlook.consensus[0].analysts,3);
  unchanged(g,()=>publishGuidance(g,1,{sales:1,operating:1,net:1}),/単位/);
  unchanged(g,()=>publishGuidance(g,0,{sales:1,operating:1,net:1},"JPY"),/権限/);
  unchanged(g,()=>publishGuidance(g,1,{sales:0.5,operating:1,net:1},"JPY"),/金額/);
  const before=JSON.stringify(g);
  const updated=guidanceOrder(g,1,{type:"guidance",moneyUnit:"JPY",result:{sales:15000,operating:1000,net:300}});
  assert.equal(JSON.stringify(g),before);
  assert.equal(updated.economy.exchange[1].outlook.guidance[0].moneyUnit,"JPY");
  assert.equal(updated.economy.exchange[1].outlook.consensus.at(-1).moneyUnit,"JPY");
  assert.equal(updated.economy.exchange[1].price,x.price);
  g.economy.exchange[1].listed=false;
  unchanged(g,()=>publishGuidance(g,1,{sales:1,operating:1,net:1},"JPY"),/上場/);
  g.economy.exchange[1].listed=true;
  unchanged(g,()=>refreshExpectations(g,1,12,false),/時点/);
  unchanged(g,()=>npcGuidance(g,0,{},[]),/未接続/);
});
