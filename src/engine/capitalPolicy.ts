import { firmState } from "./business";
import { estimate } from "./facilities";
import { A, earnings } from "./accounting";
import type { Game } from "./types";
import { listingFor } from "./economy";
import {
  ipoReference,
  quoteStock,
  owner,
  outstanding,
  type Offer,
} from "./stocks";
type Proposal = {
  id: number;
  command:
    | Offer
    | { type: "issue" | "ipo"; qty: number; price: number }
    | { type: "buyback" | "dividend"; qty: number };
};

// Review only recurring supply links, comparing the stake with one year's
// external purchases and the cost of setting up production internally.
function suppliers(g: Game) {
  const ids = new Map(g.companies.map((v, i) => [v.name, i]));
  const links = new Map<
    number,
    Map<
      string,
      {
        target: number;
        item: number;
        qty: number;
        amount: number;
        weeks: Set<number>;
      }
    >
  >();
  for (const t of g.economy.trades) {
    const buyer = ids.get(t.to),
      target = ids.get(t.from);
    if (
      buyer == null ||
      target == null ||
      !t.amount ||
      buyer === target ||
      !g.items[t.item]
    )
      continue;
    let list = links.get(buyer);
    if (!list) links.set(buyer, (list = new Map()));
    const key = target + "/" + t.item;
    let row = list.get(key);
    if (!row)
      list.set(
        key,
        (row = { target, item: t.item, qty: 0, amount: 0, weeks: new Set() }),
      );
    row.qty += t.qty;
    row.amount += t.amount;
    row.weeks.add(t.week);
  }
  return links;
}
export function* proposals(g: Game, week: number): Generator<Proposal> {
  if(g.moneyUnit==="JPY"||g.economy.exchange?.some(x=>x.moneyUnit==="JPY"))
    throw Error("円法人資本policyは未接続です");
  if (week <= 1 || week % 13 !== 1) return;
  const e = g.economy,
    stocks = e.exchange!,
    links = suppliers(g);
  for (const [id, f] of e.firms.entries()) {
    const x = stocks[id],
      b = f.book,
      m = f.business?.management;
    if (
      id === owner(g) ||
      f.business?.direct ||
      !f.business ||
      b.failed != null ||
      !b.quarters.length
    )
      continue;
    const quarter = b.quarters.at(-1)!,
      { sales, net } = earnings(quarter);
    if (net <= 0 || sales <= 0) continue;
    const n = outstanding(x),
      cash = b.balance[A.Cash],
      style = f.ceo.strategy;
    const expanding =
      m?.project ||
      Object.values(m?.targets ?? {}).some((t) => t.action === "拡大");
    const growth = style === "成長投資" || style === "技術重視";
    const reserve =
      Math.max(100, (sales - net) * (style === "堅実経営" ? 1 : 0.6)) -
      b.balance[A.Payable] -
      b.balance[A.Unpaid];
    const investment =
      expanding || growth
        ? Math.max(0, b.balance[A.Plant] * 0.25) + sales * (growth ? 1 : 0.5)
        : 0;
    const free = cash - Math.max(reserve, f.business.reserve ?? 0) - investment;
    const liquid = x.funds.reduce((n, q) => n + q, 0);
    if (
      investment &&
      free < 0 &&
      (x.listed
        ? liquid > 0
        : listingFor(g, id).every(([, v, min]) => v >= min))
    ) {
      const ref = x.listed ? Math.round(x.price) : ipoReference(g, id),
        price = Math.max(1, Math.round(ref * 0.95));
      const qty = Math.min(
        Math.floor(n * (growth ? 0.2 : 0.1)),
        Math.ceil(-free / price),
        1000000 - x.issued,
      );
      if (qty > 0 && price >= Math.ceil(ref * 0.7)) {
        yield { id, command: { type: x.listed ? "issue" : "ipo", qty, price } };
        continue;
      }
    }
    if (free <= 0) continue;
    const partner = [...(links.get(id)?.values() ?? [])]
      .filter(
        (t) =>
          t.weeks.size >= 6 &&
          e.firms[t.target].book.failed == null &&
          !stocks[t.target].holders[id]?.qty,
      )
      .sort((a, b) => b.amount - a.amount)[0];
    if (
      partner &&
      style !== "堅実経営" &&
      b.balance[A.Securities] < cash * 0.3
    ) {
      const { target, item, qty, amount } = partner,
        y = stocks[target];
      const internal =
        estimate(firmState(g, id), item, Math.ceil(qty / 13)).total * qty;
      const price = Math.ceil(
        (y.listed ? y.price : ipoReference(g, target)) * 1.3,
      );
      const limit = Math.min(free * 0.3, Math.min(amount, internal) * 4);
      const majority = Math.floor(outstanding(y) / 2) + 1;
      const count =
        !y.listed && growth && outstanding(y) * price <= limit
          ? outstanding(y)
          : majority * price <= limit
            ? majority
            : Math.ceil(outstanding(y) * 0.2);
      if (count * price <= limit && price <= 1000000) {
        yield {
          id,
          command: {
            type: "acquire",
            target,
            qty: count,
            minimum: count,
            price,
          },
        };
        continue;
      }
    }
    if (!x.listed || !x.report || x.report.annual <= 0) continue;
    const budget = Math.min(free * 0.1, net * (growth ? 0.15 : 0.35));
    if (
      liquid > n * 0.25 &&
      x.price < 0.8 * ipoReference(g, id) &&
      budget >= quoteStock(x, true, week) &&
      n > 1
    )
      yield { id, command: { type: "buyback", qty: 1 } };
    else if (budget >= n && -b.balance[A.Retained] - b.delta[A.Dividend] >= n)
      yield { id, command: { type: "dividend", qty: 1 } };
  }
}
