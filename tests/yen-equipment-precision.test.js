import test from "node:test";
import assert from "node:assert/strict";
import {addPoints, pointTicks, usedPoints, withUsage} from "../src/engine/equipmentUsage.ts";

test("旧円設備1/120端数の保存表現と意味を維持", () => {
  const previous={used:4,usedRemainder:24};
  assert.equal(usedPoints(previous),4.2);
  assert.deepEqual(withUsage(previous,4.2),previous);
  assert.deepEqual(withUsage(previous,0),{used:0});
});

test("量産1/1000ptの使用を正確に蓄積し旧表現へ正規化", () => {
  let state={used:0};
  state=withUsage(state,addPoints(usedPoints(state),1/1000));
  assert.deepEqual(state,{used:0,usedFineRemainder:120});
  state=JSON.parse(JSON.stringify(state));
  for(let i=1;i<1000;i++)state=withUsage(state,addPoints(usedPoints(state),1/1000));
  assert.deepEqual(state,{used:1});
  assert.deepEqual(withUsage({used:0,usedFineRemainder:120},0),{used:0});
});

test("不正な旧・新端数の混在と非正規表現を拒否", () => {
  assert.throws(()=>usedPoints({used:0,usedRemainder:120}));
  assert.throws(()=>usedPoints({used:0,usedRemainder:1,usedFineRemainder:120}));
  assert.throws(()=>usedPoints({used:0,usedFineRemainder:1000}));
  assert.throws(()=>pointTicks(1/17));
});

import {
  aggregateFacilityPackage, allocateFacilityCohort, beginFacilityCohortWeek,
  facilityUnitCapacity, purchaseFacilityCohort, recordFacilityCohortUse,
  releaseFacilityCohort,
} from "../src/engine/facilityCohorts.ts";

test("円コホートの微小稼働を保存、上限・解放・週更新を確認", () => {
  const key="自動車製造設備";
  const target={id:"line",role:1,key};
  let rows=purchaseFacilityCohort([], "batch", aggregateFacilityPackage(key,1,false,"JPY"), 1).cohorts;
  rows=allocateFacilityCohort(rows,"batch",target,1);
  assert.throws(()=>recordFacilityCohortUse(rows,"batch",target,1,0.001));
  rows=recordFacilityCohortUse(rows,"batch",target,1,0.001,"JPY");
  assert.equal(rows[0].allocations[0].usedFineRemainder,120);
  rows=JSON.parse(JSON.stringify(rows));
  assert.equal(facilityUnitCapacity(rows,target).used,0.001);
  assert.throws(()=>releaseFacilityCohort(rows,"batch",target,1));
  assert.throws(()=>recordFacilityCohortUse(rows,"batch",target,1,10,"JPY"));
  assert.deepEqual(beginFacilityCohortWeek(rows,1),rows);
  rows=recordFacilityCohortUse(rows,"batch",target,1,9.999,"JPY");
  assert.equal(facilityUnitCapacity(rows,target).remaining,0);
  rows=beginFacilityCohortWeek(rows,2);
  assert.equal(facilityUnitCapacity(rows,target).remaining,10);
  assert.deepEqual(rows[0].allocations[0],{unitId:"line",count:1,used:0});
});
