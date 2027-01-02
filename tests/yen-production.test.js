import { beginCareerWork, finishCareerWork } from "../src/engine/careerExperience.ts";
import { recordPersonnelReviewWeek } from "../src/engine/personnelReviewEvidence.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook } from "../src/engine/accounting.ts";
import { produceJPY, yenOperatingCost } from "../src/engine/yenProduction.ts";
import { execute } from "../src/engine/operations.ts";
import { operate } from "../src/engine/business.ts";
import { facility } from "../src/engine/facilities.ts";
import { beginOrgWeek, finishOrgWeek } from "../src/engine/orgManagement.ts";
import { beginProductProfitWeek, finishProductProfitWeek, recordProfitMaterial } from "../src/engine/productProfitCapture.ts";
import { MAX_MONEY } from "../src/engine/money.ts";

function fixture({cash=1000,stockA=3,bookA=5,stockB=3,bookB=7,outputQty=1,outputBook=2,group=false}={}) {
  // Input category A can also be supplied by the owned SKU at slot 2. The
  // output recipe requests A twice: the second request must see the draft remainder.
  const inputA={name:"A",price:100,q:60,qty:stockA,book:bookA};
  const inputB={name:"B",price:100,q:80,qty:stockB,book:bookB};
  const skuA={name:"A自社",category:"A",own:true,price:100,q:70,qty:2,book:3};
  const output={name:"製品",price:300,q:80,qty:outputQty,book:outputBook,
    inputs:[{id:0,name:"A",count:1},{id:1,name:"B",count:1},{id:0,name:"A",count:1}]};
  const inventory=bookA+bookB+3+outputBook;
  const book=openBook(cash,0,inventory,100,undefined,"JPY");
  book.equipment[0][2]={key:facility(output),capacity:10,fee:1,cost:100,life:260,used:0};
  const unit={role:1,name:"工場",ids:[],task:{role:1,item:3,label:"生産"}};
  const companies=[{name:"生産社"}],firms=[{book}];
  const state={moneyUnit:"JPY",name:"生産社",week:1,book,cash,debt:0,
    items:[inputA,inputB,skuA,output],people:[],units:[unit],companies,
    economy:{firms,groups:[{name:"事業",division:false,children:[0],manager:null}],profiles:[]}};
  if(group)state.group={basis:{0:{}},sales:0,credit:0};
  beginOrgWeek(state,1,[]);beginProductProfitWeek(state,1,[],"firm:0");
  return {company:{id:0,state,controller:"human",employees:[],output:new Map()},state,unit,output,inputA,skuA};
}
const options=f=>({company:f.company,sku:3,quantity:2,operatingFeePerUnit:1,workmanship:80,unit:f.unit,facilityIndices:[0]});
const sum=row=>row.reduce((s,n)=>s+BigInt(n),0n);
const finish=f=>{const g=f.state;finishOrgWeek(g,g.book.delta,1);finishProductProfitWeek(g,g.book.delta,1);return g.productProfit.history.weeks[0];};
test("実材料複数SKU/同一材料の再使用、端数実簿価と操業費を合計し一度だけ入庫",()=>{
  const f=fixture(),g=f.state, before=g.book.balance[A.Inventory];
  const r=produceJPY(options(f));
  assert.deepEqual(r.consumed.map(x=>[x.sku,x.quantity,x.cost]),[[0,2,3],[1,2,5],[0,1,2],[2,1,2]]);
  assert.equal(r.materialCost,12);assert.equal(r.operating,2);assert.equal(r.total,14);
  assert.equal(g.items[3].book,16);assert.equal(g.items[3].qty,3);
  assert.equal(g.items[0].qty,0);assert.equal(g.items[0].book,0);
  assert.equal(g.items[1].qty,1);assert.equal(g.items[1].book,2);
  assert.equal(g.items[2].qty,1);assert.equal(g.items[2].book,1);
  assert.equal(g.book.balance[A.Inventory],before+2);
  assert.equal(g.items.reduce((n,p)=>n+p.book,0),g.book.balance[A.Inventory]);
  assert.equal(g.book.delta[A.Inventory],2);assert.equal(g.book.delta[A.Cash],-2);assert.equal(g.book.delta[A.Sales],0);
  assert.equal(g.cash,998);assert.equal(g.book.running,2);assert.equal(sum(g.book.balance),0n);assert.equal(sum(g.book.delta),0n);
  assert.equal(g.book.equipment[0][2].used,2);
  assert.equal(g.items[3].weekly.made,2);
  const p=finish(f);
  assert.equal(g.orgWeek.allocated.production[3],2);
  assert.equal(p.flows["item:0"].internalUsedQty,3);
  assert.equal(p.flows["item:0"].internalUsedCost,5);
  assert.equal(p.flows["item:3"].materialInputCost,12);
  assert.equal(p.flows["item:3"].producedQty,2);
  assert.equal(g.book.segments.current.lines["category:A"].consumed,true);
  assert.equal(g.book.segments.current.lines["category:製品"].produced,true);
  assert.equal(g.book.segments.current.pending,0);
});

