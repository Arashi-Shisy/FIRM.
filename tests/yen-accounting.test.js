import assert from "node:assert/strict";
import test from "node:test";
import {
  A, carrying, cashPlan, closeBook, closedStatements, statements, windDown,
  buyEquipment, invest, settle, openBook, playerBook, playerPost, post,
  receiveExactTotal, sell, withdraw,
} from "../src/engine/accounting.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
import { restore, world } from "../src/engine/index.ts";
import { receive } from "../src/engine/exchange.ts";

const JPY = "JPY";
const makeBook = (cash=0, debt=0, inventory=0, plant=0, capital=undefined) =>
  openBook(cash,debt,inventory,plant,capital,JPY);
const item = (qty=0, book=0) => ({name:"円会計試験",price:300,q:60,qty,book});
const state = (book) => ({moneyUnit:JPY,book,cash:book.balance[A.Cash],debt:-book.balance[A.Loan]});
const exactSum = (row) => row.reduce((acc,n)=>acc+BigInt(n),0n);
const balanced = (book) => {
  assert.equal(exactSum(book.balance),0n);
  assert.equal(exactSum(book.delta),0n);
};
const unchanged = (object, action) => {
  const before=JSON.stringify(object);
  assert.throws(action);
  assert.equal(JSON.stringify(object),before);
};

test("明示円帳簿の開始残高・付随勘定・安全な合計、旧modeは変更しない",()=>{
  const b=makeBook(1_000_000_000_000,300,400,500);
  assert.equal(b.moneyUnit,JPY);
  assert.equal(b.balance[A.Cash],1_000_000_000_000);
  assert.equal(b.balance[A.Loan],-300);
  assert.equal(b.balance[A.Inventory],400);
  assert.equal(b.balance[A.Plant],500);
  assert.equal(b.balance[A.Capital],-1_000_000_000_600);
  assert.equal(b.balance[A.Retained],0);
  balanced(b);
  const insolvent=makeBook(1,300);
  assert.equal(insolvent.balance[A.Capital],0);
  assert.equal(insolvent.balance[A.Retained],299);
  balanced(insolvent);
  assert.throws(()=>makeBook(MAX_MONEY,0,1));
  assert.throws(()=>makeBook(0,MAX_MONEY,0,0,1));
  assert.throws(()=>makeBook(1,-1));
  assert.throws(()=>makeBook(1,0,0,0,-1));
  assert.throws(()=>makeBook(0.5));
  assert.throws(()=>openBook(1,0,0,0,undefined,"unknown"));
  const a=openBook(12,2,3,4), legacy=openBook(12,2,3,4,undefined,"legacy-man");
  assert.equal(Object.hasOwn(a,"moneyUnit"),false);
  assert.deepEqual(a,legacy);
  assert.equal(a.balance[A.Capital],-17);
});

test("JPY仕訳は勘定・同一勘定・数値・貸借・更新後値を検証、失敗は全変更なし",()=>{
  const b=makeBook(MAX_MONEY);
  const balances=b.balance,deltas=b.delta;
  unchanged(b,()=>post(b,A.Cash,A.Sales,1));
  unchanged(b,()=>post(b,A.Count,A.Cash,0));
  unchanged(b,()=>post(b,A.Cash,A.Cash,1));
  unchanged(b,()=>post(b,A.Cash,A.Sales,-1));
  unchanged(b,()=>post(b,A.Cash,A.Sales,0.01));
  unchanged(b,()=>post(b,-1,A.Sales,1));
  post(b,A.Plant,A.Cash,300);
  assert.equal(b.balance[A.Cash],MAX_MONEY-300);
  assert.equal(b.balance[A.Plant],300);
  assert.equal(b.delta[A.Plant],300);
  assert.equal(b.equipmentCash.pending.acquired,300);
  assert.equal(b.balance,balances);
  assert.equal(b.delta,deltas);
  balanced(b);
  // A valid balance can still have an overflowing cumulative delta.
  const overflow=makeBook(1000);
  overflow.delta[A.Cost]=MAX_MONEY;
  overflow.delta[A.Admin]=-MAX_MONEY;
  unchanged(overflow,()=>post(overflow,A.Cost,A.Cash,1));
  overflow.equipmentCash.pending.acquired=MAX_MONEY;
  unchanged(overflow,()=>post(overflow,A.Plant,A.Cash,1));
  assert.equal(overflow.equipmentCash.pending.acquired,MAX_MONEY);
  const invalid=makeBook(1000);
  invalid.balance[A.Tax]=1;
  unchanged(invalid,()=>post(invalid,A.Cash,A.Sales,1));
});

