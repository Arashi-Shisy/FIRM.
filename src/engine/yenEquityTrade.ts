import { A, assets, post, type Book } from "./accounting";
import { addMoney, assertMoney, subtractMoney, mulDivMoney, sumMoney } from "./money";
import { assertYenStockPrice, yenStockAmount } from "./stockPricing";
import { ownershipGraph, wouldCreateOwnershipCycle } from "./ownership";
import type { Stock, Holding } from "./stocks";
import type { Game } from "./types";

export type EquityParty={kind:"founder"}|{kind:"fund"|"company";id:number};
export interface EquityLeg {party:EquityParty;quantity:number}
export interface YenEquityTransfer {
  issuer:number; price:number;
  buys:readonly EquityLeg[];
  sells:readonly EquityLeg[];
}
function nonnegative(n:number) {
  if(assertMoney(n)<0)throw Error("円株式の残高または数量が不正です");
  return n;
}
function positive(n:number) {
  if(!nonnegative(n))throw Error("株式取引数量が不正です");
  return n;
}
function idWithin(id:number,size:number) {
  if(!Number.isSafeInteger(id)||id<0||id>=size)throw Error("株式取引当事者のIDが不正です");
  return id;
}
function checkHolding(h:Holding) {
  nonnegative(h.qty);nonnegative(h.cost);assertMoney(h.realized);nonnegative(h.income);
  if(!h.qty&&h.cost)throw Error("株式保有数と取得原価が不一致です");
}
function checkOwnership(x:Stock,nFunds:number,home:number,issuer:number) {
  if(x.moneyUnit!=="JPY"||!Array.isArray(x.funds)||x.funds.length!==nFunds||!x.holders)
    throw Error("株式通貨または投資家所属が不一致です");
  assertYenStockPrice({issued:x.issued,lot:x.lot??1},x.price);
  nonnegative(x.founderCash);nonnegative(x.treasury);nonnegative(x.founder);
  const quantities=[x.founder,x.treasury,...x.funds.map(nonnegative)];
  for(const [key,h] of Object.entries(x.holders)){
    const id=idWithin(Number(key),home+1);
    if(String(id)!==key||id===issuer)throw Error("株式保有法人が不正です");
    checkHolding(h);quantities.push(h.qty);
  }
  if(sumMoney(quantities)!==x.issued)throw Error("株式の所有総量が発行数と不一致です");
}
interface EquityAudit {
  books: Book[];
  securities:number[];
  stocks:Stock[];
}
/** Validate authoritative corporate holding costs and explicit internal loan
 * claims, rather than inventing any missing securities residual. */
export function auditYenEquity(g:Game):EquityAudit {
  const e=g.economy,home=g.companies.length,stocks=e.exchange;
  if(g.moneyUnit!=="JPY"||g.homeView||!g.book||!stocks||
      !Array.isArray(e.firms)||!Array.isArray(e.investors)||
      stocks.length!==home+1||e.firms.length!==home||
      new Set(stocks).size!==stocks.length||new Set(e.investors).size!==e.investors.length)
    throw Error("円株式の正本世界または所有者が不正です");
  const books=[...e.firms.map(f=>f.book),g.book];
  if(new Set(books).size!==books.length||books.some(b=>b.moneyUnit!=="JPY"))
    throw Error("株式帳簿の重複または金額単位が不正です");
  const ledgerRows=books.flatMap(b=>[b.balance,b.delta]);
  if(new Set(ledgerRows).size!==ledgerRows.length)
    throw Error("株式帳簿の残高・当期仕訳配列が重複しています");
  if(g.cash!==g.book.balance[A.Cash]||g.debt!==subtractMoney(-g.book.balance[A.Loan],nonnegative(g.book.internalDebt??0)))
    throw Error("本社の現金または債務が帳簿と不一致です");
  const securities=Array(home+1).fill(0) as number[],internal=Array(home+1).fill(0) as number[];
  const holdingRefs=new Set<Holding>(),fundRefs=new Set<number[]>();
  for(const [issuer,x] of stocks.entries()){
    checkOwnership(x,e.investors.length,home,issuer);
    if(fundRefs.has(x.funds))throw Error("投資家保有配列が重複しています");
    fundRefs.add(x.funds);
    for(const [key,h] of Object.entries(x.holders)){
      if(holdingRefs.has(h))throw Error("株式保有原本が重複しています");
      holdingRefs.add(h);
      securities[+key]=addMoney(securities[+key],h.cost);
    }
  }
  for(const [i,v] of e.investors.entries()){
    nonnegative(v.budget);
    if(nonnegative(v.shares)!==stocks[home].funds[i])
      throw Error("投資家の本社株式保有表示と正本が不一致です");
  }
  const loans=new Set<string>();
  for(const l of g.group?.loans??[]){
    const a=idWithin(l.from,home+1),b=idWithin(l.to,home+1),key=a+":"+b;
    if(a===b||loans.has(key))throw Error("株式帳簿の内部貸付が不正です");
    loans.add(key);
    const n=nonnegative(l.amount);
    securities[a]=addMoney(securities[a],n);
    internal[b]=addMoney(internal[b],n);
  }
  for(const [i,b] of books.entries()){
    if(b.balance.length!==A.Count||b.delta.length!==A.Count||sumMoney(b.balance)!==0||sumMoney(b.delta)!==0)
      throw Error("株式帳簿の貸借が不一致です");
    if(nonnegative(b.balance[A.Securities])!==securities[i]||
        nonnegative(b.internalDebt??0)!==internal[i]||
        nonnegative(-b.balance[A.Loan])<internal[i])
      throw Error("株式保有原価・既知貸付とSecurities/Loan元帳が不一致です");
  }
  return {books,securities,stocks};
}
/** Proportional acquisition cost is rounded once. The final sale consumes
 * all residual basis, including 1 yen not yet allocated to earlier sales. */
