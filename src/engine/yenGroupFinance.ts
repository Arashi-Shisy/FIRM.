import type {Game} from "./types";
import {A,assets,post,type Book} from "./accounting";
import {addMoney,subtractMoney,sumMoney} from "./money";
import {groupAuthority} from "./groupManagement";
import {auditYenGroupBasis} from "./yenGroupBasis";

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
