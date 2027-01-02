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

test("実卸売の資金不足・買手帳簿overflow・異なる法人ID/所属・group未接続は全状態不変",()=>{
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
