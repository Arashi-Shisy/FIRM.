import type {Game} from "./types";
import type {GroupReport} from "./consolidation";
import {A,assets,liabilities,earnings,closedStatements,carrying,type Book} from "./accounting";
import {subtractMoney,assertMoney,sumMoney} from "./money";
import {subsidiaries} from "./ownership";
import {auditYenGroupBasis} from "./yenGroupBasis";

function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
type Ratio={numerator:bigint;denominator:bigint};
function minority(value:number,stake:Ratio){
  // Exact effective stake, rounded to the nearest yen once, ties toward
  // positive infinity (including negative net assets, matching Math.round).
  const d=stake.denominator,n=BigInt(assertMoney(value))*(d-stake.numerator);
  check(d>0n&&stake.numerator>=0n&&stake.numerator<=d,"円連結の実持分が不正です");
  let q=n/d;const r=n%d;
  if(r*2n>=d)q++;else if(r*2n< -d)q--;
  const result=Number(q);
  return assertMoney(result);
}
function flow(d:number[]){
  const p=earnings(d,"JPY");
  return {
    operatingCF:sumMoney([p.net,d[A.Gain],d[A.Disposal],d[A.Income],d[A.Depreciation],
      -d[A.Receivable],-d[A.Inventory],-d[A.Payable],-d[A.Unpaid]]),
    investingCF:sumMoney([-d[A.Plant],-d[A.Depreciation],-d[A.Securities],-d[A.Gain],-d[A.Disposal],-d[A.Income]]),
    financingCF:sumMoney([-d[A.Loan],-d[A.Capital],-d[A.Dividend],-d[A.Treasury],-d[A.Retained]])
  };
}
function actualWeek(b:Book,w:number){
  check(b.moneyUnit==="JPY"&&!b.closed&&!b.delta.some(Boolean),"円連結は実閉鎖済み週のみ報告できます");
  const row=closedStatements(b,1)[0];
  check(row?.moneyUnit==="JPY"&&row.complete&&row.first===w&&row.last===w&&
    row.end.every((v,i)=>v===b.balance[i]),"円連結の実決算週・期末残高が不一致です");
  return row;
}
/** Immutable current-week report. The exact closed standalone accounting
 * is the only monetary source. Consolidation history and observer counters
 * are deliberately not mutated in this phase. */
