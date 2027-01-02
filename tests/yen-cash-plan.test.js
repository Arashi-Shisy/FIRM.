import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, cashPlan } from "../src/engine/accounting.ts";
import { yenCashPlan, weeklyYenInterest } from "../src/engine/yenCashPlan.ts";
import { payYenPayroll } from "../src/engine/yenPayroll.ts";
import { yenOperatingCost } from "../src/engine/yenProduction.ts";
import { packageFor, retail, install } from "../src/engine/facilities.ts";
import { advertisingFee, recruitmentFee } from "../src/engine/activityCosts.ts";
import { activitySpending } from "../src/engine/activitySpending.ts";
import { forecast } from "../src/engine/design.ts";
import { operatingForecast } from "../src/engine/operatingForecast.ts";
import { productionPlan } from "../src/engine/planning.ts";
import { negotiate } from "../src/engine/exchange.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
function fixture(cash=1000000,debt=101){
  const book=openBook(cash,debt,0,0,undefined,"JPY");
  const companies=[{name:"peer"}],other=openBook(1000,0,0,0,undefined,"JPY");
  const state={moneyUnit:"JPY",name:"home",book,cash,debt,week:1,companies,people:[{salary:300,hired:true},{salary:1,hired:true},{salary:1,hired:true}],
    units:[{role:1,ids:[0],task:{role:1,item:0}},{role:4,ids:[1],task:{role:4,campaign:{mode:2}}},{role:5,ids:[2],task:{role:5,mode:1}}],
    items:[{name:"素材",mat:true,price:300,q:60},{name:"洗剤",price:300,q:60,inputs:[]}],
    economy:{rate:1,bank:0,profiles:[{},{},{}],firms:[{book:other}],contracts:[
      {id:0,seller:1,buyer:0,status:"active",count:3,price:1,credit:false},
      {id:1,seller:0,buyer:1,status:"pending",count:2,price:300,credit:false},
      {id:2,seller:1,buyer:0,status:"active",count:2,price:300,credit:true},
      {id:3,seller:0,buyer:1,status:"active",count:1,price:300,credit:true},
      {id:4,seller:1,buyer:0,status:"closed",count:500,price:300,credit:false}] }};
  const company={id:1,state,employees:[0,1,2],controller:"human",output:new Map()};
  const plan={moneyUnit:"JPY",company:1,week:1,production:[{item:0,quantity:2}],spotPurchases:[
    {moneyUnit:"JPY",seller:0,item:0,quantity:3,price:300,credit:false},
    {moneyUnit:"JPY",seller:0,item:1,quantity:1,price:1,credit:true}],unquotedItems:0};
  return {company,plan};
}
function unchanged(c,fn,pattern){const before=JSON.stringify(c);assert.throws(fn,pattern);assert.equal(JSON.stringify(c),before);}
test("実所属給与・設備維持費・現行週利・現金掛契約・明示生産/仕入見積を一円単位で資金計画へ",()=>{
  const {company,plan}=fixture(),g=company.state;
  install(g,retail);post(g.book,A.Receivable,A.Sales,1);post(g.book,A.Inventory,A.Payable,300);
  const before=JSON.stringify(g),r=cashPlan(g,undefined,{company,plan});
  assert.equal(JSON.stringify(g),before);
  assert.deepEqual(r,{wages:302,interest:1,receivable:1,payable:300,maintenance:10000,
    research:0,advertising:50000,recruiting:40000,activities:90000,
    fixedForecast:469398,contractIn:3,contractOut:600,creditIn:600,creditOut:300,
    operating:20000,spotOut:900,spotCreditOut:1,unquotedItems:0,
    contractForecast:378801,forecast:357901});
  const wage=payYenPayroll(company);
  assert.equal(wage.total,r.wages);assert.equal(g.book.delta[A.Wages],r.wages);
  assert.equal(r.maintenance,packageFor(retail,false,"JPY").fee);
  assert.equal(r.operating,2*yenOperatingCost(g.items[0]));
});
test("既存活動のデフォルトのみ円化、明示投資額・広告額と研究boostはnative",()=>{
  assert.equal(advertisingFee(undefined,"JPY"),50000);
  assert.equal(advertisingFee(300,"JPY"),300);
  assert.equal(recruitmentFee(2,"JPY"),40000);assert.equal(recruitmentFee(0,"JPY"),20000);
  assert.equal(advertisingFee(undefined),5);assert.equal(recruitmentFee(2),4);
  const {company}=fixture(),g=company.state;
  const p=g.items[1],t={role:0,item:1,effort:1};
  const j=forecast(g,t,60),old=forecast({...g,moneyUnit:undefined,items:[g.items[0],{...p,price:1}]},t,60);
  assert.equal(j.fee,120000);assert.equal(j.step,old.step);assert.equal(j.q,old.q);assert.equal(j.next.cost,120000);
  assert.equal(forecast(g,{...t,investment:300},60).fee,300);
  g.units[2].task.budget=300;
  assert.deepEqual(activitySpending(g),{research:0,advertising:300,recruiting:40000});
  assert.deepEqual(activitySpending(g,2),{research:0,advertising:0,recruiting:40000});
});
test("単価未確定・未見積・計画単位/週/法人不一致・旧見積入口は事前拒否",()=>{
  const {company,plan}=fixture(),g=company.state;
  unchanged(g,()=>cashPlan(g),/明示円/);
  unchanged(g,()=>yenCashPlan(company,{...plan,unquotedItems:1}),/未見積/);
  unchanged(g,()=>yenCashPlan(company,{...plan,production:undefined}),/明示円/);
  unchanged(g,()=>yenCashPlan(company,{...plan,week:2}),/明示円/);
  unchanged(g,()=>yenCashPlan(company,{...plan,company:0}),/明示円/);
  unchanged(g,()=>yenCashPlan(company,{...plan,spotPurchases:[{...plan.spotPurchases[0],moneyUnit:"legacy-man"}]}),/明示円/);
  unchanged(g,()=>yenCashPlan(company,{...plan,spotPurchases:[plan.spotPurchases[0],plan.spotPurchases[0]]}),/重複/);
  unchanged(g,()=>productionPlan(g),/円会計/);
  unchanged(g,()=>operatingForecast(g),/円会計/);
  unchanged(g,()=>negotiate(g,{}),/円会計/);
  unchanged(g,()=>yenCashPlan(company,{...plan,spotPurchases:[{...plan.spotPurchases[0],price:0}]}),/1円以上/);
  g.economy.contracts[0].price=0;
  unchanged(g,()=>yenCashPlan(company,plan),/未確定/);
  delete g.economy.contracts[0].price;
  unchanged(g,()=>yenCashPlan(company,plan),/未確定/);
});
test("兆円借入中間積・低額利息ceil・明示数量/契約overflowsを事前拒否",()=>{
  const {company,plan}=fixture(0,500000000000003),g=company.state;
  g.economy.rate=9999;
  assert.equal(weeklyYenInterest(g),Number((BigInt(g.debt)*9999n+9999n)/10000n));
  unchanged(g,()=>yenCashPlan(company,{...plan,production:[{item:0,quantity:MAX_MONEY}]}),/安全/);
  g.economy.contracts[0].count=MAX_MONEY;g.economy.contracts[0].price=300;
  unchanged(g,()=>yenCashPlan(company,plan),/安全/);
});
