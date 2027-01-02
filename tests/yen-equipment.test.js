import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, facilityDepreciation } from "../src/engine/accounting.ts";
import { packageFor, retail, install, dispose, upkeep, fitOpening, migrateFacilityFees } from "../src/engine/facilities.ts";
import { aggregateFacilityPackage, allocateFacilityCohort, depreciateFacilityCohorts } from "../src/engine/facilityCohorts.ts";
import { installYenFacilityCohort, disposeYenFacilityCohort, yenEquipmentSummary } from "../src/engine/yenEquipment.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
function fixture(cash=10000000,plant=0){
  const book=openBook(cash,0,0,plant,undefined,"JPY");
  return {moneyUnit:"JPY",economyScale:"expanded-v1",book,cash,debt:0,week:1,items:[],units:[]};
}
const check=g=>{
  assert.equal(g.book.balance.reduce((n,x)=>n+BigInt(x),0n),0n);
  assert.equal(g.book.delta.reduce((n,x)=>n+BigInt(x),0n),0n);
  assert.equal(g.cash,g.book.balance[A.Cash]);yenEquipmentSummary(g.book);
};
function unchanged(g,action,pattern){
  const before=JSON.stringify(g),lots=g.book.equipment,cohorts=g.book.facilityCohorts;
  assert.throws(action,pattern);assert.equal(JSON.stringify(g),before);
  assert.equal(g.book.equipment,lots);assert.equal(g.book.facilityCohorts,cohorts);
}
test("native設備単価・維持費のみ万円から円、数量容量寿命は不変",()=>{
  for(const key of [retail,"自動車製造設備","素材生産設備","家電製造設備"])for(const large of [false,true]){
    const old=packageFor(key,large),yen=packageFor(key,large,"JPY");
    assert.deepEqual(yen,{...old,cost:old.cost*10000,fee:old.fee*10000});
    const c=aggregateFacilityPackage(key,1,large,"JPY");
    assert.equal(c.unitCost,yen.cost);assert.equal(c.unitFee,yen.fee);assert.equal(c.life,yen.life);assert.equal(c.capacity,yen.capacity);
  }
});
test("実個別設備購入と集約設備購入・維持費・元帳・設備現金観測の同時確定",()=>{
  const g=fixture();
  install(g,retail);installYenFacilityCohort(g,retail,"store",3);
  assert.equal(g.book.equipment.length,1);assert.equal(g.book.facilityCohorts[0].count,3);
  assert.equal(g.cash,10000000-4*520000);
  assert.equal(g.book.balance[A.Plant],4*520000);
  assert.equal(upkeep(g.book),40000);
  assert.equal(g.book.equipmentCash.pending.acquired,4*520000);
  check(g);
});
test("1円/300円 個別と集約の処分残高・損失・現金は同一",()=>{
  for(const value of [1,3,300,1000000000000]){
    const a=fixture(0,value*3),b=fixture(0,value*3);
    const s={...packageFor(retail,false,"JPY"),cost:value,life:104};
    a.book.equipment=Array.from({length:3},()=>[value,104,{...s}]);
    b.book.equipment=[];b.book.facilityCohorts=[{...aggregateFacilityPackage(retail,1,false,"JPY"),
      unitCost:value,unitValue:value,id:"batch",count:3,remaining:104,usageWeek:1,allocations:[]}];
    dispose(a,retail);dispose(a,retail);disposeYenFacilityCohort(b,"batch",2);
    assert.deepEqual(a.book.balance,b.book.balance);assert.deepEqual(a.book.delta,b.book.delta);
    assert.deepEqual(a.book.equipmentCash,b.book.equipmentCash);
    assert.equal(a.book.balance[A.Plant],value);assert.equal(a.cash,Number(BigInt(value)*7n/10n)*2);
    assert.equal(upkeep(a.book),upkeep(b.book));check(a);check(b);
  }
});
test("資金不足・予約済/使用済設備・観測overflowは全状態不変",()=>{
  const g=fixture(1);
  unchanged(g,()=>install(g,retail),/資金不足|資金が不足/);
  unchanged(g,()=>installYenFacilityCohort(g,retail,"x",1),/資金不足|資金が不足/);
  const h=fixture();h.book.equipmentCash.pending.acquired=MAX_MONEY;
  unchanged(h,()=>install(h,retail),/安全/);
  unchanged(h,()=>installYenFacilityCohort(h,retail,"x",1),/安全/);
  h.book.equipmentCash.pending.acquired=0;
  install(h,retail);
  h.units=[{role:3,task:{role:3},facilityLine:"small",ids:[]}];
  unchanged(h,()=>dispose(h,retail,false,0),/予約/);
  h.units=[];h.book.equipment[0][2].used=0.25;
  assert.equal(upkeep(h.book),10000);check(h);
  unchanged(h,()=>dispose(h,retail),/使用/);
  h.book.equipment[0][2].used=0;h.book.equipmentCash.pending.sold=MAX_MONEY;
  unchanged(h,()=>dispose(h,retail),/安全/);
  h.book.equipmentCash.pending.sold=0;
  installYenFacilityCohort(h,retail,"x",2);
  h.units=[{role:3,task:{role:3},facilityAllocationId:"shop",ids:[]}];
  h.book.facilityCohorts=allocateFacilityCohort(h.book.facilityCohorts,"x",{id:"shop",role:3,key:retail},1);
  unchanged(h,()=>disposeYenFacilityCohort(h,"x",2),/未割当/);
  disposeYenFacilityCohort(h,"x",1);check(h);
});
test("同一取得額の個別・集約は全週の償却・残存簿価が一致し途中処分後も最終0",()=>{
  for(const cost of [1,300,1000000000000,500000000000000]){
    const s={...packageFor(retail,false,"JPY"),cost,life:104};
    let lot=[cost,104,s],cohorts=[{...aggregateFacilityPackage(retail,1,false,"JPY"),unitCost:cost,unitValue:cost,id:"x",count:2,remaining:104,usageWeek:1,allocations:[]}];
    for(let week=0;week<104;week++){
      const charge=facilityDepreciation(lot,"JPY"),next=depreciateFacilityCohorts(cohorts,"JPY");
      assert.equal(next.depreciation,charge*2);
      lot=[lot[0]-charge,lot[1]-1,s];cohorts=next.cohorts;
      assert.equal(cohorts[0].unitValue,lot[0]);
      if(week===40){
        const a=fixture(0,lot[0]*2),b=fixture(0,lot[0]*2);
        a.book.equipment=[[lot[0],lot[1],{...s}],[lot[0],lot[1],{...s}]];
        b.book.equipment=[];b.book.facilityCohorts=cohorts;
        dispose(a,retail);disposeYenFacilityCohort(b,"x",1);
        assert.deepEqual(a.book.balance,b.book.balance);check(a);check(b);
      }
    }
    assert.equal(lot[0],0);assert.equal(cohorts[0].unitValue,0);
  }
});
test("簿価不一致・単位不一致・旧移行入口は事前拒否",()=>{
  const g=fixture();install(g,retail);g.book.equipment[0][0]--;
  unchanged(g,()=>dispose(g,retail),/簿価|償却/);
  g.book.equipment[0][0]++;
  unchanged(g,()=>fitOpening(g,true),/未接続/);
  unchanged(g,()=>migrateFacilityFees(g.book),/未接続/);
  delete g.moneyUnit;
  unchanged(g,()=>install(g,retail),/円会計/);
});

test("処分の2つ目の仕訳のoverflowでも最初の入金・設備CF・現物を変更しない",()=>{
  const g=fixture(0,300);
  g.book.equipment=[[300,104,{...packageFor(retail,false,"JPY"),cost:300}]];
  g.book.delta[A.Disposal]=MAX_MONEY;
  g.book.delta[A.Capital]=-MAX_MONEY;
  unchanged(g,()=>dispose(g,retail),/安全/);
});
