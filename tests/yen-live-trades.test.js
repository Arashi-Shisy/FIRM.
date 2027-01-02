import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook } from "../src/engine/accounting.ts";
import { transfer } from "../src/engine/business.ts";
import { clearMarkets, settleYenRetail } from "../src/engine/exchange.ts";
import { stockSlices } from "../src/engine/inventoryLots.ts";
import { retail } from "../src/engine/facilities.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
import { beginOrgWeek, finishOrgWeek } from "../src/engine/orgManagement.ts";
import { beginProductProfitWeek, finishProductProfitWeek } from "../src/engine/productProfitCapture.ts";

function fixture(qty=3,value=5,buyerCash=1000,store=false) {
  const catalog={name:"スマートフォン",price:300,q:60};
  const item={...catalog,qty,book:value,origins:[{company:0,sku:1,qty,manufacturer:"firm:0",revision:{quality:60}}]};
  const companies=[{name:"売手"},{name:"買手"},{name:"他社"}], trades=[], profiles=[];
  const sellerBook=openBook(0,0,value,store?100:0,undefined,"JPY"), buyerBook=openBook(buyerCash,0,0,0,undefined,"JPY"),
    otherBook=openBook(1,0,0,0,undefined,"JPY");
  if(store) sellerBook.equipment[0][2]={key:retail,capacity:10,fee:1,cost:100,life:260,used:0};
  const firms=[{book:sellerBook},{book:buyerBook},{book:otherBook}];
  const make=(id,book,items,units)=>{
    const state={moneyUnit:"JPY",name:companies[id].name,week:1,book,cash:book.balance[A.Cash],debt:0,items,units,
      companies,people:[],economy:{firms,trades,profiles,groups:[{name:"事業",division:false,children:units.map((_,i)=>i),manager:null}]}};
    beginOrgWeek(state,1,[]);beginProductProfitWeek(state,1,[],`firm:${id}`);
    return {id,state,controller:"policy",employees:[],output:new Map()};
  };
  const unit=(role)=>({role,name:"取引",ids:[],...(role===3?{retailSales:{week:1,store:"店",items:{0:{qty:0,amount:0}}}}:{})});
  return {catalog,item,trades,seller:make(0,sellerBook,[item],store?[unit(3),unit(3)]:[unit(2)]),
    buyer:make(1,buyerBook,[catalog],[unit(6)]),other:make(2,otherBook,[catalog],[])};
}
function finish(c){
  const g=c.state;finishOrgWeek(g,g.book.delta,g.week);finishProductProfitWeek(g,g.book.delta,g.week);
  return g;
}
const sum=row=>row.reduce((s,n)=>s+BigInt(n),0n);

test("実卸売は買手のみ共有catalogueを私有化し、売手/買手/履歴/観測を同額で確定",()=>{
  const {seller,buyer,other,catalog,item,trades}=fixture();
  const before=JSON.stringify(catalog), oldLot=item.origins[0];
  const su=seller.state.units[0],bu=buyer.state.units[0];
  assert.equal(transfer(seller,buyer,0,2,300,true,su,bu),true);
  assert.equal(other.state.items[0],catalog);
  assert.notEqual(buyer.state.items[0],catalog);
  assert.equal(JSON.stringify(catalog),before);
  assert.equal(buyer.state.items[0].book,600);assert.equal(buyer.state.items[0].qty,2);
  assert.equal(buyer.state.items[0].supplier,0);
  assert.equal(buyer.state.items[0].origins[0].manufacturer,"firm:0");
  assert.equal(item.origins[0],oldLot);assert.equal(oldLot.qty,1);
  assert.equal(seller.state.book.balance[A.Receivable],600);
  assert.equal(buyer.state.book.balance[A.Payable],-600);
  assert.equal(sum(seller.state.book.balance),0n);assert.equal(sum(buyer.state.book.balance),0n);
  assert.equal(trades.length,1);assert.equal(trades[0].amount,600);
  assert.equal(buyer.activity.get(0).bought,2);
  const s=finish(seller),b=finish(buyer);
  assert.equal(s.orgWeek.allocated.sales,600);assert.equal(b.orgWeek.allocated.purchases,600);
  assert.equal(s.book.segments.current.pending,600);assert.equal(b.book.segments,undefined);
});

