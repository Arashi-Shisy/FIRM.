import test from "node:test";
import assert from "node:assert/strict";
import { A, earnings } from "../src/engine/accounting.ts";
import {
  emptyProfit, itemTarget, projectTarget, recordProfit, allocateProfitCost,
  allocateProfitField, grossProfit, contributionProfit, reconcileProfit,
  newProductProfitBook, appendProfitWeek, transferProfitTarget, sumProfitWeeks,
  profitFields,
} from "../src/engine/productProfit.ts";
const a=itemTarget(10), b=itemTarget(20), p=projectTarget(1);
const ledger=()=>{const r=Array(A.Count).fill(0);r[A.Sales]=-300;r[A.Cost]=180;
  r[A.Wages]=60;r[A.Ads]=10;r[A.Admin]=10;return r;};
test("担当能力基準で整数配賦し、端数の同順位を安定させる",()=>{
  const weights=[{target:b,weight:1},{target:a,weight:1}];
  assert.deepEqual(allocateProfitCost(5,weights),{entries:{[a]:3,[b]:2},common:0});
  assert.deepEqual(allocateProfitCost(5,[...weights].reverse()),allocateProfitCost(5,weights));
});
test("複数割当の重複を統合し、共通費用を誤配賦しない",()=>{
  assert.deepEqual(allocateProfitCost(9,[{target:a,weight:1},{target:b,weight:1},{target:a,weight:1}]),{entries:{[a]:6,[b]:3},common:0});
  assert.deepEqual(allocateProfitCost(9,[{target:a,weight:0}]),{entries:{},common:9});
  assert.throws(()=>allocateProfitCost(1,[{target:a,weight:-1}]));
});
test("返品等の負額の整数配賦も金額を保持する",()=>{
  assert.deepEqual(allocateProfitCost(-5,[{target:a,weight:1},{target:b,weight:1}]),{entries:{[a]:-3,[b]:-2},common:0});
});
test("製品別採算は売上原価、維持費、広告、担当人件費を二重計上しない",()=>{
  const e={};recordProfit(e,a,{sales:300,cost:180,ads:10});
  allocateProfitField(e,"wages",60,[{target:a,weight:1}]);
  allocateProfitField(e,"maintenance",10,[{target:a,weight:1}]);
  const w=reconcileProfit(ledger(),e,53,10);
  assert.equal(grossProfit(w.entries[a]),120);
  assert.equal(contributionProfit(w.entries[a]),40);
  assert.deepEqual(w.common,emptyProfit());
  assert.equal(contributionProfit(w.company),earnings(ledger()).operating);
});
test("配賦できない給与・開発・管理費を全社共通費として保持",()=>{
  const row=ledger();row[A.Research]=20;row[A.Depreciation]=7;row[A.Loss]=3;
  const e={};recordProfit(e,a,{sales:300,cost:180,wages:42,ads:5,maintenance:4});
  const w=reconcileProfit(row,e,53,4);
  assert.equal(w.common.wages,18);assert.equal(w.common.research,20);
  assert.equal(w.common.depreciation,7);assert.equal(w.common.otherAdmin,6);assert.equal(w.common.loss,3);
  assert.equal(contributionProfit(w.entries[a])+contributionProfit(w.common),earnings(row).operating);
  for(const k of profitFields) assert.equal(w.entries[a][k]+w.common[k],w.company[k]);
});
test("維持費の二重計上や過剰配賦を隠さない",()=>{
  assert.throws(()=>reconcileProfit(ledger(),{},53,11));
  const e={};recordProfit(e,a,{wages:61});
  const w=reconcileProfit(ledger(),e,53);
  assert.deepEqual(w.discrepancies,["wages"]);assert.equal(w.common.wages,-1);
});
test("期間集計は実測週のみ、過去を遡及生成せず重複を防止",()=>{
  const book=newProductProfitBook(53);
  appendProfitWeek(book,reconcileProfit(ledger(),{},53),1);
  appendProfitWeek(book,reconcileProfit(ledger(),{},55),1);
  appendProfitWeek(book,reconcileProfit(ledger(),{},66),1);
  assert.equal(book.since,53);assert.equal(book.through,66);
  assert.equal(book.total.coveredWeeks,3);assert.equal(book.weeks.length,1);
  assert.equal(book.quarters.length,2);
  assert.equal(book.quarters[0].coveredWeeks,2);
  assert.equal(book.total.company.sales,900);
  assert.throws(()=>appendProfitWeek(book,reconcileProfit(ledger(),{},66)));
  assert.equal(sumProfitWeeks([]),null);
});
test("開発案件から完成SKUに実績を移管し会計元帳と総額は不変",()=>{
  const book=newProductProfitBook(53);
  const r=ledger();r[A.Research]=20;
  const e={};recordProfit(e,p,{research:20,wages:20});
  recordProfit(e,a,{sales:300,cost:180,wages:40,ads:10});
  appendProfitWeek(book,reconcileProfit(r,e,53));
  const total=structuredClone(book.total.company);
  transferProfitTarget(book,p,a);
  assert.equal(book.total.entries[p],undefined);
  assert.equal(book.total.entries[a].research,20);
  assert.equal(book.total.entries[a].wages,60);
  assert.equal(book.weeks[0].entries[a].research,20);
  assert.equal(book.quarters[0].entries[a].research,20);
  assert.deepEqual(book.total.company,total);
  transferProfitTarget(book,p,a);
  assert.equal(book.total.entries[a].research,20);
  assert.equal(contributionProfit(book.total.entries[a])+contributionProfit(book.total.common),earnings(r).operating);
});
test("保存を往復しても実測開始・合計・残高の情報を維持",()=>{
  const book=newProductProfitBook(55);
  const e={};recordProfit(e,b,{sales:300,cost:180});
  appendProfitWeek(book,reconcileProfit(ledger(),e,55));
  assert.deepEqual(JSON.parse(JSON.stringify(book)),book);
  assert.equal(sumProfitWeeks(book.weeks).entries[b].sales,300);
});