test("世界・帳簿の明示単位が整合する時だけ試験用JPY仕訳、初期化は未接続",()=>{
  const b=makeBook(1000,300), g=state(b);
  playerPost(g,A.Cash,A.Loan,1);
  assert.equal(g.cash,1001);
  assert.equal(g.debt,301);
  balanced(b);
  unchanged(g,()=>playerPost(g,A.Loan,A.Cash,302));
  assert.equal(Object.is(makeBook(-0).balance[A.Cash], -0),false);
  unchanged(g,()=>playerPost({...g,moneyUnit:undefined},A.Cash,A.Loan,1));
  unchanged(g,()=>playerPost(g,A.Count,A.Cash,1));
  unchanged(g,()=>cashPlan(g));
  const before=JSON.stringify(b);
  windDown(b,1);assert.equal(JSON.stringify(b),before);
  closeBook(b,1);
  unchanged(b,()=>closeBook(b,1));
  const closed=JSON.stringify(b);
  assert.equal(statements(b,1)[0].moneyUnit,"JPY");
  assert.equal(closedStatements(b,13)[0].moneyUnit,"JPY");
  assert.equal(JSON.stringify(b),closed);
  unchanged(b,()=>invest(b,1));
  unchanged(g,()=>buyEquipment(g));
  assert.throws(()=>playerBook({...g,book:undefined}));
});

test("円帳簿の売掛回収と買掛支払は2仕訳を同時検証して確定",()=>{
  const b=makeBook(1000);
  post(b,A.Receivable,A.Sales,1);
  post(b,A.Inventory,A.Payable,300);
  assert.equal(b.balance[A.Cash],1000);
  b.delta[A.Payable]=MAX_MONEY;
  // Keep the delta balanced while forcing the second entry to overflow.
  b.delta[A.Admin]=-MAX_MONEY;
  b.delta[A.Cost]=-300;
  unchanged(b,()=>settle(b));
  b.delta[A.Payable]=-300;
  b.delta[A.Admin]=0;
  b.delta[A.Cost]=0;
  settle(b);
  assert.equal(b.balance[A.Cash],701);
  assert.equal(b.balance[A.Receivable],0);
  assert.equal(b.balance[A.Payable],0);
  balanced(b);
});

test("実総額のJPY入庫・按分・最後の払出により1円残余を保存する",()=>{
  const p=item();
  receiveExactTotal(p,3,1,60,JPY);
  assert.equal(p.qty,3);
  assert.equal(carrying(p,JPY),1);
  assert.equal(p.cost,1/3);
  p.deferred=-1;
  const parts=[withdraw(p,1,undefined,undefined,undefined,undefined,JPY)];
  assert.equal(p.qty,2);
  parts.push(withdraw(p,1,undefined,undefined,undefined,undefined,JPY));
  parts.push(withdraw(p,1,undefined,undefined,undefined,undefined,JPY));
  assert.deepEqual(parts,[0,1,0]);
  assert.equal(p.qty,0);
  assert.equal(p.book,0);
  assert.equal(p.deferred,0);
  assert.equal(carrying(p,JPY),0);
  // Unsafe intermediate product with a safe trillion-yen final book amount.
  const large=item();
  receiveExactTotal(large,1_000_000,1_000_000_000_000,60,JPY);
  assert.equal(withdraw(large,999_999,undefined,undefined,undefined,undefined,JPY),999_999_000_000);
  assert.equal(large.book,1_000_000);
  assert.equal(withdraw(large,1,undefined,undefined,undefined,undefined,JPY),1_000_000);
  assert.equal(large.book,0);
  const noBook={...item(1),book:undefined};
  unchanged(noBook,()=>withdraw(noBook,1,undefined,undefined,undefined,undefined,JPY));
  const invalid=item(0,1);
  assert.throws(()=>carrying(invalid,JPY));
  const overflow=item(1,MAX_MONEY);
  unchanged(overflow,()=>receiveExactTotal(overflow,1,1,60,JPY));
  const quantityOverflow=item(MAX_MONEY,1);
  unchanged(quantityOverflow,()=>receiveExactTotal(quantityOverflow,1,0,60,JPY));
  unchanged(p,()=>receiveExactTotal(p,0,1,60,JPY));
  unchanged(p,()=>receiveExactTotal(p,1,1,60,"legacy-man"));
});

