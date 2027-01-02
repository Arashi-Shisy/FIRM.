import test from "node:test";
import assert from "node:assert/strict";
import { seedYenCatalog } from "../src/engine/yenCatalog.ts";
import { productionCoefficient } from "../src/engine/productionCoefficients.ts";
import { allocateRetail, retailCoefficient, retailPointsForUnits, retailTickScale, retailUnitTicks } from "../src/engine/retailCoefficients.ts";
import { pointTicks } from "../src/engine/equipmentUsage.ts";
import { yenScaleProfile } from "../src/engine/yenScaleProfile.ts";
const old=seedYenCatalog({seed:42}),mass=seedYenCatalog({seed:42},"mass-v1");
const by=(name,data=mass)=>data.find(p=>p.name===name);
test("明示円量産カタログのみ係数を切替し旧円価格・品目・BOMは変えない",()=>{
  assert.deepEqual(mass.map(({yenMassProfile,...p})=>p),old);
  assert.equal(productionCoefficient(by("食器用洗剤",old)),8);
  assert.equal(productionCoefficient(by("食器用洗剤")),2000);
  assert.equal(retailCoefficient(by("食器用洗剤",old)),6);
  assert.equal(retailCoefficient(by("食器用洗剤")),1000);
  for(const p of mass){
    assert.equal(pointTicks(1/productionCoefficient(p)),120000/yenScaleProfile(p).production);
    if(!p.mat)assert.equal(pointTicks(retailPointsForUnits(p,1)),120000/yenScaleProfile(p).retail);
  }
});
test("100万個の単一販売、混載量産と従来品目の混用拒否",()=>{
  const d=by("食器用洗剤"),c=by("スマートフォン");
  const row=allocateRetail(2000,[{key:"d",item:d,available:1e6}]);
  assert.equal(row.units.get("d"),1e6);assert.equal(row.usedPoints,1000);
  const list=[{key:"d",item:d,available:2e6},{key:"c",item:c,available:1e5}];
  const mixed=allocateRetail(1000,list);
  assert.equal(mixed.usedPoints,1000);
  assert.ok(Math.abs(retailPointsForUnits(d,mixed.units.get("d"))-retailPointsForUnits(c,mixed.units.get("c")))<=1/retailCoefficient(c));
  assert.throws(()=>allocateRetail(10,[{key:"d",item:d},{key:"old",item:by("スマートフォン",old)}]));
});
test("量産混載の区間高速配分は逐次スケジューラと同じ",()=>{
  const items=["食器用洗剤","スマートフォン","コンパクトカー","無線マウス"].map(n=>by(n));
  function slow(points,lines){
    const cost=lines.map(x=>retailUnitTicks(x.item)), used=lines.map(()=>0), counts=lines.map(()=>0);
    let budget=Math.floor(points*retailTickScale(lines[0].item));
    while(budget>0){
      let winner=-1;
      for(let i=0;i<lines.length;i++){
        if(counts[i]>=lines[i].available||cost[i]>budget)continue;
        if(winner<0||used[i]<used[winner])winner=i;
      }
      if(winner<0)break;
      budget-=cost[winner];counts[winner]++;used[winner]+=cost[winner];
    }
    return counts;
  }
  for(let i=0;i<30;i++){
    const lines=items.map((item,k)=>({key:String(k),item,available:1+(i*791+k*431)%90000}));
    const points=150+i*4;
    const fast=allocateRetail(points,lines);
    assert.deepEqual(lines.map(x=>fast.units.get(x.key)),slow(points,lines));
  }
});

import {seedYenScenario} from "../src/engine/yenSeed.ts";
import {advanceYenSettlementWeek} from "../src/engine/yenSettlementWeek.ts";
import {auditYenCheckpoint} from "../src/engine/yenCheckpoint.ts";
import {encodeYenCheckpoint,decodeYenCheckpoint} from "../src/storage/yenCheckpoint.ts";
import {firmState} from "../src/engine/business.ts";
import {weeklyConsumerUnits} from "../src/engine/yenScaleProfile.ts";

test("明示量産500社の実売、人口需要、設備端数、チェックポイント復元を監査",async()=>{
  const g=seedYenScenario(42,{population:100000000});
  const i=g.items.findIndex(p=>p.name==="スマートフォン");
  assert.ok(g.items.every(p=>p.yenMassProfile==="mass-v1"));
  assert.equal(firmState(g,0).items[i].yenMassProfile,"mass-v1");
  const mismatched=structuredClone(g);
  delete mismatched.items[i].yenMassProfile;
  assert.throws(()=>auditYenCheckpoint(mismatched),/量産品目版/);
  const q=advanceYenSettlementWeek(g);
  auditYenCheckpoint(q);
  assert.equal(q.yenPopulation,100000000);
  const market=q.economy.markets.find(m=>m.id===i);
  assert.ok(market.size>weeklyConsumerUnits(q.items[i],100000000)*0.9);
  assert.ok(q.economy.markets.filter(m=>m.products.some(p=>p.sold)).length>=75);
  assert.ok(q.economy.trades.some(t=>t.contractId&&t.amount>0));
  const restored=await decodeYenCheckpoint(await encodeYenCheckpoint(q));
  assert.deepEqual(restored.yenPopulation,q.yenPopulation);
  assert.equal(JSON.stringify(advanceYenSettlementWeek(q)),JSON.stringify(advanceYenSettlementWeek(restored)));
});
