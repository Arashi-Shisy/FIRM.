import type {Game} from "./types";
import {A,assets,post,type Book} from "./accounting";
import {addMoney,subtractMoney,sumMoney,mulDivMoney} from "./money";
import {groupAuthority} from "./groupManagement";
import {auditYenGroupBasis} from "./yenGroupBasis";
import {distribute} from "./stocks";
import {assertYenStockPrice} from "./stockPricing";
import {indexPosition,reweightStockIndex} from "./stockIndex";
import {reweightSectorIndex} from "./sectorIndex";

function check(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}
/** Only the actual parent/fully-owned chain may use this internal financing
 * command. All entries, exact known loan balances and mirrors are committed
 * together on an isolated draft; general yen world execution remains closed. */
export function yenGroupLoan(source:Game,id:number,action:"loan"|"repay",amount:number):Game{
  const {a,graph,scope}=auditYenGroupBasis(source),home=source.companies.length,
    parent=graph.parent.get(id),group=source.group;
  check(Number.isSafeInteger(id)&&scope.has(id)&&parent!=null&&group?.moneyUnit==="JPY"&&
    source.economy.firms[id]?.business&&Number.isSafeInteger(amount)&&amount>0,
    "円内部金融の実子会社・金額が不正です");
  const stopped=new Set(source.economy.firms.flatMap((f,i)=>
    f.book.failed!=null||f.book.closed||f.business?.absorbed?[i]:[]));
  if(source.book?.failed!=null||source.book?.closed)stopped.add(home);
  check(groupAuthority(a.stocks,graph,home,id,stopped).mayDirect,
    "少数株主保護のため完全支配が必要です");
  const clone=(b:Book):Book=>({...b,balance:b.balance.slice(),delta:b.delta.slice()});
  const lender=clone(a.books[parent]),borrower=clone(a.books[id]),
    ls={...group,loans:group.loans.map(l=>({...l}))};
  let l=ls.loans.find(l=>l.from===parent&&l.to===id);
  if(action==="loan"){
    check(lender.balance[A.Cash]>=amount,"貸付資金不足");
    if(!l){l={from:parent,to:id,amount:0};ls.loans.push(l);}
    l.amount=addMoney(l.amount,amount);
    borrower.internalDebt=addMoney(borrower.internalDebt??0,amount);
    post(lender,A.Securities,A.Cash,amount);
    post(borrower,A.Cash,A.Loan,amount);
  }else{
    check(l&&l.amount>=amount&&borrower.balance[A.Cash]>=amount,"貸付残高または返済資金が不足しています");
    l.amount=subtractMoney(l.amount,amount);
    borrower.internalDebt=subtractMoney(borrower.internalDebt??0,amount);
    post(borrower,A.Loan,A.Cash,amount);
    post(lender,A.Cash,A.Securities,amount);
  }
  ls.capital=addMoney(ls.capital??0,action==="loan"?amount:-amount);
  check(sumMoney([subtractMoney(lender.balance[A.Cash],a.books[parent].balance[A.Cash]),
    subtractMoney(borrower.balance[A.Cash],a.books[id].balance[A.Cash])])===0,
    "円内部金融の現金総額が不一致です");
  const e={...source.economy,firms:source.economy.firms.slice(),exchange:a.stocks.slice()},
    g={...source,economy:e,group:ls};
  for(const [i,b] of [[parent,lender],[id,borrower]] as const){
    const debt=subtractMoney(-b.balance[A.Loan],b.internalDebt??0);
    if(i===home){g.book=b;g.cash=b.balance[A.Cash];g.debt=debt;}
    else e.firms[i]={...e.firms[i],book:b,assets:assets(b.balance,"JPY"),debt};
  }
  // Preserve actual internal event history, never a price/candle or a payment
  // to an imaginary creditor. Native currency is explicitly printed in yen.
  const label=(source.companies[id]?.name??source.name)+" "+(action==="loan"?"貸付":"返済")+" "+amount+"円";
  for(const i of [parent,id]){
    const x=e.exchange[i]={...e.exchange[i],capitalHistory:[...(e.exchange[i].capitalHistory??[])]};
    x.capitalHistory!.push({week:g.week,text:label,passive:true});
  }
  g.news=[{key:"group:"+g.week+"/"+[parent,id].join("-")+"/"+e.exchange[parent].capitalHistory!.length,
    week:g.week,title:label,body:label,section:"企業",companies:[parent,id],
    relations:[parent===home?"自社":"その他"],importance:3},...(source.news??[])];
  auditYenGroupBasis(g);
  return g;
}

/** Existing fully-owned internal contribution and supervised dividend, through
 * the actual legal entity and real books. No outside issuance is unlocked. */