test("正負内部利益の実払出分を新製品へ移し、全量払出と残余を維持",()=>{
  const f=fixture({group:true}),g=f.state;
  g.items[0].deferred=2;g.items[1].deferred=-3;g.items[2].deferred=1;g.items[3].deferred=4;
  const before=g.items.reduce((n,p)=>n+(p.deferred??0),0);
  const r=produceJPY(options(f));
  assert.equal(g.items[0].deferred,0);assert.equal(g.items[1].deferred,-1);
  assert.equal(g.items[2].deferred,0);
  assert.equal(r.deferred,1);
  assert.equal(g.items[3].deferred,5);
  assert.equal(g.items.reduce((n,p)=>n+(p.deferred??0),0),before);
  assert.equal(g.group.sales,0);assert.equal(g.group.credit,0);
});

test("重複BOM材料不足・部分出庫後の設備不足・資金不足・観測overflowで全状態不変",()=>{
  for(const kind of ["材料","設備","資金","採算","セグメント","在庫"]){
    const f=fixture(),g=f.state;
    if(kind==="材料")g.items[3].inputs.push({id:0,name:"A",count:2});
    if(kind==="設備")g.book.equipment[0][2].used=10;
    if(kind==="資金")g.cash=g.book.balance[A.Cash]=0;
    if(kind==="採算")recordProfitMaterial(g,3,0,1,MAX_MONEY);
    if(kind==="セグメント")g.book.segments={current:{quarterFirst:1,weeks:0,sales:0,pending:1,pendingWeek:2,lines:{}}};
    if(kind==="在庫")g.items[3].book=MAX_MONEY;
    const refs=g.items.slice(),before=JSON.stringify(g);
    assert.throws(()=>produceJPY(options(f)),kind);
    assert.equal(JSON.stringify(g),before,kind);
    assert.ok(g.items.every((p,i)=>p===refs[i]));
    if(kind!=="資金"&&kind!=="在庫"){
      const profit=finish(f);
      assert.equal(g.orgWeek.allocated.production[3]??0,0);
      if(kind!=="採算")assert.equal(Object.keys(profit.flows??{}).length,0);
    }
  }
});

test("数量・価格分類の単位は独立、純材料0投入も円実操業費だけで生産",()=>{
  const f=fixture(),g=f.state;
  g.items[3].inputs=[];
  const r=produceJPY({...options(f),quantity:3,operatingFeePerUnit:300});
  assert.equal(r.total,900);assert.equal(r.materialCost,0);
  assert.equal(g.items[3].book,902);
  assert.equal(yenOperatingCost({name:"部品",component:true,price:199999,q:60}),10000);
  assert.equal(yenOperatingCost({name:"部品",component:true,price:200000,q:60}),20000);
  assert.equal(yenOperatingCost({name:"素材",mat:true,price:300,q:60}),10000);
  for(const quantity of [0,0.5,MAX_MONEY+1]){
    const before=JSON.stringify(g);
    assert.throws(()=>produceJPY({...options(f),quantity}));
    assert.equal(JSON.stringify(g),before);
  }
});

test("生産対象自身の投入・group外内部利益・未完成JPY execute/operateは変更前に拒否",()=>{
  const f=fixture(),g=f.state;
  for(const action of [()=>execute(g,f.unit.task,80),()=>operate(g,1)]){
    const before=JSON.stringify(g);assert.throws(action,/円会計のゲーム実行/);assert.equal(JSON.stringify(g),before);
  }
  g.items[3].inputs.push({id:3,name:"製品",count:1});
  let before=JSON.stringify(g);assert.throws(()=>produceJPY(options(f)),/同じ生産/);assert.equal(JSON.stringify(g),before);
  g.items[3].inputs.pop();g.items[0].deferred=1;
  before=JSON.stringify(g);assert.throws(()=>produceJPY(options(f)),/内部未実現利益/);assert.equal(JSON.stringify(g),before);
});