test("JPY実総額と原産ロット・正本を維持、失敗時は物理在庫を変えない",()=>{
  const p={...item(),own:true,version:1};
  receiveExactTotal(p,2,300,60,JPY,"home");
  receiveExactTotal(p,1,1,61,JPY,"home");
  assert.equal(p.qty,3);
  assert.equal(p.book,301);
  assert.equal(p.batches.reduce((n,b)=>n+b.qty,0),3);
  assert.equal(p.batches[0].manufacturer,"home");
  assert.equal(p.batches[0].revision.referencePrice,300);
  const cost=withdraw(p,2,undefined,undefined,undefined,undefined,JPY);
  assert.equal(cost,201);
  assert.equal(p.book,100);
  assert.equal(p.batches.reduce((n,b)=>n+b.qty,0),1);
  unchanged(p,()=>withdraw(p,2,undefined,undefined,undefined,undefined,JPY));
  const invalid={...item(1,1),batches:[{qty:2,revision:{quality:60}}],own:true};
  unchanged(invalid,()=>withdraw(invalid,1,undefined,undefined,undefined,undefined,JPY));
});

test("300円売上・掛売上・1円入庫の売上原価と貸借、複数仕訳を一括確定",()=>{
  const p=item(), b=makeBook(1000), g=state(b);
  // Exact total is the source for both the physical receipt and ledger.
  receiveExactTotal(p,3,601,60,JPY);
  playerPost(g,A.Inventory,A.Cash,601);
  assert.equal(b.balance[A.Inventory],p.book);
  sell(g,p,1,300);
  assert.equal(g.cash,699);
  assert.equal(b.balance[A.Inventory],401);
  assert.equal(p.book,401);
  assert.equal(p.weekly.revenue,300);
  assert.equal(p.weekly.cost,200);
  sell(g,p,1,1,true);
  assert.equal(g.cash,699);
  assert.equal(b.balance[A.Receivable],1);
  assert.equal(b.balance[A.Inventory],200);
  sell(g,p,1,300);
  assert.equal(p.qty,0);
  assert.equal(b.balance[A.Inventory],0);
  assert.equal(p.weekly.sold,3);
  assert.equal(p.weekly.revenue,601);
  assert.equal(p.weekly.cost,601);
  assert.equal(b.balance[A.Sales],-601);
  assert.equal(b.balance[A.Cost],601);
  balanced(b);
});

test("JPY売上で第2仕訳、週次集計、資金、選択在庫が不正な時も全変更なし",()=>{
  const p=item(1,1), b=makeBook(1000,0,1), g=state(b);
  b.delta[A.Cost]=MAX_MONEY;
  b.delta[A.Admin]=-MAX_MONEY;
  const owner={g,p,taken:[]};
  unchanged(owner,()=>sell(g,p,1,300,false,undefined,owner.taken));
  b.delta[A.Cost]=0;
  b.delta[A.Admin]=0;
  p.weekly={sold:0,revenue:MAX_MONEY};
  unchanged(owner,()=>sell(g,p,1,1));
  delete p.weekly;
  unchanged(owner,()=>sell(g,p,0,1));
  unchanged(owner,()=>sell(g,p,1,1,false,{company:9,sku:9},owner.taken));
  const badItem=item(1,2);
  unchanged({g,badItem},()=>sell(g,badItem,1,1));
});

test("旧mode入庫・払出・売上の従来丸めと旧保存復元、JPYマーカーを追加しない",()=>{
  const p={name:"旧",price:5,q:60};
  receive(p,3,1/3,60);
  assert.equal(p.book,1);
  const b=openBook(1000,0,1);
  const g={book:b,cash:1000,debt:0};
  sell(g,p,1,2);
  assert.equal(g.cash,1002);
  assert.equal(p.book,1);
  assert.equal(p.qty,2);
  assert.equal(Object.hasOwn(b,"moneyUnit"),false);
  const saved=world("旧保存維持",42,"old-money",{companies:20});
  const loaded=restore(JSON.parse(JSON.stringify(saved)));
  assert.equal(Object.hasOwn(saved,"moneyUnit"),false);
  assert.equal(Object.hasOwn(loaded,"moneyUnit"),false);
  assert.equal(Object.hasOwn(loaded.book ?? {},"moneyUnit"),false);
  assert.ok(loaded.economy.firms.every(f=>!Object.hasOwn(f.book,"moneyUnit")));
  assert.equal(JSON.stringify(loaded),JSON.stringify(restore(saved)));
});