function soldHolding(b:Book,h:Holding,qty:number,amount:number) {
  checkHolding(h);
  if(qty>h.qty)throw Error("法人の保有株数が不足しています");
  const basis=qty===h.qty?h.cost:mulDivMoney(h.cost,qty,h.qty,"round");
  const realized=subtractMoney(amount,basis);
  if(realized>=0){
    post(b,A.Cash,A.Securities,basis);
    post(b,A.Cash,A.Gain,realized);
  }else{
    // No need for an oversized temporary cash receipt when selling at a loss.
    post(b,A.Cash,A.Securities,amount);
    post(b,A.Gain,A.Securities,-realized);
  }
  h.qty=subtractMoney(h.qty,qty);
  h.cost=subtractMoney(h.cost,basis);
  h.realized=addMoney(h.realized,realized);
  checkHolding(h);
  return basis;
}
function key(p:EquityParty) {
  if(p.kind==="founder")return "founder";
  if(p.kind!=="fund"&&p.kind!=="company")throw Error("不明な株式取引当事者です");
  return p.kind+":"+p.id;
}
function blocked(g:Game,id:number,target:number,stocks:Stock[]){
  const graph=ownershipGraph(stocks);
  if(wouldCreateOwnershipCycle(graph,id,target))return true;
  const home=g.companies.length;
  if(id!==(g.controlledId??home)){
    for(const root of [g.controlledId??home,home]){
      let cursor:number|undefined=root;const seen=new Set<number>();
      while(cursor!=null&&!seen.has(cursor)){
        if(cursor===target)return true;
        seen.add(cursor);cursor=graph.parent.get(cursor);
      }
    }
  }
  return false;
}
interface BookPatch {book:Book;draft:Book;securities:number}
export function settleYenEquityTransfer(g:Game,o:YenEquityTransfer) {
  const audit=auditYenEquity(g),home=g.companies.length,e=g.economy;
  const issuer=idWithin(o.issuer,home+1),x=audit.stocks[issuer],ownBook=audit.books[issuer];
  if(ownBook.failed!=null||ownBook.closed)throw Error("倒産または閉鎖企業の株式です");
  const terms={issued:x.issued,lot:x.lot??1};
  assertYenStockPrice(terms,o.price);
  if(!Array.isArray(o.buys)||!Array.isArray(o.sells)||!o.buys.length||!o.sells.length)
    throw Error("株式の買手または売手がありません");
  const seen=new Set<string>();
  for(const l of [...o.buys,...o.sells]){
    positive(l.quantity);
    const k=key(l.party);
    if(seen.has(k))throw Error("株式取引当事者の重複です");
    seen.add(k);
    if(l.party.kind==="fund")idWithin(l.party.id,e.investors.length);
    if(l.party.kind==="company"){
      const id=idWithin(l.party.id,home+1);
      if(id===issuer)throw Error("自己株式は資本操作で処理してください");
      const b=audit.books[id];
      if(b.failed!=null||b.closed)throw Error("株式取引法人は倒産または閉鎖済みです");
    }
  }
  const quantity=sumMoney(o.buys.map(l=>l.quantity));
  if(quantity!==sumMoney(o.sells.map(l=>l.quantity))||quantity>x.issued-x.treasury)
    throw Error("株式売買の総数量が一致しません");
  const amount=yenStockAmount(terms,o.price,quantity);
  const next:Stock={...x,funds:x.funds.slice(),holders:{...x.holders}};
  const patches=new Map<number,BookPatch>(),wallets=new Map<number,number>();
  let transferredBasis=0;
  function draft(id:number) {
    const book=audit.books[id],d={...book,balance:book.balance.slice(),delta:book.delta.slice()};
    const p={book,draft:d,securities:audit.securities[id]};
    patches.set(id,p);return p;
  }
  for(const l of o.sells){
    const p=l.party,n=l.quantity,v=yenStockAmount(terms,o.price,n);
    if(p.kind==="founder"){
      if(n>next.founder)throw Error("創業者の保有株数が不足しています");
      next.founder=subtractMoney(next.founder,n);
      next.founderCash=addMoney(next.founderCash,v);
    }else if(p.kind==="fund"){
      if(n>next.funds[p.id])throw Error("投資家の保有株数が不足しています");
      next.funds[p.id]=subtractMoney(next.funds[p.id],n);
      wallets.set(p.id,addMoney(e.investors[p.id].budget,v));
    }else{
      const h=next.holders[p.id];
      if(!h)throw Error("法人の保有株数が不足しています");
      const change={...h},patch=draft(p.id);
      const basis=soldHolding(patch.draft,change,n,v);
      patch.securities=subtractMoney(patch.securities,basis);
      transferredBasis=addMoney(transferredBasis,basis);
      next.holders[p.id]=change;
    }
  }
  for(const l of o.buys){
    const p=l.party,n=l.quantity,v=yenStockAmount(terms,o.price,n);
    if(p.kind==="founder")throw Error("創業者の買付は未接続です");
    if(p.kind==="fund"){
      const budget=e.investors[p.id].budget;
      if(budget<v)throw Error("投資家の買付資金が不足しています");
      wallets.set(p.id,subtractMoney(budget,v));
      next.funds[p.id]=addMoney(next.funds[p.id],n);
    }else{
      if(blocked(g,p.id,issuer,audit.stocks))throw Error("循環所有・無断の支配移転はできません");
      const h={...(next.holders[p.id]??{qty:0,cost:0,realized:0,income:0})},patch=draft(p.id);
      if(patch.draft.balance[A.Cash]<v)throw Error("法人の買付資金が不足しています");
      post(patch.draft,A.Securities,A.Cash,v);
      patch.securities=addMoney(patch.securities,v);
      h.qty=addMoney(h.qty,n);h.cost=addMoney(h.cost,v);checkHolding(h);
      next.holders[p.id]=h;
    }
  }
  checkOwnership(next,e.investors.length,home,issuer);
  const cashChanges=[subtractMoney(next.founderCash,x.founderCash),
    ...[...wallets].map(([id,budget])=>subtractMoney(budget,e.investors[id].budget)),
    ...[...patches.values()].map(p=>subtractMoney(p.draft.balance[A.Cash],p.book.balance[A.Cash]))];
  if(sumMoney(cashChanges)!==0)throw Error("株式売買の現金総額が不一致です");
  const mirrors=new Map<number,number>();
  for(const [id,p] of patches){
    if(p.draft.balance[A.Securities]!==p.securities)throw Error("株式取得原価と元帳が不一致です");
    mirrors.set(id,id===home?p.draft.balance[A.Cash]:assets(p.draft.balance,"JPY"));
  }
  // All parties, wallets, ownership and book consequences were preflighted.
  // These entries never touch Plant/equipment observations.
  for(const [id,p] of patches){
    for(let a=0;a<A.Count;a++){p.book.balance[a]=p.draft.balance[a];p.book.delta[a]=p.draft.delta[a];}
    if(id===home)g.cash=mirrors.get(id)!;else e.firms[id].assets=mirrors.get(id)!;
  }
  for(const [id,budget] of wallets)e.investors[id].budget=budget;
  x.funds=next.funds;x.holders=next.holders;x.founder=next.founder;x.founderCash=next.founderCash;
  if(issuer===home)for(const [i,v] of e.investors.entries())v.shares=x.funds[i];
  // Quote/current price/candles and capital/indices are intentionally unchanged.
  return {quantity,amount,transferredBasis};
}