test("自社製品ロットの実製造者を保存、材料無しの兆円実操業費・中間overflowを厳格検査",()=>{
  const f=fixture({cash:2_000_000_000_000,outputQty:0,outputBook:0}),g=f.state;
  g.items[3].own=true;g.items[3].name="自社製品";g.items[3].category="製品カテゴリ";g.items[3].inputs=[];
  g.items.push({name:"製品カテゴリ",price:300,q:80});
  const before=JSON.stringify(g);
  assert.throws(()=>produceJPY({...options(f),quantity:2,operatingFeePerUnit:MAX_MONEY}),/安全/);
  assert.equal(JSON.stringify(g),before);
  const r=produceJPY({...options(f),quantity:1,operatingFeePerUnit:1_000_000_000_000});
  assert.equal(r.total,1_000_000_000_000);assert.equal(g.items[3].book,1_000_000_000_000);
  assert.equal(g.items[3].batches[0].manufacturer,"firm:0");
  assert.equal(g.items[3].batches[0].qty,1);assert.equal(sum(g.book.balance),0n);
});

const crew=f=>{
  f.unit.ids=[0];f.company.employees=[0];
  f.state.people=[{salary:0}];f.state.economy.profiles.push({career:[],diligence:60,growth:60});
  beginCareerWork(f.state);
  return f;
};
const run=(f,planned=2,callback=undefined,manufacturer="firm:0")=>
  execute(f.state,f.unit.task,80,f.unit.ids,planned,[0],callback,manufacturer,{company:f.company,unit:f.unit});
test("実execute円生産を計画/能力/品質・人材観測に接続し、担当実績を二重に記録しない",()=>{
  const f=crew(fixture({cash:100000})),g=f.state;
  assert.equal(run(f,2),"2 個 生産");
  assert.equal(g.book.delta[A.Cash],-20000);assert.equal(g.items[3].book,20014);
  assert.equal(f.unit.milestoneMetric.current.weeks,1);
  assert.equal(f.unit.milestoneMetric.current.quantity,2);
  assert.equal(f.unit.milestoneMetric.current.weighted,150);
  finishCareerWork(g);recordPersonnelReviewWeek(g,0,1);
  assert.equal(g.economy.profiles[0].productExperience[1]["製品"],1);
  assert.equal(g.economy.profiles[0].reviews[0].counts.met,1);
  const p=finish(f);
  assert.equal(g.orgWeek.allocated.production[3],2);
  assert.equal(p.flows["item:3"].producedQty,2);
  assert.equal(p.flows["item:3"].materialInputCost,12);
});
test("重複BOMの計画上限は共通source残量から正しく縮小、正常な不足statusで状態未変更",()=>{
  const f=crew(fixture({cash:100000}));
  assert.equal(run(f,3),"2 個 生産");
  for(const kind of ["材料","資金","設備","休止","在庫"]){
    const q=crew(fixture({cash:kind==="資金"?1000:100000})),g=q.state;
    if(kind==="材料")g.items[3].inputs.push({id:0,name:"A",count:99});
    if(kind==="設備")g.book.equipment[0][2].used=10;
    if(kind==="休止")q.unit.task.target=0;
    if(kind==="在庫")q.unit.task.stock=1;
    const before=JSON.stringify(g);
    const status=kind==="休止"||kind==="在庫"
      ? execute(g,q.unit.task,80,q.unit.ids,undefined,[0],undefined,"firm:0",{company:q.company,unit:q.unit})
      : run(q,2);
    assert.equal(status,kind==="材料"?"不足：A":kind==="資金"?"操業資金不足":kind==="設備"?"生産設備不足":kind==="休止"?"計画休止":"在庫充足");
    assert.equal(JSON.stringify(g),before);
    finishCareerWork(g);assert.equal(g.economy.profiles[0].productExperience,undefined);
    assert.equal(q.unit.milestoneMetric,undefined);
  }
});
test("実生産の任意callback・偽製造者・未接続役割・人材品質累計overflowは全状態不変",()=>{
  const f=crew(fixture({cash:100000})),g=f.state;
  let called=false;
  for(const action of [
    ()=>run(f,2,()=>{called=true}),
    ()=>run(f,2,undefined,"firm:99"),
    ()=>execute(g,{role:0,item:3,label:"開発"},80,f.unit.ids,2,[0],undefined,"firm:0",{company:f.company,unit:f.unit}),
  ]){
    const before=JSON.stringify(g);assert.throws(action);assert.equal(JSON.stringify(g),before);
  }
  assert.equal(called,false);
  f.unit.milestoneMetric={key:JSON.stringify(["production",g.name,f.unit.name,g.items[3].name,null,"0"]),week:0,
    current:{weeks:1,quantity:MAX_MONEY,weighted:1}};
  const before=JSON.stringify(g);
  assert.throws(()=>run(f,2),/生産品質実績の累計/);
  assert.equal(JSON.stringify(g),before);
  finishCareerWork(g);assert.equal(g.economy.profiles[0].productExperience,undefined);
  const p=finish(f);assert.equal(g.orgWeek.allocated.production[3]??0,0);assert.equal(Object.keys(p.flows??{}).length,0);
});