export function yenGroupReport(g:Game,w:number):GroupReport{
  check(Number.isSafeInteger(w)&&w>=1&&w===g.week,"円連結の実決算週が不正です");
  const {a,graph,scope}=auditYenGroupBasis(g),home=g.companies.length,ls=g.group;
  check(ls?.moneyUnit==="JPY"&&(scope.size>0||ls.rows.length>0),"円連結の実グループがありません");
  check(!ls.absorbedPL&&!ls.noncash&&(!(ls.exitCash??0)||ls.exits?.length===1),
    "円連結の支配離脱・再編の非現金調整は未接続です");
  const ids=[home,...subsidiaries(graph,home)],members=new Set(ids);
  const stakes=new Map<number,Ratio>([[home,{numerator:1n,denominator:1n}]]);
  const sums={
    sales:[] as number[],net:[] as number[],operating:[] as number[],minorityProfit:[] as number[],
    cash:[] as number[],assets:[] as number[],liabilities:[] as number[],minority:[] as number[],
    goodwill:[] as number[],operatingCF:[] as number[],investingCF:[] as number[],financingCF:[] as number[],
    internalInvestment:[] as number[],deferred:[] as number[],receivable:[] as number[],payable:[] as number[],
    acquiredCash:[] as number[],openingCash:[] as number[],income:[] as number[]
  };
  if(ls.absorption)sums.openingCash.push(ls.absorption.balance[A.Cash]);
  sums.goodwill.push(ls.mergedGoodwill??0);
  for(const id of ids){
    const b=a.books[id],r=actualWeek(b,w),basis=id===home?undefined:ls.basis[id],
      first=basis?.week===w,opening=first?basis!.opening:id===home?ls.absorption?.movement:undefined,
      d=r.d.slice(0,A.Count).map((v,i)=>subtractMoney(v,opening?.[i]??0));
    check(sumMoney(d)===0,"円連結の取得後実仕訳が不一致です");
    const p=earnings(d,"JPY"),cf=flow(d),assetsNow=assets(r.end,"JPY"),liabilitiesNow=liabilities(r.end,"JPY");
    if(basis){
      const parent=stakes.get(basis.parent),x=a.stocks[id],q=x.holders[basis.parent].qty,n=x.issued-x.treasury;
      check(parent&&q>0&&n>=q,"円連結の実親会社・持分が不正です");
      stakes.set(id,{numerator:parent.numerator*BigInt(q),denominator:parent.denominator*BigInt(n)});
      sums.goodwill.push(basis.goodwill);
      sums.minority.push(minority(subtractMoney(assetsNow,liabilitiesNow),stakes.get(id)!));
      sums.minorityProfit.push(minority(p.net,stakes.get(id)!));
      if(first)sums.acquiredCash.push(subtractMoney(r.end[A.Cash],d[A.Cash]));
      else sums.openingCash.push(r.start[A.Cash]);
    }else sums.openingCash.push(r.start[A.Cash]);
    sums.sales.push(p.sales);sums.operating.push(p.operating);sums.net.push(p.net);
    sums.assets.push(assetsNow);sums.liabilities.push(liabilitiesNow);sums.cash.push(r.end[A.Cash]);
    sums.operatingCF.push(cf.operatingCF);sums.investingCF.push(cf.investingCF);sums.financingCF.push(cf.financingCF);
    sums.receivable.push(r.end[A.Receivable]);sums.payable.push(-r.end[A.Payable]);sums.income.push(-d[A.Income]);
    const items=id===home?g.items:Object.values(g.economy.firms[id].business?.inventory??{});
    check(Array.isArray(items)&&(id===home||g.economy.firms[id].business?.inventory),
      "円連結の実在庫が不明です");
    const costs=items.map(p=>carrying(p,"JPY"));
    check(sumMoney(costs)===r.end[A.Inventory],"円連結の在庫簿価と元帳が不一致です");
    items.forEach((p,i)=>{
      const deferred=assertMoney(p.deferred??0);
      check((p.qty??0)>0?deferred<=costs[i]:deferred===0,"円連結の未実現利益と在庫が不一致です");
      sums.deferred.push(deferred);
    });
  }
  // All effective stakes are known before eliminating investments, including
  // a minority stake held by another controlled legal entity.
  for(const id of ids)if(id!==home)
    for(const [key,h] of Object.entries(a.stocks[id].holders))if(members.has(+key)){
      sums.internalInvestment.push(h.cost);
      sums.minority.push(-minority(h.cost,stakes.get(+key)!));
    }
  const sales=sumMoney(sums.sales),income=assertMoney(ls.income),internalSales=assertMoney(ls.sales),
    credit=assertMoney(ls.credit),deferred=sumMoney(sums.deferred),margin=subtractMoney(deferred,ls.previousMargin),
    loans=sumMoney(ls.loans.filter(l=>members.has(l.from)&&members.has(l.to)).map(l=>l.amount)),
    goodwill=sumMoney(sums.goodwill),capital=assertMoney(ls.capital??0),minorityCash=assertMoney(ls.minorityCash??0),
    exitGain=assertMoney(ls.exitGain??0),minorityValue=sumMoney(sums.minority);
  check(internalSales>=0&&internalSales<=sales&&income>=0&&income<=sumMoney(sums.income)&&credit>=0&&
    credit<=sumMoney(sums.receivable)&&credit<=sumMoney(sums.payable),
    "円連結の実内部売上・配当・債権債務が不一致です");
  const assetsTotal=sumMoney([...sums.assets,goodwill,-sumMoney(sums.internalInvestment),-loans,-credit,-deferred]),
    liabilitiesTotal=sumMoney([...sums.liabilities,-loans,-credit]),cash=sumMoney(sums.cash);
  const formationInventory=sumMoney((ls.formationNoncash??[]).map(r=>r.inventory));
  const report:GroupReport={
    ...(ls.absorption?{absorption:structuredClone(ls.absorption)}:{}),
    moneyUnit:"JPY",...(ls.exits?.length?{exits:structuredClone(ls.exits)}:{}),
    ...(ls.formationNoncash?.length?{formationNoncash:structuredClone(ls.formationNoncash)}:{}),week:w,sales:subtractMoney(sales,internalSales),
    net:sumMoney([...sums.net,-income,-margin,exitGain]),
    operating:sumMoney([...sums.operating,-margin]),
    minorityProfit:sumMoney(sums.minorityProfit),cash,assets:assetsTotal,liabilities:liabilitiesTotal,
    equity:sumMoney([assetsTotal,-liabilitiesTotal,-minorityValue]),minority:minorityValue,goodwill,
    operatingCF:sumMoney([...sums.operatingCF,-formationInventory]),
    investingCF:sumMoney([...sums.investingCF,...sums.acquiredCash,-income,capital,-minorityCash,-(ls.exitCash??0),formationInventory]),
    financingCF:sumMoney([...sums.financingCF,income,-capital,minorityCash]),
    internalSales,deferred,loans,credit,income
  };
  check(sumMoney([...sums.openingCash,ls.exitCash??0,report.operatingCF,report.investingCF,report.financingCF])===cash&&
    sumMoney([report.liabilities,report.equity,report.minority])===report.assets,
    "円連結の現金・貸借が不一致です");
  return report;
}

