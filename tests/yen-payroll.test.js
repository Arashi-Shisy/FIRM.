import assert from "node:assert/strict";
import test from "node:test";
import { A, openBook } from "../src/engine/accounting.ts";
import { yenPayrollSummary, payYenPayroll } from "../src/engine/yenPayroll.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
const cohort=(count,weeklyWage)=>({count,target:count,weeklyWage,experience:0,itemExperience:{},mastery:{}});
const bucket=(population,available)=>({population,available:{count:available,experience:0,itemExperience:{},mastery:{}}});
function fixture(cash=100){
  const people=[{salary:1,hired:false},{salary:300,hired:false},{salary:500,hired:true},
    {salary:777,hired:false},{salary:3,hired:false}];
  const profiles=[{employer:0},{employer:0},{},{employer:1},{employer:0}];
  const book=openBook(cash,0,0,0,undefined,"JPY"), other=openBook(1000,0,0,0,undefined,"JPY");
  const companies=[{name:"給与社"},{name:"他社"}], firms=[{book},{book:other}];
  const state={moneyUnit:"JPY",economyScale:"expanded-v1",name:"給与社",book,cash,debt:0,week:1,companies,people,
    units:[{role:1,name:"生産",ids:[0],fieldStaff:cohort(3,300)},{role:3,name:"小売",ids:[1],fieldStaff:cohort(2,1)}],
    economy:{profiles,firms},fieldStaffPool:{1:bucket(10,5),3:bucket(10,7)}};
  return {id:0,state,employees:[0,1,4],controller:"policy",output:new Map()};
}
const checksum=row=>row.reduce((n,x)=>n+BigInt(x),0n);
const unchanged=(c,action,pattern)=>{const before=JSON.stringify(c);assert.throws(action,pattern);assert.equal(JSON.stringify(c),before);};

test("実所属個人・別現場コホート・未配属賃金・unit内訳を同じ整数summaryで予測/支払",()=>{
  const c=fixture(),g=c.state,b=g.book,before=JSON.stringify(c);
  const forecast=yenPayrollSummary(c);
  assert.deepEqual(forecast,{namedCount:3,named:304,fieldCount:5,field:902,total:1206,
    unassignedNamedCount:1,unassignedNamed:3,
    units:[{unit:0,namedCount:1,named:1,fieldCount:3,field:900,total:901},
      {unit:1,namedCount:1,named:300,fieldCount:2,field:2,total:302}]});
  assert.equal(JSON.stringify(c),before);
  assert.deepEqual(payYenPayroll(c),forecast);
  assert.equal(g.cash,-1106);assert.equal(b.balance[A.Cash],-1106);assert.equal(b.delta[A.Wages],1206);
  assert.equal(b.delta[A.Cash],-1206);assert.equal(checksum(b.delta),0n);assert.equal(checksum(b.balance),0n);
  unchanged(c,()=>payYenPayroll(c),/既に計上/);
});

test("homeのhired個人とNPCのemployerを割り当て直さず別会社として賃金計算",()=>{
  const c=fixture(),g=c.state;
  const book=openBook(1000,0,0,0,undefined,"JPY");
  const root={...c,id:g.companies.length,employees:[2],state:{...g,name:"親会社",book,cash:1000,units:[{role:2,name:"営業",ids:[2]}]}};
  assert.equal(yenPayrollSummary(root).named,500);
  assert.equal(yenPayrollSummary(root).field,0);
  assert.equal(payYenPayroll(root).total,500);
  assert.equal(root.state.cash,500);assert.equal(g.book.balance[A.Wages],0);
  c.employees=[0,1,2,4];unchanged(c,()=>payYenPayroll(c),/所属/);
  const wrong={...root,state:{...root.state,homeView:{}}};
  unchanged(wrong,()=>payYenPayroll(wrong),/実所属/);
});

test("個人所属の脱落/他社/重複・unit重複・同一集約参照・母集団不一致は全て無変更で拒否",()=>{
  for(const kind of ["脱落","他社","重複","unit","cohort","pool","mode","id"]){
    const c=fixture(),g=c.state;
    if(kind==="脱落")c.employees.pop();
    if(kind==="他社")c.employees[2]=3;
    if(kind==="重複")c.employees[2]=1;
    if(kind==="unit")g.units[1].ids.push(0);
    if(kind==="cohort")g.units[1].fieldStaff=g.units[0].fieldStaff;
    if(kind==="pool")g.fieldStaffPool[1].available.count=9;
    if(kind==="mode")delete g.economyScale;
    if(kind==="id")g.economy.profiles[4].employer=g.companies.length;
    unchanged(c,()=>payYenPayroll(c));
  }
});

test("個別/集約/合算/元帳の安全整数超過や符号不正は給与仕訳を残さない",()=>{
  for(const kind of ["個人","集約","合算","元帳","符号","残高"]){
    const c=fixture(),g=c.state;
    if(kind==="個人")g.people[0].salary=MAX_MONEY;
    if(kind==="集約")g.units[0].fieldStaff.weeklyWage=MAX_MONEY;
    if(kind==="合算"){g.people[0].salary=MAX_MONEY-304;g.units[0].fieldStaff.weeklyWage=1;}
    if(kind==="元帳"){g.book.balance[A.Wages]=MAX_MONEY;g.book.balance[A.Sales]=-MAX_MONEY;}
    if(kind==="符号")g.people[0].salary=-1;
    if(kind==="残高")g.cash=99;
    unchanged(c,()=>payYenPayroll(c));
  }
});

test("巨大現場集計の兆円給与は1回の実仕訳、個人を生成せず人数/給与を勝手に換算しない",()=>{
  const c=fixture(2_000_000_000_000),g=c.state;
  g.units[0].fieldStaff=cohort(1_000_000,1_000_000);
  g.fieldStaffPool[1]=bucket(1_000_000,0);
  const namedPeople=g.people.length;
  const forecast=yenPayrollSummary(c);
  assert.equal(forecast.fieldCount,1_000_002);assert.equal(forecast.field,1_000_000_000_002);
  assert.equal(forecast.total,1_000_000_000_306);
  assert.deepEqual(payYenPayroll(c),forecast);
  assert.equal(g.people.length,namedPeople);
  assert.equal(g.book.delta[A.Wages],forecast.total);assert.equal(checksum(g.book.delta),0n);
});

import {weeklyPayrollSummaries} from "../src/engine/yenPayroll.ts";
test("円週次の実所属索引は法人別監査と一致し、移籍後の旧名簿と別世界を拒否",()=>{
  const c=fixture(),g=c.state;
  const all=[c,...[1,2].map(id=>({id,employees:[id===1?3:2],state:{...g,units:[],
    book:g.economy.firms[id]?.book??openBook(1000,0,0,0,undefined,"JPY")}}))];
  assert.deepEqual(weeklyPayrollSummaries(all),all.map(yenPayrollSummary));
  g.economy.profiles[4].employer=1;
  assert.throws(()=>weeklyPayrollSummaries(all),/所属/);
  all[1].employees.push(c.employees.pop());
  assert.deepEqual(weeklyPayrollSummaries(all),all.map(yenPayrollSummary));
  all[1].state.people=g.people.slice();
  assert.throws(()=>weeklyPayrollSummaries(all),/正本/);
});
