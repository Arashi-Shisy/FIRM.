import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/index.ts";
import { A,playerBook,facilityDepreciation } from "../src/engine/accounting.ts";
import { facility,packageFor } from "../src/engine/facilities.ts";
import { itemTarget,allocateProfitCost } from "../src/engine/productProfit.ts";
import { beginProductProfitWeek,recordProfitMaintenance,allocateProfitFacilities,finishProductProfitWeek } from "../src/engine/productProfitCapture.ts";
const g0=()=>world("設備配賦",42,"profit-facility",{companies:20});
test("配賦に未使用容量を含め、整数端数も全額整合",()=>{
 const a=itemTarget(1),b=itemTarget(2);
 assert.deepEqual(allocateProfitCost(5,[{target:a,weight:2},{target:b,weight:2}],6),{entries:{[a]:1,[b]:1},common:3});
});
test("専用設備は未操業時も製品負担、共有設備の空き容量は共通",()=>{
 const g=g0();g.book??=playerBook(g);const id=0,key=facility(g.items[id]),spec=packageFor(key);
 const lot=[spec.cost,spec.life,{...spec}];const second=[spec.cost,spec.life,{...spec}];
 g.book.equipment=[lot,second];const dedicated={name:"専用",role:1,ids:[],facilityLine:"small",task:{role:1,item:id,label:"製造"}};
 const shared={name:"共用",role:1,ids:[0],task:{role:1,item:id,label:"製造"}};
 g.people[0].salary=2;g.units=[dedicated,shared];const row=Array(A.Count).fill(0);
 row[A.Wages]=2;row[A.Admin]=spec.fee*2;row[A.Depreciation]=facilityDepreciation(lot)+facilityDepreciation(second);
 beginProductProfitWeek(g,53,[0],"home");recordProfitMaintenance(g,spec.fee*2);
 allocateProfitFacilities(g,{facilities:{assigned:new Map([[dedicated,[0]]]),shared:[1]},points:new Map([[shared,0]]),shops:new Map()});
 finishProductProfitWeek(g,row,53);const w=g.productProfit.history.weeks[0];
 assert.equal(w.entries[itemTarget(id)].maintenance,spec.fee);
 assert.equal(w.entries[itemTarget(id)].depreciation,facilityDepreciation(lot));
 assert.equal(w.common.maintenance,spec.fee);
 assert.equal(w.common.depreciation,facilityDepreciation(second));
 assert.equal(w.discrepancies,undefined);
});