/** Commit only one actual closed group week. No partial reporting or counter
 * reset on failure, and no synthetic history for an unobserved period. */
export function closeYenGroup(g:Game,w:number){
  check(Number.isSafeInteger(w)&&w>=1&&w===g.week,"円連結の実決算週が不正です");
  const {scope}=auditYenGroupBasis(g),ls=g.group;
  if(!scope.size&&!ls?.rows.length){
    check(!ls||(!ls.rows.length&&!ls.noncash&&!ls.absorbedPL&&
      [ls.sales,ls.credit,ls.income,ls.previousMargin,ls.capital??0,ls.minorityCash??0,ls.exitCash??0,
        ls.exitGain??0,ls.mergedGoodwill??0].every(v=>v===0)),
      "円連結の支配離脱・再編は未接続です");
    return;
  }
  check(ls?.moneyUnit==="JPY"&&Array.isArray(ls.rows),"円連結の実週履歴が不正です");
  const keys=[
    "sales","net","operating","minorityProfit","cash","assets","liabilities","equity","minority",
    "goodwill","operatingCF","investingCF","financingCF","internalSales","deferred","loans","credit","income"
  ] as const;
  for(const [i,row] of ls.rows.entries()){
    check(row.moneyUnit==="JPY"&&Number.isSafeInteger(row.week)&&row.week>=1&&
      (i===0||row.week===ls.rows[i-1].week+1)&&keys.every(k=>Number.isSafeInteger(row[k]))&&
      sumMoney([row.liabilities,row.equity,row.minority])===row.assets,
      "円連結の既存実週履歴が不正です");
    if(i>0)check(sumMoney([ls.rows[i-1].cash,row.operatingCF,row.investingCF,row.financingCF])===row.cash,
      "円連結の既存週履歴の現金が不一致です");
  }
  const prev=ls.rows.at(-1);
  check(!prev||w===prev.week+1,"円連結の二重決算・逆順・欠測週です");
  check(ls.previousMargin===(prev?.deferred??0),"円連結の前週未実現利益が不一致です");
  const r=yenGroupReport(g,w);
  if(prev)check(sumMoney([prev.cash,r.operatingCF,r.investingCF,r.financingCF])===r.cash,
    "円連結の前回現金と実CFが不一致です");
  // All validation precedes the one assignment. Preserve existing history
  // without a new retention limit; capacity will be measured before rollup.
  g.group={...ls,rows:[...ls.rows,r],previousMargin:r.deferred,
    sales:0,credit:0,income:0,capital:0,minorityCash:0,exitCash:0,exitGain:0,exits:undefined,formationNoncash:undefined,absorption:undefined};
}
