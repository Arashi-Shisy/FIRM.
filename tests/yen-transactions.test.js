import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, receiveExactTotal, settle } from "../src/engine/accounting.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
import { transactJPY } from "../src/engine/yenTransactions.ts";
import { advance, prepareMarkets } from "../src/engine/week.ts";
import { markets } from "../src/engine/economy.ts";
import { stockSlices } from "../src/engine/inventoryLots.ts";
import { apply, restore } from "../src/engine/commands.ts";

let nextCompany=10;
const party = (cash, qty=0, value=0, own=false) => {
  const book=openBook(cash,0,value,0,undefined,"JPY");
  const item={name:own?"製品A":"品目",price:300,q:60,qty,book:value,...(own?{own:true,category:"品目"}: {})};
  const items=own?[{name:"品目",price:300,q:60},item]:[item];
  return {state:{moneyUnit:"JPY",book,cash,debt:0,items},item,sku:own?1:0,companyId:own?7:nextCompany++};
};
const balance = (p) => p.state.book.balance;
const exact = (p) => {
  for (const row of [p.state.book.balance,p.state.book.delta])
    assert.equal(row.reduce((n,v)=>n+BigInt(v),0n),0n);
  assert.equal(p.item.book,balance(p)[A.Inventory]);
};
const reject = (opts,pattern) => {
  const before=JSON.stringify(opts);
  assert.throws(()=>transactJPY(opts),pattern);
  assert.equal(JSON.stringify(opts),before);
};

test("未開通JPY世界/不一致帳簿は市場/操作/週送りの状態更新前に拒否",()=>{
  const a=party(1).state;
  a.week=3; a.marker={unchanged:true};
  const stateJSON=JSON.stringify(a);
  for (const f of [()=>advance(a),()=>prepareMarkets(a),()=>markets(a,3),()=>apply(a,{type:"unknown"})]) {
    assert.throws(f,/円会計のゲーム実行/);
    assert.equal(JSON.stringify(a),stateJSON);
  }
  delete a.moneyUnit;
  assert.throws(()=>advance(a),/金額単位が不一致/);
});

test("整数円B2B現金取引と小売、1円から300円まで正本を保持",()=>{
  const s=party(0,3,2), b=party(1000);
  const p={seller:s,buyer:b,quantity:2,unitPrice:300,previous:{quantity:1,amount:1}};
  const r=transactJPY(p);
  assert.deepEqual([r.quantity,r.amount,r.cost],[2,600,1]);
  assert.deepEqual(r.totals,{quantity:3,amount:601});
  assert.deepEqual(p.previous,{quantity:1,amount:1});
  assert.equal(s.state.cash,600);assert.equal(b.state.cash,400);
  assert.equal(s.item.qty,1);assert.equal(s.item.book,1);
  assert.equal(b.item.qty,2);assert.equal(b.item.book,600);
  assert.equal(balance(s)[A.Sales],-600);assert.equal(balance(s)[A.Cost],1);
  const retail=transactJPY({seller:b,quantity:1,unitPrice:1});
  assert.equal(retail.amount,1);assert.equal(retail.cost,300);
  assert.equal(b.state.cash,401);exact(s);exact(b);
});

test("実掛取引は売掛と買掛が同額、個別回収後も貸借一致",()=>{
  const s=party(0,2,5), b=party(1000);
  transactJPY({seller:s,buyer:b,quantity:2,unitPrice:300,credit:true});
  assert.equal(s.state.cash,0);assert.equal(b.state.cash,1000);
  assert.equal(balance(s)[A.Receivable],600);assert.equal(balance(b)[A.Payable],-600);
  assert.equal(s.item.book,0);assert.equal(b.item.book,600);
  settle(s.state.book);settle(b.state.book);
  assert.equal(balance(s)[A.Cash],600);assert.equal(balance(b)[A.Cash],400);
  exact(s);exact(b);
});