test("実卸売の資金不足・買手帳簿overflow・異なる法人ID/所属・group参照不一致は全状態不変",()=>{
  const f=fixture(3,5,299),{seller,buyer,other,catalog,trades}=f;
  const su=seller.state.units[0],bu=buyer.state.units[0];
  const snapshot=()=>JSON.stringify([seller,buyer,other,trades]);
  let before=snapshot();
  assert.equal(transfer(seller,buyer,0,1,300,false,su,bu),false);
  assert.equal(snapshot(),before);assert.equal(buyer.state.items[0],catalog);
  buyer.state.book.balance[A.Cash]=1000;buyer.state.book.balance[A.Capital]=-1000;buyer.state.cash=1000;
  buyer.state.book.delta[A.Inventory]=MAX_MONEY;buyer.state.book.delta[A.Sales]=-MAX_MONEY;
  before=snapshot();
  assert.throws(()=>transfer(seller,buyer,0,1,300,false,su,bu),/安全/);
  assert.equal(snapshot(),before);assert.equal(buyer.state.items[0],catalog);
  buyer.state.book.delta.fill(0);
  const wrong={...buyer,id:2};
  before=snapshot();
  assert.throws(()=>transfer(seller,wrong,0,1,300,false,su,bu),/所属/);
  assert.equal(snapshot(),before);
  seller.state.group={};before=snapshot();
  assert.throws(()=>transfer(seller,buyer,0,1,300,false,su,bu),/グループ/);
  assert.equal(snapshot(),before);assert.equal(buyer.state.items[0],catalog);
  delete seller.state.group;
  const sg=finish(seller),bg=finish(buyer);
  assert.equal(sg.orgWeek.allocated.sales,0);assert.equal(bg.orgWeek.allocated.purchases,0);
});

test("実店頭2件の予約は同一原本lotの残数を共有し、店舗/市場/設備/組織/元帳と同額",()=>{
  const {seller,item}=fixture(3,5,1000,true);
  const [first,second]=seller.state.units, original=item.origins[0];
  const [part]=stockSlices(item), revenues=new Map([[first,0],[second,0]]), market={sold:0,amount:0};
  settleYenRetail(seller,first,0,1,300,[{...part,qty:1}],revenues,market,[0]);
  assert.equal(item.origins[0],original);assert.equal(original.qty,2);
  settleYenRetail(seller,second,0,2,300,[{...part,qty:2}],revenues,market,[0]);
  assert.equal(item.qty,0);assert.equal(item.book,0);
  assert.equal(original.qty,0);
  assert.deepEqual(market,{sold:3,amount:900});
  assert.deepEqual(first.retailSales.items[0],{qty:1,amount:300});
  assert.deepEqual(second.retailSales.items[0],{qty:2,amount:600});
  assert.equal(revenues.get(first),300);assert.equal(revenues.get(second),600);
  assert.equal(seller.state.book.equipment[0][2].used,3);
  assert.equal(seller.activity.get(0).retail,3);
  assert.equal(seller.state.book.delta[A.Sales],-900);assert.equal(seller.state.book.delta[A.Cost],5);
  assert.equal(seller.state.book.segments.current.pending,900);
  assert.equal(finish(seller).orgWeek.allocated.sales,900);
});

test("実店頭の市場総額overflow・設備不足・未準備集計は全状態と原本lot参照を維持",()=>{
  const {seller,item}=fixture(3,5,1000,true),[u]=seller.state.units;
  const [part]=stockSlices(item), revenues=new Map([[u,0]]);
  let market={sold:0,amount:MAX_MONEY};
  const snapshot=()=>JSON.stringify([seller,[...revenues],market]);
  let before=snapshot();
  assert.throws(()=>settleYenRetail(seller,u,0,1,300,[{...part,qty:1}],revenues,market,[0]),/安全/);
  assert.equal(snapshot(),before);assert.equal(item.origins[0],part.original);
  market={sold:0,amount:0};
  seller.state.book.equipment[0][2].used=10;before=snapshot();
  assert.throws(()=>settleYenRetail(seller,u,0,1,300,[{...part,qty:1}],revenues,market,[0]),/設備能力/);
  assert.equal(snapshot(),before);
  revenues.delete(u);before=snapshot();
  assert.throws(()=>settleYenRetail(seller,u,0,1,300,[{...part,qty:1}],revenues,market,[0]),/未準備/);
  assert.equal(snapshot(),before);assert.equal(item.origins[0],part.original);
  assert.equal(finish(seller).orgWeek.allocated.sales,0);
});

test("未開通円世界のclearMarketsは実取引以外の市場処理に入る前に拒否",()=>{
  const {seller}=fixture(), before=JSON.stringify(seller.state);
  assert.throws(()=>clearMarkets(seller.state,1,[seller]),/円会計のゲーム実行/);
  assert.equal(JSON.stringify(seller.state),before);
});

