import { assets, liabilities } from "./accounting";
import type { Company } from "./business";
import { customerKey, indexFor } from "./indexes";

export function customer(
  seller: Company,
  buyer: Company,
  item: number,
  sku: number,
  price: number,
) {
  const lookup = indexFor(seller.state);
  const r = lookup.regulars.get(customerKey(seller.id, buyer.id, item));
  const record = lookup.performance.get("b/" + buyer.id + "/" + item);
  const delivery = record?.due ? record.done / record.due : 1;
  const b = buyer.state.book!.balance;
  const credit = Math.max(0, 1 - liabilities(b) / Math.max(1, assets(b)));
  const margin = (price - (seller.state.items[sku].cost ?? price)) / price;
  const regular =
    (r?.weeks ?? 0) >= 3 && credit >= 0.2 && delivery >= 0.5 && margin >= -0.1;
  const score =
    (r?.weeks ?? 0) +
    Math.log2(1 + (r?.qty ?? 0)) +
    4 * (delivery + credit + margin);
  return { regular, score };
}

export type Bid = {
  seller: number;
  buyer: number;
  item: number;
  sku?: number;
  stock: number;
  want: number;
  regular: boolean;
  score: number;
};
type Request = Generator<Bid, void, number>;

// Advance each portfolio line one partner at a time. All offers for the same
// round are visible before any inventory or points are committed.
export function allocateOrders(requests: Request[], week: number) {
  let pending = requests.map((job) => ({ job, next: job.next() }));
  while (pending.length) {
    const bids: (Bid & { job: Request; cap: number })[] = [];
    const groups = new Map<string, typeof bids>();
    for (const { job, next } of pending) {
      if (next.done) continue;
      const bid = { ...next.value, job, cap: next.value.want };
      const key = bid.seller + "/" + (bid.sku ?? bid.item);
      const group = groups.get(key) ?? [];
      group.push(bid);
      groups.set(key, group);
      bids.push(bid);
    }
    // One open round in five for customers without history, including startups.
    const priority = (b: Bid) =>
      (b.regular !== ((week + b.seller + b.item) % 5 === 0) ? 100 : 0) +
      b.score;
    bids.sort((a, b) => priority(b) - priority(a));
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const seen = new Set<number>();
      let weight = 0;
      for (const b of group) {
        if (seen.has(b.buyer)) continue;
        seen.add(b.buyer);
        weight += b.want * (b.regular ? 2 : 1);
      }
      if (seen.size < 2) continue;
      for (const b of group)
        b.cap = Math.min(
          b.want,
          Math.ceil((b.stock * b.want * (b.regular ? 2 : 1)) / weight),
        );
    }
    pending = bids.map((b) => ({ job: b.job, next: b.job.next(b.cap) }));
  }
}
