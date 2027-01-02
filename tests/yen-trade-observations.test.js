import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook } from "../src/engine/accounting.ts";
import { transactJPY } from "../src/engine/yenTransactions.ts";
import { prepareYenTradeObservations } from "../src/engine/yenTradeObservations.ts";
import { beginOrgWeek, finishOrgWeek, prepareOrgYenTrade } from "../src/engine/orgManagement.ts";
import { beginProductProfitWeek, finishProductProfitWeek, recordProfitSale } from "../src/engine/productProfitCapture.ts";
import { stockSlices } from "../src/engine/inventoryLots.ts";
import { MAX_MONEY } from "../src/engine/money.ts";

const party=(companyId,cash,qty=0,value=0)=>{
  const item={name:"品目",price:300,q:60,qty,book:value};
  const unit={name:"取引",role:2,ids:[]};
  const state={moneyUnit:"JPY",book:openBook(cash,0,value,0,undefined,"JPY"),cash,debt:0,
    week:1,items:[item],units:[unit],people:[],companies:[{},{}],
    economy:{groups:[{name:"事業",division:false,children:[0],manager:null}]}};
  beginOrgWeek(state,1,[]);
  beginProductProfitWeek(state,1,[],`firm:${companyId}`);
  return {state,item,sku:0,companyId,unit};
};
const finish=p=>{
  const g=p.state;
  finishOrgWeek(g,g.book.delta,1);
  finishProductProfitWeek(g,g.book.delta,1);
  return {org:g.orgWeek,profit:g.productProfit.history.weeks[0]};
};
const line=p=>p.state.book.segments.current.lines["category:品目"];
const context=p=>({sellerUnit:p.unit});
const event=(quantity=1,amount=300,cost=1)=>({
  sellerId:0,sku:0,category:0,channel:"retail",quantity,amount,cost,
  parts:[{quantity,amount,cost}],
});
test("小売の単一円売上イベントから組織/商品採算/セグメントを同時確定",()=>{
  const s=party(0,0,3,5);
  s.item.origins=[
    {company:0,sku:4,qty:1,manufacturer:"firm:0",revision:{quality:60}},
    {company:1,sku:4,qty:1,manufacturer:"firm:1",revision:{quality:60}},
  ];
  const r=transactJPY({seller:s,quantity:3,unitPrice:200,exactSlices:stockSlices(s.item),observations:context(s)});
  assert.equal(r.cost,5);
  assert.equal(s.state.book.delta[A.Sales],-600);
  assert.equal(s.state.book.delta[A.Cost],5);
  assert.equal(line(s).retailOwn,200);assert.equal(line(s).retailPurchased,200);assert.equal(line(s).retailUnknown,200);
  assert.equal(s.state.book.segments.current.pending,600);
  assert.throws(()=>prepareYenTradeObservations(s,undefined,r.event,context(s)),/二重/);
  const {org,profit}=finish(s);
  assert.equal(org.allocated.sales,600);assert.equal(org.allocated.cost,5);
  assert.equal(org.allocated.sold[0],3);assert.equal(org.unallocated.sales,0);
  const flow=Object.values(profit.flows)[0];
  assert.equal(flow.retailQty,3);assert.equal(flow.retailSales,600);assert.equal(flow.retailCost,5);
  assert.equal(flow.otherSales??0,0);
});

test("卸は売手売上・買手仕入の一度だけ、買手の売上観測を作らない",()=>{
  const s=party(0,0,2,7),b=party(1,1000);
  const r=transactJPY({seller:s,buyer:b,quantity:2,unitPrice:300,credit:true,
    observations:{sellerUnit:s.unit,buyerUnit:b.unit}});
  assert.equal(r.amount,600);assert.equal(line(s).wholesaleUnknown,600);
  assert.equal(b.state.book.segments,undefined);
  const a=finish(s),p=finish(b);
  assert.equal(a.org.allocated.sales,600);assert.equal(a.org.allocated.cost,7);
  assert.equal(p.org.allocated.purchases,600);assert.equal(p.org.allocated.sales,0);
  assert.equal(Object.values(a.profit.flows)[0].wholesaleSales,600);
  assert.equal(Object.keys(p.profit.flows??{}).length,0);
});