import {facilityUnitCapacity,beginFacilityCohortWeek,releaseFacilityCohort} from "../src/engine/facilityCohorts.ts";
test("円集計生産で5個/ptの実設備を1個ずつ消費し、端数と同週使用量を維持",()=>{
  const f=fixture({cash:100000}),g=f.state,b=g.book;
  g.economyScale="expanded-v1";f.output.name="シャンプー";f.output.inputs=[];
  f.unit.facilityAllocationId="line";b.equipment=[];
  const key=facility(f.output),target={role:1,key,id:"line"};
  b.facilityCohorts=[{id:"batch",kind:"production",key,capacity:10,life:260,remaining:260,count:1,unitValue:100,
    unitCost:100,unitFee:1,usageWeek:1,acquiredWeek:1,allocations:[{unitId:"line",count:1,used:9}]}];
  const one={...options(f),quantity:1,facilityIndices:undefined};
  assert.throws(()=>produceJPY({...one,facilityIndices:[0]}),/二重/);
  for(let i=1;i<=5;i++){
    produceJPY(one);
    assert.equal(facilityUnitCapacity(b.facilityCohorts,target).used,9+i/5);
    if(i===1){
      const restored=JSON.parse(JSON.stringify(b.facilityCohorts));
      assert.equal(restored[0].allocations[0].usedRemainder,24);
      assert.throws(()=>releaseFacilityCohort(restored,"batch","line",1),/使用/);
    }
  }
  const before=JSON.stringify(g);
  assert.throws(()=>produceJPY(one),/残容量/);assert.equal(JSON.stringify(g),before);
  assert.equal(g.items[3].qty,6);assert.equal(b.balance[A.Inventory],22);
  assert.equal(facilityUnitCapacity(beginFacilityCohortWeek(b.facilityCohorts,1),target).remaining,0);
  assert.equal(facilityUnitCapacity(beginFacilityCohortWeek(b.facilityCohorts,2),target).remaining,10);
});

import {fieldSupport} from "../src/engine/yenFieldCapacity.ts";
import {loadFor} from "../src/engine/facilities.ts";
test("円現場は同数の専門職と現場を分ける方が一極集中より稼働、管理外の増員では品質不変",()=>{
  for(const role of [1,3]){
    const f=fixture(),g=f.state;
    g.economyScale="expanded-v1";
    g.economy.profiles=[{management:100},{management:100}];
    g.people=[{skills:[0,60,0,60]},{skills:[0,60,0,60]}];
    const unit=(ids,count)=>({role,ids,task:role===1?{role,item:3}:{role,list:[3]},
      fieldStaff:{count,target:count,weeklyWage:300,experience:0,itemExperience:{},mastery:{}}});
    const one=unit([0,1],40),a=unit([0],20),b=unit([1],20);
    g.units=[one];g.economy.groups=[];
    assert.equal(fieldSupport(g,one).supported,28);
    const cap=loadFor(g,one);
    one.fieldStaff.count=one.fieldStaff.target=100000;
    assert.equal(loadFor(g,one),cap);
    g.units=[a,b];assert.ok(loadFor(g,a)+loadFor(g,b)>cap);
    assert.equal(fieldSupport(g,a,{spanAtFullAbility:10,pointsPerWorker:1.5}).points,15);
  }
  const make=count=>{
    const f=crew(fixture({cash:1000000})),g=f.state;
    g.economyScale="expanded-v1";g.people[0].skills=[0,60];g.economy.profiles[0].management=50;
    f.unit.fieldStaff={count,target:count,weeklyWage:1,experience:0,itemExperience:{},mastery:{}};
    run(f,2);return g.items[3].quality;
  };
  assert.ok(Number.isFinite(make(10)));assert.equal(make(10),make(1000));
});
