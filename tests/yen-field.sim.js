// Controlled experiment. Equal payroll, workers, equipment and demand on both sides.
import assert from "node:assert/strict";
import { A,openBook } from "../src/engine/accounting.ts";
import { facility,retail } from "../src/engine/facilities.ts";
import { installYenFacilityCohort } from "../src/engine/yenEquipment.ts";
import { allocateFacilityCohort } from "../src/engine/facilityCohorts.ts";
import { createFieldLaborPool,emptyFieldCohort } from "../src/engine/fieldStaff.ts";
import { advanceYenSettlementWeek } from "../src/engine/yenSettlementWeek.ts";
import { encodeYenCheckpoint,decodeYenCheckpoint } from "../src/storage/yenCheckpoint.ts";

function start(split){
  const p={name:"スマートフォン",price:120000,q:70,qty:0,book:0,inputs:[]};
  const book=openBook(10000000,0,0,0,undefined,"JPY"),people=[],profiles=[],units=[];
  const stock={moneyUnit:"JPY",price:1000,lot:1,issued:10000,treasury:0,founder:10000,founderCash:0,funds:[],holders:{},listed:false,bars:[],events:[],payouts:[]};
  const g={id:"test",name:"比較",week:1,industrial:true,worldSize:500,brand:50,history:[],moneyUnit:"JPY",economyScale:"expanded-v1",
    book,cash:10000000,debt:0,seed:42,items:[p],people,companies:[],units,
    fieldStaffPool:createFieldLaborPool({1:emptyFieldCohort(),3:emptyFieldCohort()}),
    economy:{investors:[],exchange:[stock],firms:[],profiles,groups:[],contracts:[],trades:[],markets:[],wage:60000,bank:0,rate:1,
      capitalSeed:42,prices:[100],demand:100}};
  for(const role of [1,3]){
    const key=role===1?facility(p):retail;
    const batch=installYenFacilityCohort(g,key,"batch"+role,2,true);
    g.fieldStaffPool[role].population=20;
    for(let i=0;i<(split?2:1);i++){
      const name="unit"+role+i,ids=[];
      for(let k=0;k<(split?1:2);k++){
        ids.push(people.length);
        people.push({name:name+k,hired:true,unit:name,salary:60000,skills:[0,70,0,70]});
        profiles.push({job:role,preference:role,management:50,diligence:60,growth:60,career:[],assignments:[],employer:null});
      }
      const count=split?10:20;
      units.push({role,name,ids,facilityAllocationId:name,
        fieldStaff:{...emptyFieldCohort(),count,target:count,weeklyWage:40000},
        task:role===1?{role,item:0,label:"生産",stock:100}:{role,label:"店頭",name,list:[0],rate:100}});
      book.facilityCohorts=allocateFacilityCohort(book.facilityCohorts,batch,{id:name,key,role},split?1:2);
    }
  }
  return g;
}
const weeks=Number(process.argv[2]??260);
async function run(split){
  let g=start(split),sold=0,wages=0,sales=0;
  for(let w=1;w<=weeks;w++){
    g=advanceYenSettlementWeek(g);
    const row=g.book.weeks.at(-1);
    sold+=g.items[0].weekly?.sold??0;
    wages+=row[A.Wages];sales-=row[A.Sales];
    assert.equal(g.book.failed,undefined);
    if(w===1||w%52===0)console.log(JSON.stringify({split,w,sold,sales,wages,cash:g.cash,plant:g.book.balance[A.Plant],stock:g.items[0].qty}));
  }
  const restored=await decodeYenCheckpoint(await encodeYenCheckpoint(g));
  assert.equal(JSON.stringify(advanceYenSettlementWeek(restored)),JSON.stringify(advanceYenSettlementWeek(g)));
  return {sold,wages};
}
const a=await run(false),b=await run(true);
assert.equal(a.wages,b.wages);
assert.ok(b.sold>a.sold);
