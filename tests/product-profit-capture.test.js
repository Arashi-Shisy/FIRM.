import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, restore } from "../src/engine/index.ts";
import { A,earnings } from "../src/engine/accounting.ts";
import { itemTarget,projectTarget,contributionProfit } from "../src/engine/productProfit.ts";
import { beginProductProfitWeek,recordProjectResearch,recordProductAdvertisement,
 recordProfitMaintenance,finishProfitProject,finishProductProfitWeek } from "../src/engine/productProfitCapture.ts";
const empty=()=>Array(A.Count).fill(0);
const g0=()=>world("採算観測",42,"profit-capture",{companies:20});
test("品目担当給与、複数取引品目、広告と売上原価の配賦は実元帳と一致",()=>{
 const g=g0();g.people[0].salary=5;g.people[1].salary=9;g.people[2].salary=7;
 g.units=[{name:"生産",role:1,ids:[0],task:{role:1,item:0,label:"生産"}},
 {name:"営業",role:2,ids:[1],task:{role:2,item:0,company:0,buy:false,count:5,label:"営業",more:[{role:2,item:1,company:1,buy:false,count:100,label:"営業"}]}}];
 beginProductProfitWeek(g,53,[0,1,2],"home");
 g.items[0].weekly={sold:5,revenue:100,cost:60};
 recordProductAdvertisement(g,0,5);recordProfitMaintenance(g,3);
 const row=empty();row[A.Sales]=-100;row[A.Cost]=60;row[A.Wages]=21;row[A.Ads]=5;row[A.Admin]=3;
 finishProductProfitWeek(g,row,53);
 const w=g.productProfit.history.weeks[0];
 assert.equal(w.entries[itemTarget(0)].sales,100);assert.equal(w.entries[itemTarget(0)].cost,60);
 assert.equal(w.entries[itemTarget(0)].wages,10);assert.equal(w.entries[itemTarget(1)].wages,4);
 assert.equal(w.common.wages,7);assert.equal(w.entries[itemTarget(0)].ads,5);assert.equal(w.common.maintenance,3);
 assert.equal(Object.values(w.entries).reduce((n,a)=>n+contributionProfit(a),0)+contributionProfit(w.common),earnings(row).operating);
 assert.equal(w.discrepancies,undefined);
});
test("開発中の実投入から完成SKUへ移管し、以前の費用を補完しない",()=>{
 const g=g0();g.people[0].salary=5;
 const t={role:0,item:1,name:"新製品",label:"開発",progress:35,project:{cost:100}};
 g.units=[{role:0,name:"開発",ids:[0],task:t}];
 const row=empty();row[A.Wages]=5;row[A.Research]=10;
 beginProductProfitWeek(g,53,[0],"home");recordProjectResearch(g,t,10);
 finishProductProfitWeek(g,row,53);
 assert.equal(g.productProfit.history.total.entries[projectTarget(t.profitProject.id)].research,10);
 assert.equal(g.productProfit.projects[t.profitProject.id].priorWork,true);
 beginProductProfitWeek(g,54,[0],"home");recordProjectResearch(g,t,10);
 const sku=g.items.length;g.items.push({...g.items[1],own:true,name:"新製品",qty:0});
 finishProfitProject(g,t,sku);t.done=true;finishProductProfitWeek(g,row,54);
 const total=g.productProfit.history.total;
 assert.equal(total.entries[projectTarget(t.profitProject.id)],undefined);
 assert.equal(total.entries[itemTarget(sku)].research,20);assert.equal(total.entries[itemTarget(sku)].wages,10);
 assert.equal(g.productProfit.projects[t.profitProject.id].status,"complete");
});
test("中止案件や別企業への移管で過去費用を消さず、案件IDの衝突を防ぐ",()=>{
 const g=g0();g.people[0].salary=5;
 const t={role:0,item:1,name:"試作",label:"開発"};g.units=[{role:0,name:"開発",ids:[0],task:t}];
 const row=empty();row[A.Wages]=5;
 beginProductProfitWeek(g,53,[0],"home");finishProductProfitWeek(g,row,53);
 const id=t.profitProject.id;g.units=[];beginProductProfitWeek(g,54,[0],"home");finishProductProfitWeek(g,row,54);
 assert.equal(g.productProfit.projects[id].status,"closed");
 assert.equal(g.productProfit.history.total.entries[projectTarget(id)].wages,5);
 const sub=g0();sub.units=[{role:0,name:"開発",ids:[0],task:{...t}}];sub.people[0].salary=5;
 beginProductProfitWeek(sub,54,[0],"firm:0");finishProductProfitWeek(sub,row,54);
 assert.equal(sub.units[0].task.profitProject.owner,"firm:0");
 assert.equal(g.productProfit.projects[id].status,"closed");
});
test("週送りで自社の実元帳を観測し、非直接経営NPCに記録しない",()=>{
 const g=g0();const start=g.week;assert.equal(g.productProfit,undefined);advance(g);
 const w=g.productProfit.history.weeks.at(-1);
 assert.equal(w.week,start);assert.equal(g.productProfit.history.since,start);
 assert.equal(contributionProfit(w.company),earnings(g.book.weeks.at(-1)).operating);
 assert.equal(w.discrepancies,undefined);
 assert.ok(g.economy.firms.every(f=>!f.business.productProfit));
 assert.deepEqual(restore(JSON.parse(JSON.stringify(g))).productProfit,g.productProfit);
});
