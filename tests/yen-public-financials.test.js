import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, closeBook } from "../src/engine/accounting.ts";
import { publishQuarter, publishGuidance, refreshExpectations } from "../src/engine/disclosure.ts";
import { classifySegments, publicSegmentQuarter } from "../src/engine/companySegments.ts";
import { publicFinancialQuarter, companyFinancialMetrics } from "../src/engine/companyFinancials.ts";
import { actualPeriod, emptyOutlook, publishedActuals } from "../src/engine/stockOutlook.ts";
import { compareCompanies } from "../src/engine/companyComparables.ts";
function stock(listed=true){return {listed,price:10,issued:100,treasury:0,lot:1000,outlook:emptyOutlook(),bars:[],events:[],payouts:[]};}
function fixture(){
  const book=openBook(1000,0,0,0,undefined,"JPY");
  const other=openBook(500,0,0,0,undefined,"JPY");
  return {moneyUnit:"JPY",book,week:1,companies:[{name:"他社"}],
    economy:{exchange:[stock(),stock()],firms:[{book:other}]}};
}
function sell(b,week,n){
  post(b,A.Cash,A.Sales,n);
  const ss=b.segments??={};const p=ss.current??={quarterFirst:Math.floor((week-1)/13)*13+1,weeks:0,sales:0,pending:0,lines:{}};
  p.pending=n;p.pendingWeek=week;
  const line=p.lines.x??={category:"洗剤",field:"化学"};line.retailOwn=(line.retailOwn??0)+n;
  closeBook(b,week);
}
const unchanged=(g,fn,p)=>{const before=JSON.stringify(g);assert.throws(fn,p);assert.equal(JSON.stringify(g),before);};
test("円法人ごと実13週の閉鎖済みactual/単体財務/segmentのみ公表、IPO当週未決算除外・公開後も元帳不変",()=>{
  const g=fixture(),b=g.book,x=g.economy.exchange[1];
  for(let week=1;week<=13;week++)sell(b,week,300);
  g.week=14;post(b,A.Cash,A.Capital,300);const bookBefore=JSON.stringify(b);
  const row=b.quarters[0];
  publishQuarter(g,1,row,14,true);
  assert.equal(JSON.stringify(b),bookBefore);
  const a=x.outlook.actuals[0],f=x.publicFinancials[0],s=x.publicSegments[0];
  assert.equal(a.moneyUnit,"JPY");assert.equal(a.complete,true);assert.equal(a.result.sales,3900);
  assert.equal(f.moneyUnit,"JPY");assert.equal(f.cash,b.balance[A.Cash]-300);
  assert.equal(s.moneyUnit,"JPY");assert.equal(s.sales,3900);
  assert.equal(x.outlook.consensus.length,1);assert.equal(x.outlook.consensus[0].moneyUnit,"JPY");assert.equal(x.price,10);
  assert.equal(companyFinancialMetrics(x,13).latest,undefined);
  const m=companyFinancialMetrics(x,14);assert.equal(m.latest.cash,f.cash);
  assert.equal(m.marketCap,undefined);assert.equal(m.ev,undefined);assert.equal(m.evEbitda,null);
  assert.equal(compareCompanies(g.economy.exchange,1,14),undefined);
  const before=JSON.stringify(g);publishQuarter(g,1,row,14,true);assert.equal(JSON.stringify(g),before);
  unchanged(g,()=>publishGuidance(g,1,{sales:1,operating:1,net:1}),/単位/);
  refreshExpectations(g,1,14,false);
  assert.ok(x.outlook.consensus.every(r=>r.moneyUnit==="JPY"));
});
test("未上場・未公表・途中欠測・別法人row/単位不一致は公表しない",()=>{
  const g=fixture(),b=g.book,x=g.economy.exchange[1];
  sell(b,1,1);sell(b,13,300);g.week=14;
  publishQuarter(g,1,b.quarters[0],14);assert.equal(x.outlook.actuals.length,0);
  assert.equal(x.publicFinancials,undefined);assert.equal(x.publicSegments,undefined);
  const other=g.economy.firms[0].book;
  for(let w=1;w<=13;w++)sell(other,w,1);
  g.economy.exchange[0].listed=false;publishQuarter(g,0,other.quarters[0],14);
  assert.equal(g.economy.exchange[0].outlook.actuals.length,0);
  g.economy.exchange[0].listed=true;
  unchanged(g,()=>publishQuarter(g,1,other.quarters[0],14),/一致/);
  unchanged(g,()=>publishQuarter(g,0,other.quarters[0],15),/時点/);
  publishQuarter(g,0,other.quarters[0],14);assert.equal(g.economy.exchange[0].outlook.actuals[0].result.sales,13);
  assert.equal(g.economy.exchange[1].outlook.actuals.length,0);
  assert.equal(publicFinancialQuarter(other,{first:1,last:13,published:14,result:{sales:13,operating:13,net:13}}),undefined);
  assert.equal(publicSegmentQuarter(b,1,13,301,14),undefined);
});
test("円公表52週の実集計・将来データ非表示、混在・欠測は年間未算出",()=>{
  const g=fixture(),b=g.book,x=g.economy.exchange[1];
  for(let week=1;week<=52;week++){
    sell(b,week,300);
    g.week=week;
    if(week%13===0)publishQuarter(g,1,b.quarters.at(-1),week);
  }
  const rows=x.outlook.actuals;
  assert.equal(actualPeriod(rows,{first:1,last:52},52).sales,15600);
  assert.equal(actualPeriod(rows,{first:1,last:52},51),undefined);
  assert.equal(actualPeriod(rows.slice(1),{first:1,last:52},52),undefined);
  const mixed=[{...rows[0],moneyUnit:undefined},...rows.slice(1)];
  assert.equal(actualPeriod(mixed,{first:1,last:52},52),undefined);
  const bad={...rows[0],complete:undefined};assert.equal(publishedActuals([bad],52).length,0);
  const legacy=rows.map(r=>({...r,moneyUnit:undefined}));
  assert.equal(actualPeriod(legacy,{first:1,last:52},52).sales,15600);
  assert.equal(actualPeriod([...legacy,bad],{first:1,last:52},52),undefined);
  const m=companyFinancialMetrics(x,52);
  assert.equal(m.annual.sales,15600);assert.equal(m.moneyUnit,"JPY");
  assert.ok(m.fcf!==undefined);assert.equal(m.marketCap,undefined);
  assert.equal(companyFinancialMetrics({...x,outlook:{...x.outlook,actuals:mixed}},52).annual,undefined);
});
test("円セグメント60%境界は安全範囲を超える中間積でも厳密",()=>{
  const sales=9007199254740990, part=5404319552844594;
  const p={moneyUnit:"JPY",first:1,last:13,published:13,sales,lines:[
    {category:"A",field:"A",retailOwn:part},{category:"B",field:"B",wholesaleOwn:sales-part}
  ]};
  assert.equal(classifySegments(p).industry,"A");assert.equal(classifySegments(p).business,"垂直統合");
  p.lines[0].retailOwn--;p.lines[1].wholesaleOwn++;
  assert.equal(classifySegments(p).industry,"複合");assert.equal(classifySegments(p).business,"複合");
});
