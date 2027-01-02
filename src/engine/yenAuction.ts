import type {Game} from "./types";
import {auditYenEquity} from "./yenEquityTrade";
import {investorMarket,investorIntents,type InvestorIntent} from "./investors";
import {assertYenStockPrice,yenStockAmount,yenStockOrderTarget,yenStockAuctionPrice} from "./stockPricing";
import {addMoney,subtractMoney,sumMoney} from "./money";

export interface YenAuctionFill {issuer:number;buyer:number;seller:number;price:number;quantity:number;amount:number}
export interface YenAuctionPlan {moneyUnit:"JPY";week:number;orders:InvestorIntent[];fills:YenAuctionFill[];
  budgets:number[];funds:number[][]}
function check(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}
/** Pure plan: validate actual issuer/fund ownership, construct the usual
 * price-time book, reserve each initial wallet once, simulate fills against
 * staged cash and shares. No Game, price, Book, RNG or histories are mutated.
 * Supplied orders are a pure test/validation entry, not an execution API. */
export function planYenAuction(g:Game,w:number,halted:ReadonlySet<number>=new Set(),
  supplied?:readonly InvestorIntent[]):YenAuctionPlan {
  check(g.moneyUnit==="JPY"&&Number.isSafeInteger(w)&&w>=1&&w===g.week,
    "円株式auctionの実週または通貨が不正です");
  const a=auditYenEquity(g),stocks=a.stocks,e=g.economy,count=e.investors.length;
  const stopped=new Set([...halted,...a.books.flatMap((b,id)=>b.failed!=null||b.closed?[id]:[])]);
  const market=investorMarket(stocks,count,w,stopped);
  check(market.moneyUnit==="JPY","円株式auctionの市場単位が不正です");
  if(supplied==null)for(const [id,s] of market.quotes){
    const t=market.terms!.get(id)!;
    check(Number.isFinite(e.demand)&&Number.isFinite(e.rate),"円株式auctionの市況が不正です");
    const news=(s.news??0)*.06;
    const shift=news+(e.demand-100)/1200+(20-e.rate)/500+
      Math.min(.02,s.yield/10)+s.value*(.08-Math.abs(news));
    s.repricing=yenStockOrderTarget(t,s.price,s.price*(1+shift))/s.price-1;
  }
  const orders=(supplied??e.investors.flatMap((v,i)=>investorIntents(market,v,i,e.capitalSeed??0,w)))
    .map(o=>({...o}));
  const wallets=e.investors.map(v=>v.budget),funds=stocks.map(x=>x.funds.slice());
  const reserve=Array(count).fill(0) as number[],seen=new Set<string>();
  type Order=InvestorIntent&{sequence:number};
  const books=new Map<number,{buy:Order[];sell:Order[]}>();
  for(const [sequence,o] of orders.entries()){
    const {investor:i,target:id,side,limit,qty}=o,t=market.terms?.get(id);
    check(Number.isSafeInteger(i)&&i>=0&&i<count&&Number.isSafeInteger(id)&&t&&
      market.quotes.has(id)&&!stopped.has(id)&&(side==="buy"||side==="sell")&&Number.isFinite(o.score)&&
      Number.isSafeInteger(qty)&&qty>0&&qty<=1000000&&qty<=t.issued,
      "円株式auction注文または数量が不正です");
    assertYenStockPrice(t,limit);
    const key=i+":"+id;
    check(!seen.has(key),"同一投資家と銘柄の重複注文は禁止です");
    seen.add(key);
    if(side==="buy"){
      reserve[i]=addMoney(reserve[i],yenStockAmount(t,limit,qty));
      check(reserve[i]<=wallets[i],"円株式auctionの買付資金予約が不足しています");
    }else check(qty<=funds[id][i],"円株式auctionの売却保有株数が不足しています");
    let book=books.get(id);if(!book)books.set(id,book={buy:[],sell:[]});
    book[side].push({...o,sequence});
  }
  const fills:YenAuctionFill[]=[];
  for(const [id,{buy,sell}] of books){
    const ref=stocks[id].price,t=market.terms!.get(id)!;
    buy.sort((a,b)=>b.limit-a.limit||a.sequence-b.sequence);
    sell.sort((a,b)=>a.limit-b.limit||a.sequence-b.sequence);
    let i=0,j=0;
    while(i<buy.length&&j<sell.length){
      const bid=buy[i],ask=sell[j];
      if(bid.limit<ask.limit)break;
      const price=yenStockAuctionPrice(t,ref,bid.limit,ask.limit);
      if(price>bid.limit||price<ask.limit)break;
      const buyer=bid.investor,seller=ask.investor,
        available=Math.min(bid.qty,Math.floor(wallets[buyer]/price)),
        offered=Math.min(ask.qty,funds[id][seller]);
      if(!available||buyer===seller){i++;continue;}
      if(!offered){j++;continue;}
      const qty=Math.min(available,offered),amount=yenStockAmount(t,price,qty);
      wallets[buyer]=subtractMoney(wallets[buyer],amount);
      wallets[seller]=addMoney(wallets[seller],amount);
      funds[id][buyer]=addMoney(funds[id][buyer],qty);
      funds[id][seller]=subtractMoney(funds[id][seller],qty);
      bid.qty=subtractMoney(bid.qty,qty);ask.qty=subtractMoney(ask.qty,qty);
      check(wallets[buyer]>=0&&funds[id][seller]>=0&&qty>0,"円株式auctionの資金と株数が不一致です");
      if(!bid.qty)i++;
      if(!ask.qty)j++;
      check(fills.length<0xffffffff,"円株式auctionの約定容量が不足しています");
      fills.push({issuer:id,buyer,seller,price,quantity:qty,amount});
    }
  }
  check(sumMoney(wallets.map((v,i)=>subtractMoney(v,e.investors[i].budget)))===0,
    "円株式auctionの全現金差額が不一致です");
  for(const [id,row] of funds.entries())
    check(sumMoney(row)===sumMoney(stocks[id].funds),"円株式auctionの全投資家保有数が不一致です");
  return {moneyUnit:"JPY",week:w,orders,fills,budgets:wallets,funds};
}
