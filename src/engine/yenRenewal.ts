import type { Game } from "./types";
import type { Company } from "./business";
import type { Contract } from "./contracts";
import { lines } from "./portfolio";
import { addMoney, subtractMoney, transactionAmount } from "./money";

// Both desks must belong to independent policy companies. Keep settled
// contracts intact, including prices, parties and all prior outcomes.
export function renewPolicyContracts(
  g: Game,
  all: Company[],
  scope: ReadonlySet<number>,
) {
  const e = g.economy;
  const due = e.contracts.filter(
    (d) => d.status === "expired" && d.end === g.week,
  );
  if (!due.length) return;
  const replacements = new Map<number, number>(),
    funds = all.map((c) => c.state.cash);
  let sequence = e.sequence ?? 0;
  for (const d of e.contracts) sequence = Math.max(sequence, d.id);
  for (const d of due) {
    const { seller, buyer, price, term, sku, item, owner, count } = d;
    if (
      [seller, buyer].some(
        (id) =>
          id >= g.companies.length ||
          scope.has(id) ||
          all[id].controller !== "policy" ||
          all[id].state.book!.failed != null ||
          all[id].state.book!.closed,
      )
    )
      continue;
    if (
      !d.last ||
      d.profit <= 0 ||
      !d.delivered ||
      d.credit ||
      d.internal ||
      d.selection
    )
      continue;
    const cost = transactionAmount(price, count);
    if (cost > funds[buyer]) continue;
    const peer = all[buyer].state;
    if ((peer.items[item].qty ?? 0) > count * 2) continue;
    if (
      ![seller, buyer].every((id) =>
        all[id].state.units.some(
          (u) =>
            u.ids.length && lines(u.task).some((t) => t.contractId === d.id),
        ),
      )
    )
      continue;
    const next: Contract = {
      id: (sequence = addMoney(sequence, 1)),
      seller,
      buyer,
      price,
      term,
      sku,
      item,
      owner,
      count,
      credit: false,
      status: "pending",
      opened: g.week,
      amount: 0,
      delivered: 0,
      profit: 0,
      due: 0,
      misses: {},
      trust: d.trust,
    };
    funds[buyer] = subtractMoney(funds[buyer], cost);
    replacements.set(d.id, next.id);
    e.contracts.push(next);
  }
  if (!replacements.size) return;
  e.sequence = sequence;
  for (const c of all)
    for (const u of c.state.units)
      for (const t of lines(u.task)) {
        if (t.contractId == null) continue;
        const next = replacements.get(t.contractId);
        if (next == null) continue;
        t.contractId = next;
        t.label = "継続契約 #" + next;
      }
}