const attachGroup=(f,ids=[0,1],sales=0,credit=0)=>{
  const group={basis:Object.fromEntries(ids.map(id=>[id,{}])),sales,credit,loans:[],moves:[],rows:[],income:0,previousMargin:0};
  for(const c of [f.seller,f.buyer,f.other]) c.state.group=group;
  return group;
};
const fundOther=(f,cash=1000)=>{
  const g=f.other.state,b=openBook(cash,0,0,0,undefined,"JPY");
  g.book=b;g.cash=cash;g.economy.firms[f.other.id].book=b;
};
test("円内部取引は法人売上/仕入を相殺せず、正の実未実現利益と端数を外部売却で解消",()=>{
  const f=fixture(),{seller,buyer,other,catalog,trades}=f,g=attachGroup(f);
  fundOther(f);
  seller.state.items[0].deferred=2;
  assert.equal(transfer(seller,buyer,0,2,300,true),true);
  assert.equal(g.sales,600);assert.equal(g.credit,600);
  assert.equal(seller.state.book.balance[A.Receivable],600);
  assert.equal(buyer.state.book.balance[A.Payable],-600);
  assert.equal(seller.state.items[0].book,2);assert.equal(seller.state.items[0].deferred,1);
  assert.equal(buyer.state.items[0].book,600);assert.equal(buyer.state.items[0].deferred,598);
  assert.equal(other.state.items[0],catalog);assert.equal(catalog.deferred,undefined);
  assert.equal(transfer(buyer,other,0,1,400,false),true);
  assert.equal(buyer.state.items[0].book,300);assert.equal(buyer.state.items[0].deferred,299);
  assert.equal(other.state.items[0].book,400);assert.equal(other.state.items[0].deferred,undefined);
  assert.equal(transfer(buyer,other,0,1,400,false),true);
  assert.equal(buyer.state.items[0].qty,0);assert.equal(buyer.state.items[0].book,0);
  assert.equal(buyer.state.items[0].deferred,0);
  assert.equal(other.state.items[0].book,800);assert.equal(other.state.items[0].deferred,undefined);
  assert.equal(g.sales,600);assert.equal(g.credit,600);assert.equal(trades.length,3);
  assert.equal(seller.state.book.delta[A.Sales],-600);assert.equal(buyer.state.book.delta[A.Sales],-800);
  for(const c of [seller,buyer,other])assert.equal(sum(c.state.book.balance),0n);
});

test("負の実未実現利益も同じ整数端数の原則、全量外販で残余0",()=>{
  const f=fixture(2,601),{seller,buyer,other}=f,g=attachGroup(f);fundOther(f);
  seller.state.items[0].deferred=-3;
  assert.equal(transfer(seller,buyer,0,1,100,false),true);
  assert.equal(seller.state.items[0].book,300);assert.equal(seller.state.items[0].deferred,-2);
  assert.equal(buyer.state.items[0].deferred,-202);
  assert.equal(transfer(seller,buyer,0,1,100,false),true);
  assert.equal(seller.state.items[0].deferred,0);
  assert.equal(buyer.state.items[0].book,200);assert.equal(buyer.state.items[0].deferred,-404);
  assert.equal(g.sales,200);assert.equal(g.credit,0);
  assert.equal(transfer(buyer,other,0,2,200,false),true);
  assert.equal(buyer.state.items[0].deferred,0);
  assert.equal(other.state.items[0].deferred,undefined);
  assert.equal(g.sales,200);assert.equal(g.credit,0);
});

test("グループ所属店舗の外販でも実deferredだけ解消し、内部売上/掛残高を増やさない",()=>{
  const f=fixture(3,5,1000,true),{seller,item}=f,g=attachGroup(f,[0,1],100,30);
  item.deferred=4;
  const [u,v]=seller.state.units,[part]=stockSlices(item),market={sold:0,amount:0},revenues=new Map([[u,0],[v,0]]);
  settleYenRetail(seller,u,0,1,300,[{...part,qty:1}],revenues,market,[0]);
  assert.equal(item.deferred,3);
  settleYenRetail(seller,v,0,2,300,[{...part,qty:2}],revenues,market,[0]);
  assert.equal(item.deferred,0);assert.equal(item.book,0);
  assert.equal(g.sales,100);assert.equal(g.credit,30);
  assert.deepEqual(market,{sold:3,amount:900});
  assert.equal(seller.state.book.delta[A.Sales],-900);
});