test("後段セグメントoverflowで元帳・物理在庫と前段WeakMap観測がすべて不変",()=>{
  const s=party(0,0,1,1);
  s.state.book.segments={current:{quarterFirst:1,weeks:0,sales:0,pending:MAX_MONEY,pendingWeek:1,lines:{}}};
  const before=JSON.stringify(s);
  assert.throws(()=>transactJPY({seller:s,quantity:1,unitPrice:300,observations:context(s)}),/安全/);
  assert.equal(JSON.stringify(s),before);
  const {org,profit}=finish(s);
  assert.equal(org.allocated.sales,0);assert.equal(org.allocated.cost,0);
  assert.equal(Object.keys(profit.flows??{}).length,0);
  assert.equal(s.state.book.segments.current.pending,MAX_MONEY);
});

test("商品採算の既存累計overflowと買手組織累計overflowは他の観測を変更しない",()=>{
  const s=party(0,0,1,1);
  recordProfitSale(s.state,0,"retail",1,MAX_MONEY,1);
  const before=JSON.stringify(s);
  assert.throws(()=>transactJPY({seller:s,quantity:1,unitPrice:300,observations:context(s)}),/金額|整数|安全/);
  assert.equal(JSON.stringify(s),before);
  const a=finish(s);
  assert.equal(a.org.allocated.sales,0);
  assert.equal(Object.values(a.profit.flows)[0].retailSales,MAX_MONEY);
  const x=party(0,0,1,1),y=party(1,1000);
  // The buyer unit's purchase accumulator has reached the safe range.
  const prepared=prepareOrgYenTrade(y.state,y.unit,{purchase:MAX_MONEY});
  prepared.check();prepared.apply();
  const snap=JSON.stringify([x,y]);
  assert.throws(()=>transactJPY({seller:x,buyer:y,quantity:1,unitPrice:1,observations:{sellerUnit:x.unit,buyerUnit:y.unit}}),/安全/);
  assert.equal(JSON.stringify([x,y]),snap);
  const sx=finish(x),sy=finish(y);
  assert.equal(sx.org.allocated.sales,0);assert.equal(sy.org.allocated.purchases,MAX_MONEY);
});

test("観測準備は無変更、同一event/planの再確定と先に別計画を確定したstale計画を拒否",()=>{
  const s=party(0,0,1,1), e=event(), e2=event();
  const before=JSON.stringify(s);
  const mutable=event();
  const changed=prepareYenTradeObservations(s,undefined,mutable,context(s));
  mutable.amount=301;
  assert.throws(()=>changed.commit(),/変更/);
  assert.equal(JSON.stringify(s),before);
  const a=prepareYenTradeObservations(s,undefined,e,context(s));
  const b=prepareYenTradeObservations(s,undefined,e2,context(s));
  assert.equal(JSON.stringify(s),before);
  a.commit();
  const after=JSON.stringify(s);
  assert.throws(()=>a.commit(),/二重/);
  assert.throws(()=>prepareYenTradeObservations(s,undefined,e,context(s)),/二重/);
  assert.throws(()=>b.commit(),/古く/);
  assert.equal(JSON.stringify(s),after);
  assert.equal(line(s).retailUnknown,300);
});

test("原価・数量・売上・経路・由来の不整合は準備前に拒否",()=>{
  const s=party(0,0,1,1), base=event();
  for(const e of [
    {...base,cost:2}, {...base,quantity:2}, {...base,amount:301},
    {...base,channel:"wholesale"}, {...base,parts:[{quantity:1,amount:300,cost:1,manufacturer:"bad"}]},
    {...base,parts:[{quantity:1,amount:300,cost:-1}]},
  ]){
    const before=JSON.stringify(s);
    assert.throws(()=>prepareYenTradeObservations(s,undefined,e,context(s)));
    assert.equal(JSON.stringify(s),before);
  }
  const {org,profit}=finish(s);
  assert.equal(org.allocated.sales,0);assert.equal(Object.keys(profit.flows??{}).length,0);
});