export function yenGroupCapital(source:Game,id:number,action:"fund"|"dividend",amount:number):Game{
  const {a,graph,scope}=auditYenGroupBasis(source),home=source.companies.length,
    parent=graph.parent.get(id),group=source.group,x=a.stocks[id];
  check(Number.isSafeInteger(id)&&scope.has(id)&&parent!=null&&group?.moneyUnit==="JPY"&&
    source.economy.firms[id]?.business&&Number.isSafeInteger(amount)&&amount>0,
    "円内部資本の実子会社・金額が不正です");
  const stopped=new Set(source.economy.firms.flatMap((f,i)=>
    f.book.failed!=null||f.book.closed||f.business?.absorbed?[i]:[]));
  if(source.book?.failed!=null||source.book?.closed)stopped.add(home);
  const authority=groupAuthority(a.stocks,graph,home,id,stopped);
  check(action==="fund"?authority.mayDirect:authority.maySupervise,
    action==="fund"?"少数株主保護のため完全支配が必要です":"子会社の支配関係を確認してください");
  const e={...source.economy,firms:source.economy.firms.slice(),exchange:a.stocks.slice()},
    g={...source,economy:e,group:{...group,basis:{...group.basis}}},ls=g.group,
    y=e.exchange[id]=structuredClone(x);
  const draftBook=(i:number)=>{
    const b=a.books[i],draft={...b,balance:b.balance.slice(),delta:b.delta.slice()};
    if(i===home)g.book=draft;else e.firms[i]={...e.firms[i],book:draft};
    return draft;
  };
  const issuer=draftBook(id),n=subtractMoney(x.issued,x.treasury);
  if(action==="fund"){
    check(a.books[parent].balance[A.Cash]>=amount&&x.holders[parent]?.qty===n,
      "完全子会社と出資余力を確認してください");
    const prior=indexPosition(source,id);
    assertYenStockPrice({issued:x.issued,lot:x.lot??1},x.price);
    check(x.listed?Number.isSafeInteger(x.quoteWeek)&&x.quoteWeek!>=1&&x.quoteWeek!<=source.week:x.quoteWeek==null,
      "円内部出資の資本観測週が不正です");
    // Existing number-of-units rule: at least one, floor by current lot price.
    // The real contribution is the entire amount, not a rounded quote trade.
    const q=Math.max(1,mulDivMoney(amount,1,x.price,"floor")),issued=addMoney(x.issued,q);
    check(issued<=1000000,"発行後100万取引単位以内です");
    assertYenStockPrice({issued,lot:x.lot??1},x.price);
    const owner=draftBook(parent);
    post(owner,A.Securities,A.Cash,amount);post(issuer,A.Cash,A.Capital,amount);
    y.issued=issued;
    const h=y.holders[parent];
    h.qty=addMoney(h.qty,q);h.cost=addMoney(h.cost,amount);
    y.adjustment=addMoney(y.adjustment??0,amount);
    if(y.listed)y.quoteWeek=g.week;
    ls.basis[id]={...group.basis[id],cost:h.cost,ratio:1};
    ls.capital=addMoney(ls.capital??0,amount);
    check(subtractMoney(owner.balance[A.Cash],a.books[parent].balance[A.Cash])===-amount&&
      subtractMoney(issuer.balance[A.Cash],a.books[id].balance[A.Cash])===amount,
      "円内部出資の現金総額が不一致です");
    if(parent===home)g.cash=owner.balance[A.Cash];
    else e.firms[parent].assets=assets(owner.balance,"JPY");
    e.firms[id].assets=assets(issuer.balance,"JPY");
    auditYenGroupBasis(g);
    reweightStockIndex(g,id,prior);reweightSectorIndex(g,id,prior);
  }else{
    check(amount%n===0,"配当総額は流通単位数の倍数です");
    // The established dividend settlement handles all real recipients,
    // including minority shareholders; only their books/wallets are drafted.
    e.investors=source.economy.investors.map(v=>({...v}));
    for(const [key,h] of Object.entries(x.holders))if(h.qty)draftBook(+key);
    distribute(g,id,amount);
  }
  const label=(source.companies[id]?.name??source.name)+" "+(action==="fund"?"出資":"配当")+" "+amount+"円";
  for(const i of [parent,id]){
    const x=e.exchange[i]={...e.exchange[i],capitalHistory:[...(e.exchange[i].capitalHistory??[])]};
    x.capitalHistory!.push({week:g.week,text:label,passive:true});
  }
  g.news=[{key:"group:"+g.week+"/"+[parent,id].join("-")+"/"+e.exchange[parent].capitalHistory!.length,
    week:g.week,title:label,body:label,section:"企業",companies:[parent,id],
    relations:[parent===home?"自社":"その他"],importance:3},...(source.news??[])];
  auditYenGroupBasis(g);
  return g;
}