test("group内部売上overflow/参照不一致/範囲外deferred/買手deferred超過で全状態不変",()=>{
  const f=fixture(),{seller,buyer,other,catalog}=f,g=attachGroup(f,[0,1],MAX_MONEY,MAX_MONEY);
  const su=seller.state.units[0],bu=buyer.state.units[0],snapshot=()=>JSON.stringify([seller,buyer,other]);
  let before=snapshot();
  assert.throws(()=>transfer(seller,buyer,0,1,300,true,su,bu),/安全/);
  assert.equal(snapshot(),before);assert.equal(buyer.state.items[0],catalog);
  g.sales=g.credit=0;buyer.state.group={...g};
  before=snapshot();assert.throws(()=>transfer(seller,buyer,0,1,300,false,su,bu),/参照/);
  assert.equal(snapshot(),before);buyer.state.group=g;
  seller.state.items[0].deferred=2;delete g.basis[0];
  before=snapshot();assert.throws(()=>transfer(seller,buyer,0,1,300,false,su,bu),/グループ外/);
  assert.equal(snapshot(),before);g.basis[0]={};
  buyer.state.items[0]={...catalog,qty:1,book:1,deferred:MAX_MONEY};
  const newBook=openBook(1000,0,1,0,undefined,"JPY");
  buyer.state.book=newBook;buyer.state.economy.firms[1].book=newBook;
  before=snapshot();assert.throws(()=>transfer(seller,buyer,0,1,300,false,su,bu),/安全/);
  assert.equal(snapshot(),before);assert.equal(other.state.items[0],catalog);
  assert.equal(finish(seller).orgWeek.allocated.sales,0);
  assert.equal(finish(buyer).orgWeek.allocated.purchases,0);
});

test("履歴配列上限は取引commit前に拒否、予約原本と共通catalogueも不変",()=>{
  const f=fixture(),{seller,buyer,item,catalog,trades}=f;
  const ref=item.origins[0], before=JSON.stringify(item);
  trades.length=0xffffffff;
  assert.throws(()=>transfer(seller,buyer,0,1,300,false),/履歴.*上限/);
  assert.equal(trades.length,0xffffffff);assert.equal(JSON.stringify(item),before);
  assert.equal(item.origins[0],ref);assert.equal(buyer.state.items[0],catalog);
  assert.equal(seller.state.book.delta[A.Sales],0);assert.equal(buyer.state.book.delta[A.Inventory],0);
  trades.length=0;
});

test("円集計店舗の実売1個で1/6ptを使用し、予約元を超えた売上は原子拒否",()=>{
  const {seller,item}=fixture(7,7,1000,true),g=seller.state,b=g.book,u=g.units[0];
  item.name="シャンプー";g.economyScale="expanded-v1";b.equipment=[];
  u.facilityAllocationId="shop";u.task={role:3,name:"店",label:"小売",list:[0],rate:1};
  b.facilityCohorts=[{id:"shop-batch",kind:"retail",key:retail,capacity:10,life:260,remaining:260,count:1,
    unitCost:100,unitFee:1,unitValue:100,acquiredWeek:1,usageWeek:1,allocations:[{unitId:"shop",count:1,used:9}]}];
  const revenues=new Map([[u,0]]),market={sold:0,amount:0};
  const sell=()=>settleYenRetail(seller,u,0,1,300,[{...stockSlices(item)[0],qty:1}],revenues,market);
  sell();assert.equal(b.facilityCohorts[0].allocations[0].usedRemainder,20);
  for(let i=0;i<5;i++)sell();
  assert.deepEqual(b.facilityCohorts[0].allocations,[{unitId:"shop",count:1,used:10}]);
  const before=JSON.stringify(g);
  assert.throws(sell,/残容量/);assert.equal(JSON.stringify(g),before);
  assert.deepEqual(market,{sold:6,amount:1800});assert.equal(item.qty,1);
});

import {finishStoreExperience} from "../src/engine/yenFieldCapacity.ts";
import {loadFor} from "../src/engine/facilities.ts";
test("円現場の店舗では管理能力に応じた週枠を実売で消費し、超過を拒否",()=>{
  const {seller,item}=fixture(100,100,1000,true),g=seller.state,u=g.units[0];
  item.name="シャンプー";g.economyScale="expanded-v1";
  g.people=[{skills:[0,0,0,60]}];g.economy.profiles=[{management:5}];seller.employees=[0];
  u.ids=[0];u.task={role:3,list:[0]};u.fieldStaff={count:10,target:10,weeklyWage:300,experience:0,itemExperience:{},mastery:{}};
  assert.equal(loadFor(g,u),9);
  const revenues=new Map([[u,0]]),market={sold:0,amount:0};
  const sell=n=>settleYenRetail(seller,u,0,n,300,[{...stockSlices(item)[0],qty:n}],revenues,market);
  sell(20);sell(34);
  const before=JSON.stringify(g);assert.throws(()=>sell(1),/人員処理能力/);
  assert.equal(JSON.stringify(g),before);assert.equal(market.amount,16200);
  finishStoreExperience(g,u,loadFor(g,u));assert.equal(u.fieldStaff.experience,0.1);
  assert.throws(()=>finishStoreExperience(g,u,9),/重複/);
});
