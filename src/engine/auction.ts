import {
  investorMarket,
  investorIntents,
  type InvestorIntent,
} from "./investors";
import { stockOrderTarget, stockAuctionPrice } from "./stockPricing";
import type { Economy } from "./economy";

export function clearMarket(
  e: Economy,
  w: number,
  halted: Set<number>,
  settle: (id: number, price: number, qty: number) => void,
) {
  const stocks = e.exchange!;
  if(stocks.some(x=>x.moneyUnit==="JPY"))throw Error("円株式auctionの実決済は未接続です");
  let fills = 0;
  const market = investorMarket(stocks, e.investors.length, w, halted);
  for (const s of market.quotes.values()) {
    const news = (s.news ?? 0) * 0.06;
    const shift =
      news +
      (e.demand - 100) / 1200 +
      (20 - e.rate) / 500 +
      Math.min(0.02, s.yield / 10) +
      s.value * (0.08 - Math.abs(news));
    s.repricing =
      stockOrderTarget(s.price, s.price * (1 + shift)) / s.price - 1;
  }
  const books = new Map<
    number,
    { buy: InvestorIntent[]; sell: InvestorIntent[] }
  >();
  e.investors.forEach((v, i) => {
    for (const o of investorIntents(market, v, i, e.capitalSeed ?? 0, w)) {
      let book = books.get(o.target);
      if (!book) books.set(o.target, (book = { buy: [], sell: [] }));
      book[o.side].push(o);
    }
  });
  for (const [id, { buy, sell }] of books) {
    const x = stocks[id],
      ref = x.price;
    buy.sort((a, b) => b.limit - a.limit);
    sell.sort((a, b) => a.limit - b.limit);
    let i = 0,
      j = 0;
    while (i < buy.length && j < sell.length) {
      const bid = buy[i],
        ask = sell[j];
      if (bid.limit < ask.limit) break;
      const price = stockAuctionPrice(ref, bid.limit, ask.limit);
      if (price > bid.limit) break;
      if (price < ask.limit) break;
      const buyer = e.investors[bid.investor],
        seller = e.investors[ask.investor];
      const available = Math.min(bid.qty, Math.floor(buyer.budget / price));
      const offered = Math.min(ask.qty, x.funds[ask.investor]);
      if (!available || buyer === seller) {
        i++;
        continue;
      }
      if (!offered) {
        j++;
        continue;
      }
      const qty = Math.min(available, offered);
      buyer.budget -= price * qty;
      seller.budget += price * qty;
      x.funds[bid.investor] += qty;
      x.funds[ask.investor] -= qty;
      if (!(bid.qty -= qty)) i++;
      if (!(ask.qty -= qty)) j++;
      settle(id, price, qty);
      fills++;
    }
  }

  return fills;
}
