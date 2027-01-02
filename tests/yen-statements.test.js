import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook, post, closeBook, statements, closedStatements, assets, equity, liabilities, earnings, metrics } from "../src/engine/accounting.ts";
import { sumMoney, MAX_MONEY } from "../src/engine/money.ts";
const make=(cash=1000)=>openBook(cash,0,0,0,undefined,"JPY");
const checked=r=>{
  assert.equal(sumMoney([r.start[A.Cash],r.operatingCF,r.investingCF,r.financingCF]),r.end[A.Cash]);
  assert.equal(sumMoney(r.start),0);assert.equal(sumMoney(r.end),0);
  assert.equal(assets(r.end,"JPY"),sumMoney([equity(r.end,"JPY"),liabilities(r.end,"JPY")]));
  assert.deepEqual(earnings(r.d,"JPY"),{sales:r.sales,gross:r.gross,operating:r.operating,ordinary:r.ordinary,net:r.net});
};
test("円PL/BS/CF再構築、実13週/52週、1円と300円",()=>{
  const b=make();
  for(let w=1;w<=52;w++){
    post(b,A.Cash,A.Sales,300);post(b,A.Wages,A.Cash,1);
    if(w===1)post(b,A.Cash,A.Loan,300);
    if(w===2){post(b,A.Plant,A.Cash,300);b.equipment.push([300,260]);}
    if(w===5)post(b,A.Dividend,A.Cash,1);
    closeBook(b,w);
  }
  const before=JSON.stringify(b);
  for(const span of [1,13,52]){
    const rows=closedStatements(b,span);
    assert.equal(rows.length,52/span);
    for(const r of rows){checked(r);assert.equal(r.complete,true);assert.equal(r.observedWeeks,span);}
  }
  const r=closedStatements(b,52)[0];
  assert.equal(r.sales,15600);assert.equal(r.start[A.Cash],1000);
  assert.equal(r.financingCF,299);
  assert.equal(r.investingCF,-300);
  assert.equal(r.end[A.Cash],b.balance[A.Cash]);
  assert.equal(metrics(r)["フリーCF (円)"],r.operatingCF+r.investingCF);
  assert.equal(metrics(r)["フリーCF (万円)"],undefined);
  assert.equal(JSON.stringify(b),before);
});
test("締め済み財務と未決算の実績・現金を分離し、0週を補完しない",()=>{
  const b=make();
  assert.deepEqual(statements(b,1,1),[]);
  post(b,A.Cash,A.Sales,1);closeBook(b,1);
  post(b,A.Cash,A.Sales,300);
  const before=JSON.stringify(b);
  assert.throws(()=>statements(b,13),/未決算/);
  const closed=closedStatements(b,13)[0];
  assert.equal(closed.sales,1);assert.equal(closed.last,1);assert.equal(closed.complete,false);
  const open=statements(b,13,2)[0];
  assert.equal(open.sales,301);assert.equal(open.provisional,true);assert.equal(open.complete,false);
  assert.equal(open.observedWeeks,1);checked(open);checked(closed);
  assert.equal(JSON.stringify(b),before);
});
test("日付範囲13週でも欠測ありなら実合計だけ、履歴不足も完全扱いしない",()=>{
  const b=make();
  post(b,A.Cash,A.Sales,1);closeBook(b,1);
  post(b,A.Cash,A.Sales,300);closeBook(b,13);
  const q=closedStatements(b,13)[0];
  assert.deepEqual([q.first,q.last,q.sales,q.observedWeeks,q.complete],[1,13,301,2,false]);
  assert.equal(metrics(q,q)["売上成長率 (%)"],null);
  checked(q);
  b.weeks=b.weeks.slice(-1);
  const older=closedStatements(b,13)[0];assert.equal(older.observedWeeks,undefined);assert.equal(older.complete,false);
});
test("財務再構築の不正期間・週/四半期不一致・不正金額は入力不変",()=>{
  const b=make();post(b,A.Cash,A.Sales,300);closeBook(b,1);closeBook(b,2);
  b.quarters[0][A.Sales]--;b.quarters[0][A.Cash]++;
  const before=JSON.stringify(b);
  assert.throws(()=>closedStatements(b,13),/実績が一致/);assert.equal(JSON.stringify(b),before);
  b.quarters[0][A.Sales]++;b.quarters[0][A.Cash]--;
  b.weeks[1][A.Count]=1;
  assert.throws(()=>closedStatements(b,13),/期間履歴/);
});
test("500兆円級・中間和が安全範囲超でも最終安全数の円総和、負純資産",()=>{
  assert.equal(sumMoney([MAX_MONEY,1,-MAX_MONEY]),1);
  assert.throws(()=>sumMoney([MAX_MONEY,1]),/安全/);
  const b=make(0);post(b,A.Cash,A.Sales,500000000000003);closeBook(b,1);
  const r=closedStatements(b,1)[0];assert.equal(r.net,400000000000003);checked(r);
  const v=Array(A.Count).fill(0);v[A.Capital]=100;v[A.Cash]=100;v[A.Loan]=-200;
  assert.equal(equity(v,"JPY"),-100);
});