test("実ロットのフィルタと製造者を承継、在庫と仕訳は重複しない",()=>{
  const s=party(0,0,0,true), b=party(1000);
  receiveExactTotal(s.item,2,5,80,"JPY","firm:7");
  // fixture opening inventory is now known and exact.
  s.state.book=openBook(0,0,5,0,undefined,"JPY");
  const filter={selection:{kind:"product",ref:{company:7,sku:1}},ownRef:{company:7,sku:1}};
  const t=transactJPY({seller:s,buyer:b,quantity:1,unitPrice:300,filter});
  assert.equal(t.origins[0].manufacturer,"firm:7");
  assert.equal(b.item.origins[0].company,7);
  assert.equal(b.item.origins[0].sku,1);
  assert.equal(b.item.origins[0].qty,1);
  assert.equal(b.item.quality,80);
  assert.equal(s.item.batches[0].qty,1);
  exact(s);exact(b);
  reject({seller:s,buyer:b,quantity:1,unitPrice:1,filter:{selection:{kind:"maker",company:99},ownRef:filter.ownRef}},/在庫/);
});

test("片側の資金/仕訳/在庫/集計エラーで両者と合計の全状態を保護",()=>{
  let s=party(0,1,1), b=party(299);
  reject({seller:s,buyer:b,quantity:1,unitPrice:300},/資金/);
  b=party(1000);
  b.state.book.delta[A.Inventory]=MAX_MONEY;
  b.state.book.delta[A.Sales]=-MAX_MONEY;
  reject({seller:s,buyer:b,quantity:1,unitPrice:300},/安全/);
  b=party(1000,MAX_MONEY,1);
  reject({seller:s,buyer:b,quantity:1,unitPrice:300});
  b=party(1000); s.item.weekly={sold:1,revenue:MAX_MONEY};
  reject({seller:s,buyer:b,quantity:1,unitPrice:300},/安全/);
  delete s.item.weekly;
  reject({seller:s,buyer:b,quantity:1,unitPrice:300,previous:{quantity:1,amount:MAX_MONEY}},/安全/);
  reject({seller:s,buyer:b,quantity:2,unitPrice:MAX_MONEY},/安全/);
  delete b.state.moneyUnit;
  reject({seller:s,buyer:b,quantity:1,unitPrice:300},/帳簿/);
});

test("兆円取引も整数、同一当事者・グループ・未発売・小売掛は拒否",()=>{
  const s=party(0,1_000_000,1_000_000), b=party(2_000_000_000_000);
  const opts={seller:s,buyer:b,quantity:1_000_000,unitPrice:1_000_000};
  reject({...opts,buyer:s},/当事者/);
  s.state.group={};reject(opts,/グループ/);delete s.state.group;
  s.item.life={salesEnd:1};reject(opts,/販売できない/);delete s.item.life;
  reject({seller:s,quantity:1,unitPrice:1,credit:true},/掛売/);
  const r=transactJPY(opts);
  assert.equal(r.amount,1_000_000_000_000);
  assert.equal(s.state.cash,1_000_000_000_000);
  assert.equal(b.item.book,1_000_000_000_000);
  exact(s);exact(b);
});

test("正規カテゴリ・当事者所属・閉鎖済帳簿・在庫額の不一致を拒否",()=>{
  const s=party(0,1,1),b=party(1000);
  const opts={seller:s,buyer:b,quantity:1,unitPrice:300};
  b.item.name="異なる品目";reject(opts,/カテゴリ/);b.item.name="品目";
  reject({...opts,buyer:{...b,item:{...b.item}}},/所属/);
  b.state.book.closed=true;reject(opts,/有効な帳簿/);delete b.state.book.closed;
  b.item.qty=1;b.item.book=1;reject(opts,/元帳残高/);
  const own=party(0,1,1,true);b.item.qty=0;b.item.book=0;
  reject({...opts,seller:own,filter:{selection:{kind:"category"},ownRef:{company:7,sku:0}}},/品目参照/);
  assert.equal(transactJPY({...opts,seller:own,filter:{selection:{kind:"category"},ownRef:{company:7,sku:1}}}).amount,300);
});

