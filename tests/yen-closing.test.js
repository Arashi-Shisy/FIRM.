import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, closeBook, windDown } from "../src/engine/accounting.ts";
import { aggregateFacilityPackage } from "../src/engine/facilityCohorts.ts";
import { packageFor, retail } from "../src/engine/facilities.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
import { yenEarnings } from "../src/engine/yenClosing.ts";
const make=(cash=1000,plant=0)=>openBook(cash,0,0,plant,undefined,"JPY");
const balanced=b=>{for(const row of [b.balance,b.delta,...b.weeks.map(r=>r.slice(0,A.Count)),...b.quarters.map(r=>r.slice(0,A.Count))])assert.equal(row.reduce((n,v)=>n+BigInt(v),0n),0n)};
const unchanged=(b,f,p)=>{const snapshot=JSON.stringify(b), equipment=b.equipment, rows=b.weeks, delta=b.delta;assert.throws(f,p);assert.equal(JSON.stringify(b),snapshot);assert.equal(b.equipment,equipment);assert.equal(b.weeks,rows);assert.equal(b.delta,delta);};
const sale=(b,n,week)=>{post(b,A.Cash,A.Sales,n);const p=b.segments??={};const q= p.current??={quarterFirst:Math.floor((week-1)/13)*13+1,weeks:0,sales:0,pending:0,lines:{}};q.pending+=n;q.pendingWeek=week;(q.lines.x??={category:"x",field:"x"}).retailOwn=(q.lines.x.retailOwn??0)+n;};
test("整数円の損益、現行20%税、Retained・週/四半期締めと二重締め防止",()=>{
  const b=make();sale(b,301,1);post(b,A.Wages,A.Cash,1);
  const result=closeBook(b,1);assert.deepEqual(result,{sales:301,gross:301,operating:300,ordinary:300,net:240});
  assert.equal(b.balance[A.Cash],1240);assert.equal(b.balance[A.Retained],-240);
  assert.equal(b.weeks[0][A.Tax],60);assert.equal(b.weeks[0][A.Sales],-301);
  assert.equal(b.weeks[0][A.Wages],1);assert.ok(b.delta.every(v=>v===0));
  unchanged(b,()=>closeBook(b,1),/決算済み/);
  sale(b,1,2);const next=closeBook(b,2);
  assert.equal(next.net,1);assert.equal(b.weeks[1][A.Tax],0);
  assert.equal(b.quarters[0][A.Sales],-302);assert.equal(b.quarters[0][A.Count+1],2);
  balanced(b);
});
test("個別と集約実簿価の円償却、設備CFとsegmentの13週実測封印",()=>{
  const b=make(1000,600),s={...packageFor(retail,false,"JPY"),cost:300,life:104};
  b.equipment=[[300,104,s]];
  b.facilityCohorts=[{...aggregateFacilityPackage(retail,1,false,"JPY"),unitCost:300,unitValue:300,
    id:"batch",count:1,remaining:104,usageWeek:1,allocations:[]}];
  for(let week=1;week<=13;week++){
    sale(b,300,week);
    const result=closeBook(b,week);
    assert.equal(b.equipment[0][0],b.facilityCohorts[0].unitValue);
    assert.equal(b.balance[A.Plant],2*b.equipment[0][0]);assert.ok(result.net>0);balanced(b);
  }
  assert.equal(b.segments.sealed.sales,3900);assert.equal(b.segments.sealed.weeks,13);
  assert.equal(b.equipmentCash.sealed.weeks,13);assert.equal(b.equipmentCash.sealed.incomplete,undefined);
  assert.equal(b.equipmentCash.sealed.acquired,0);assert.equal(b.equipmentCash.sealed.sold,0);
  assert.equal(b.quarters.length,1);assert.equal(b.quarters[0][A.Depreciation],600-b.balance[A.Plant]);
});
test("負残高は給与を消さず未払へ、倒産後は掛回収だけ・税/償却なし",()=>{
  const b=make(10,300);post(b,A.Wages,A.Cash,301);post(b,A.Receivable,A.Sales,1);
  const r=closeBook(b,1);assert.equal(b.failed,1);assert.equal(b.balance[A.Cash],0);
  assert.equal(b.balance[A.Unpaid],-291);assert.equal(b.weeks[0][A.Wages],301);
  assert.equal(b.weeks[0][A.Tax],0);assert.ok(r.net<0);const plant=b.balance[A.Plant];
  unchanged(b,()=>closeBook(b,2),/倒産/);windDown(b,2);
  assert.equal(b.balance[A.Receivable],0);assert.equal(b.balance[A.Cash],1);
  assert.equal(b.balance[A.Plant],plant);assert.equal(b.weeks[1][A.Tax],0);assert.equal(b.weeks[1][A.Depreciation],0);
  const before=JSON.stringify(b);windDown(b,2);assert.equal(JSON.stringify(b),before);
  post(b,A.Cash,A.Income,1);unchanged(b,()=>windDown(b,2),/決算済み/);balanced(b);
});
test("四半期設備CF・segment・仕訳・history加算overflowは全状態不変",()=>{
  const b=make(1000);sale(b,1,1);closeBook(b,1);
  b.equipmentCash.current.acquired=MAX_MONEY;
  post(b,A.Plant,A.Cash,1);b.equipment.push([1,260]);
  unchanged(b,()=>closeBook(b,2),/安全/);
  b.equipmentCash.current.acquired=0;
  sale(b,1,2);b.segments.current.sales=MAX_MONEY;
  unchanged(b,()=>closeBook(b,2),/安全/);
  b.segments.current.sales=1;
  b.quarters[0][A.Sales]=-MAX_MONEY;b.quarters[0][A.Cash]=MAX_MONEY;
  for(let i=1;i<A.Count;i++)if(i!==A.Sales)b.quarters[0][i]=0;
  unchanged(b,()=>closeBook(b,2),/安全/);
});
test("未観測・不一致の売上/設備CFを正しい観測に見せない",()=>{
  const b=make();
  post(b,A.Cash,A.Sales,3);
  b.equipmentCash.pending.complete=false;
  closeBook(b,13);
  assert.equal(b.segments.sealed.invalid,true);assert.equal(b.equipmentCash.sealed.incomplete,true);
  assert.equal(b.segments.sealed.sales,3);balanced(b);
});
test("兆円級の正確なPLと税、既存残高の検査",()=>{
  const b=make(0);sale(b,500000000000003,1);const r=closeBook(b,1);
  assert.equal(r.net,400000000000003);assert.equal(b.weeks[0][A.Tax],100000000000000);
  assert.deepEqual(yenEarnings(b.weeks[0]),r);
  b.balance[A.Inventory]=-1;b.balance[A.Capital]=1;
  unchanged(b,()=>closeBook(b,2),/在庫|貸借/); 
});
