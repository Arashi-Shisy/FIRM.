import test from "node:test";
import assert from "node:assert/strict";
import {planRetailExpansion,expandPolicyRetail} from "../src/engine/yenPolicyRetail.ts";
import {seedYenScenario} from "../src/engine/yenSeed.ts";
import {advanceYenSettlementWeek} from "../src/engine/yenSettlementWeek.ts";
import {companiesForWeek} from "../src/engine/business.ts";
import {auditYenCheckpoint} from "../src/engine/yenCheckpoint.ts";
import {A} from "../src/engine/accounting.ts";

const facts={labor:100,facilities:100,soldPoints:99,stockedShortagePoints:30,managementSpare:10,laborAvailable:100,wage:48000,workerPoints:4,cash:10000000,reserve:1000000,packagePoints:10,packageCost:500000,packageFee:5000};
test("実売と在庫・不足・管理余力・現金のすべてを満たす店舗だけ段階的に拡大",()=>{
  assert.deepEqual(planRetailExpansion(facts),{hires:3,equipment:1,target:110,cost:500000});
  for(const patch of [{soldPoints:89},{stockedShortagePoints:0},{managementSpare:0},{laborAvailable:0},{cash:1000000}]){
    assert.equal(planRetailExpansion({...facts,...patch}),undefined);
  }
  assert.deepEqual(planRetailExpansion({...facts,labor:120,managementSpare:0,laborAvailable:0}),{hires:0,equipment:1,target:110,cost:500000});
  assert.deepEqual(planRetailExpansion({...facts,facilities:120}),{hires:3,equipment:0,target:110,cost:0});
});
test("成熟世界の実13週から四半期レビュー、支配企業を除外し資金・設備・労働人口を保存",()=>{
  let g=seedYenScenario(42,{population:100000000,mature:true});
  for(let i=0;i<13;i++)g=advanceYenSettlementWeek(g);
  assert.equal(g.week,14);
  const stable=structuredClone(g);
  const all=companiesForWeek(g,g.week);
  const scope=new Set([0]);
  const before=g.economy.firms.map(f=>({cash:f.book.balance[A.Cash],plant:f.book.balance[A.Plant],staff:f.business.units.reduce((a,u)=>a+(u.fieldStaff?.count??0),0)}));
  const pool=g.fieldStaffPool[3].available.count;
  expandPolicyRetail(g,all,scope);
  auditYenCheckpoint(g);
  const after=g.economy.firms.map(f=>({cash:f.book.balance[A.Cash],plant:f.book.balance[A.Plant],staff:f.business.units.reduce((a,u)=>a+(u.fieldStaff?.count??0),0)}));
  assert.deepEqual(after[0],before[0]);
  assert.ok(after.some((x,i)=>x.cash!==before[i].cash||x.staff!==before[i].staff));
  assert.ok(after.every((x,i)=>x.cash<=before[i].cash&&x.plant-before[i].plant===before[i].cash-x.cash&&x.staff>=before[i].staff));
  assert.equal(after.reduce((a,x,i)=>a+x.staff-before[i].staff,0),pool-g.fieldStaffPool[3].available.count);
  // Actual independent path and authoritative payroll/close, not a seed rewrite.
  const next=advanceYenSettlementWeek(stable);
  auditYenCheckpoint(next);
  assert.deepEqual(advanceYenSettlementWeek(stable),next);
  console.log(JSON.stringify({expanded:after.filter((x,i)=>x.cash!==before[i].cash||x.staff!==before[i].staff).length,hires:pool-g.fieldStaffPool[3].available.count}));
});
