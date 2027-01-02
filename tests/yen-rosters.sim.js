import assert from "node:assert/strict";
import {openBook} from "../src/engine/accounting.ts";
import {weeklyPayrollSummaries,yenPayrollSummary} from "../src/engine/yenPayroll.ts";
const companies=Array.from({length:500},(_,id)=>({name:"企業"+id}));
const firms=companies.map(()=>({book:openBook(10000000,0,0,0,undefined,"JPY")}));
const people=Array.from({length:12000},(_,i)=>({salary:60000+i,hired:i%501===500}));
const profiles=people.map((p,i)=>({employer:p.hired?null:i%501}));
const all=Array.from({length:501},(_,id)=>({id,employees:[],state:{
  moneyUnit:"JPY",people,companies,units:[],economy:{firms,profiles},
  book:firms[id]?.book??openBook(10000000,0,0,0,undefined,"JPY")
}}));
profiles.forEach((p,i)=>all[p.employer??500].employees.push(i));
const scan=()=>all.map(yenPayrollSummary),index=()=>weeklyPayrollSummaries(all);
assert.deepEqual(index(),scan());
for(const run of [scan,index]){
  const t=performance.now();
  for(let i=0;i<10;i++)run();
  console.log(run.name,(performance.now()-t)/10,"ms");
}