test("実予約ロットを原本からdraftに対応し、端数原価の計と観測の総額を一致",()=>{
  const s=party(0,0,0,true);
  receiveExactTotal(s.item,2,1,80,"JPY","firm:7");
  s.item.version=2;
  receiveExactTotal(s.item,1,1,90,"JPY","firm:7");
  s.state.book=openBook(0,0,2,0,undefined,"JPY");
  const ref={company:7,sku:1}, filter={selection:{kind:"category"},ownRef:ref};
  const originalLots=s.item.batches.slice();
  const reservation=stockSlices(s.item,ref).map((p)=>({...p,qty:1}));
  const previousObservation={quantity:3,amount:900,cost:10};
  const r=transactJPY({seller:s,quantity:2,unitPrice:300,filter,exactSlices:reservation,previousObservation});
  assert.equal(r.cost,2);
  assert.deepEqual(r.event,{sellerId:7,sku:1,category:0,channel:"retail",quantity:2,amount:600,cost:2,
    parts:[{quantity:1,amount:300,manufacturer:"firm:7",ref,cost:1},
      {quantity:1,amount:300,manufacturer:"firm:7",ref,cost:1}]});
  assert.deepEqual(r.observed,{quantity:5,amount:1500,cost:12});
  assert.deepEqual(previousObservation,{quantity:3,amount:900,cost:10});
  assert.equal(balance(s)[A.Sales],-600);
  assert.equal(s.item.weekly.revenue,600);
  assert.equal(s.item.weekly.cost,2);
  assert.equal(s.item.qty,1);assert.equal(s.item.book,0);
  assert.equal(s.item.batches[0].qty,1);
  assert.deepEqual(originalLots.map(x=>x.qty),[2,1]); // original reserved objects were not mutated
  const remaining=stockSlices(s.item,ref);
  transactJPY({seller:s,quantity:1,unitPrice:1,filter,exactSlices:remaining});
  assert.equal(s.item.qty,0);assert.equal(s.item.book,0);exact(s);
});

test("予約ロットの他社参照、重複超過、数量不一致、観測原価overflowなら全状態不変",()=>{
  const s=party(0,0,0,true);
  receiveExactTotal(s.item,2,5,80,"JPY","firm:7");
  s.state.book=openBook(0,0,5,0,undefined,"JPY");
  const filter={selection:{kind:"category"},ownRef:{company:7,sku:1}};
  const [a]=stockSlices(s.item,filter.ownRef);
  const opts={seller:s,quantity:2,unitPrice:300,filter};
  reject({...opts,exactSlices:[{...a,original:{...a.original}}]},/所属/);
  reject({...opts,exactSlices:[{...a,qty:1}]},/数量/);
  reject({...opts,quantity:3,exactSlices:[{...a,qty:2},{...a,qty:1}]},/在庫/);
  reject({...opts,exactSlices:[a],previousObservation:{quantity:1,amount:1,cost:MAX_MONEY}},/安全/);
  reject({...opts,filter:{...filter,ownRef:{company:99,sku:1}},exactSlices:[a]},/品目参照/);
  assert.equal(s.item.qty,2);assert.equal(s.item.book,5);exact(s);
});

test("既知でない匿名ロットの予約は実数量だけを使い、売上を一度だけ観測",()=>{
  const s=party(0,3,5), [a]=stockSlices(s.item);
  const r=transactJPY({seller:s,quantity:2,unitPrice:1,exactSlices:[{...a,qty:1},{...a,qty:1}]});
  assert.equal(r.event.parts.length,2);
  assert.equal(r.event.amount,2);assert.equal(r.observed.amount,2);
  assert.equal(r.event.cost,r.event.parts.reduce((n,p)=>n+p.cost,0));
  assert.equal(r.event.parts.some(p=>p.ref||p.manufacturer),false);
  assert.equal(s.item.book+r.cost,5);exact(s);
});

test("未対応円保存の復元は移行前に拒否し、入力を変更しない",()=>{
  const raw={id:"test",units:[],items:[],history:[],moneyUnit:"JPY",book:openBook(10,0,0,0,undefined,"JPY")};
  const json=JSON.stringify(raw);
  assert.throws(()=>restore(raw),/円会計のゲーム実行/);
  assert.equal(JSON.stringify(raw),json);
  delete raw.moneyUnit;
  const mismatch=JSON.stringify(raw);
  assert.throws(()=>restore(raw),/金額単位が不一致/);
  assert.equal(JSON.stringify(raw),mismatch);
  delete raw.book;
  raw.economy={firms:[{book:openBook(1,0,0,0,undefined,"JPY")}]};
  const nested=JSON.stringify(raw);
  assert.throws(()=>restore(raw),/金額単位が不一致/);
  assert.equal(JSON.stringify(raw),nested);
});
