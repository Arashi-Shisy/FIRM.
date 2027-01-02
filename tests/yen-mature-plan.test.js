import test from "node:test";
import assert from "node:assert/strict";
import {distributeOpeningQuantity,planMatureUnit,matureOpeningCapital,maxMatureUnitPoints} from "../src/engine/yenMaturePlan.ts";
import {seedYenScenario} from "../src/engine/yenSeed.ts";
import {advanceYenSettlementWeek} from "../src/engine/yenSettlementWeek.ts";
import {auditYenCheckpoint} from "../src/engine/yenCheckpoint.ts";
import {A} from "../src/engine/accounting.ts";
test("成熟市場の初期数量は重み別整数配分で端数を保存",()=>{
  assert.deepEqual(distributeOpeningQuantity(11,[{company:1,direct:false,weight:1},{company:2,direct:true,weight:4}]).map(x=>x.count),[2,9]);
  assert.equal(distributeOpeningQuantity(100,[]).length,0);
  const p=planMatureUnit(1,maxMatureUnitPoints(1));
  assert.ok(p.specialists>1&&p.count>1&&p.hands>0);
  const stake=matureOpeningCapital([{staff:p.specialists,hands:p.hands,role:1,equipment:{key:"自動車製造設備",large:p.large,count:p.count},variableCash:1000000}]);
  assert.ok(stake>10000000&&stake%1000===0);
});
test("成熟円500社を実資金・設備群・人員でシードし、週実売と監査を確認",()=>{
  const g=seedYenScenario(42,{population:100000000,mature:true});
  auditYenCheckpoint(g);
  assert.equal(g.cash,10000000);
  assert.ok(g.economy.firms.some(f=>f.book.facilityCohorts?.some(c=>c.count>1)));
  assert.ok(g.economy.firms.every(f=>f.book.balance[A.Cash]>=10000000));
  assert.ok(g.economy.firms.every(f=>f.business.units.some(u=>u.task)));
  assert.ok(Math.max(...g.economy.firms.map(f=>f.business.units.length))<1000);
  const q=advanceYenSettlementWeek(g);auditYenCheckpoint(q);
  assert.ok(q.economy.markets.filter(m=>m.products.some(p=>p.sold)).length>=75);
  assert.ok(q.economy.firms.filter(f=>f.book.failed==null).length>=450);
  // Actual one-week revenue annualized is a run rate, NOT earned annual sales.
  assert.ok(Math.max(...q.economy.firms.map(f=>f.history.at(-1)?.sales??0))*52>=1e12);
  const markets=q.economy.markets.filter(m=>!m.material);
  const supply=markets.reduce((a,m)=>a+m.supply,0),demand=markets.reduce((a,m)=>a+m.demand,0);
  assert.ok(supply/demand>0.5&&supply/demand<1.5);
});

import {weeklyConsumerUnits} from "../src/engine/yenScaleProfile.ts";
test("成熟初週の基準潜在規模は年間購買頻度から算出し、安価さで複利成長させない",()=>{
  const g=seedYenScenario(42,{population:100000000,mature:true});
  const q=advanceYenSettlementWeek(g);
  for(const m of q.economy.markets.filter(x=>!x.material)){
    const base=weeklyConsumerUnits(q.items[m.id],q.yenPopulation);
    assert.equal(m.size,base,q.items[m.id].name);
    assert.equal(m.trend,0,q.items[m.id].name);
  }
  const r=advanceYenSettlementWeek(q);
  // Even though individual price/availability can vary, in a static
  // world no new product launch justifies a compounding change in baseline.
  const a=q.economy.markets.find(m=>q.items[m.id].name==="スマートフォン");
  const b=r.economy.markets.find(m=>r.items[m.id].name==="スマートフォン");
  assert.ok(Math.abs(b.potential/a.potential-1)<0.002);
});

import {matureLaborPopulation} from "../src/engine/yenMaturePlan.ts";
test("成熟労働人口は固定で、初期配置以外に有限な求職余力を保持",()=>{
  assert.equal(matureLaborPopulation(100000000,150000),500000);
  assert.equal(matureLaborPopulation(1000000,10000),11000);
  assert.throws(()=>matureLaborPopulation(0,10));
});
