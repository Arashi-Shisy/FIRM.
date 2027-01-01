import { reweightSectorIndex } from "./sectorIndex";
import {
  A,
  closeBook,
  earnings,
  liabilities,
  post,
  settle,
} from "./accounting";
import { firmState } from "./business";
import { committed } from "./entry";
import { dispose } from "./facilities";
import { finance, refresh } from "./groupControl";
import { invalidateIndex } from "./indexes";
import { indexPosition, reweightStockIndex } from "./stockIndex";
import { bookOf, outstanding, sellHolding } from "./stocks";
import type { Game } from "./types";

// Between weeks only. Never force the sale of a stake or recall a loan from a debtor.
export function closeVoluntarily(g: Game, id: number) {
  const e = g.economy,
    f = e.firms[id],
    business = f?.business,
    m = business?.management;
  if (
    !business ||
    !m?.entry?.closing ||
    business.direct ||
    id === g.controlledId ||
    f.book.failed != null ||
    committed(g, id)
  )
    return false;
  const b = f.book,
    v = b.balance,
    x = e.exchange![id],
    n = outstanding(x);
  const loans = (g.group?.loans ?? []).filter((l) => l.to === id && l.amount);
  const proceeds = b.equipment.reduce(
    (sum, [value]) => sum + Math.floor(value * 0.7),
    0,
  );
  const owners = Object.entries(x.holders).filter(([, h]) => h.qty);
  const shares =
    x.founder +
    x.funds.reduce((s, q) => s + q, 0) +
    owners.reduce((s, [, h]) => s + h.qty, 0);
  if (
    !n ||
    n !== shares ||
    v[A.Securities] ||
    v[A.Unpaid] ||
    e.exchange!.some((y) => y.holders[id]?.qty) ||
    g.group?.moves.some((r) => r.from === id || r.to === id) ||
    g.group?.loans.some((l) => l.from === id && l.amount) ||
    loans.reduce((s, l) => s + l.amount, 0) !== (b.internalDebt ?? 0) ||
    loans.some((l) => bookOf(g, l.from).failed != null) ||
    owners.some(([key]) => bookOf(g, +key).failed != null) ||
    b.equipment.some((l) => !l[2]) ||
    v[A.Cash] + v[A.Receivable] + proceeds <
      liabilities(v) + Math.max(0, Math.floor(earnings(b.delta).ordinary * 0.2))
  )
    return false;
  const before = indexPosition(g, id);
  settle(b);
  const state = firmState(g, id);
  for (const [, , s] of [...b.equipment])
    dispose(state, s!.key, s!.capacity > 10);
  post(b, A.Disposal, A.Inventory, v[A.Inventory]);
  for (const p of Object.values(business.inventory)) {
    p.qty = 0;
    p.book = 0;
    delete p.origins;
    delete p.batches;
    delete p.deferred;
  }
  b.stock = {};
  for (const loan of loans) finance(g, loan.from, id, "repay", loan.amount);
  post(b, A.Loan, A.Cash, -v[A.Loan]);
  const tax = Math.max(0, Math.floor(earnings(b.delta).ordinary * 0.2));
  const amount = v[A.Cash] - tax;
  let remaining = n,
    left = amount;
  function portion(q: number) {
    const value = q === remaining ? left : Math.floor((amount * q) / n);
    remaining -= q;
    left -= value;
    return value;
  }
  for (const [i, q] of x.funds.entries()) e.investors[i].budget += portion(q);
  for (const [key, h] of owners) {
    sellHolding(bookOf(g, +key), h, h.qty, portion(h.qty));
    refresh(g, +key);
  }
  x.founderCash += left;
  x.funds.fill(0);
  x.founder = 0;
  x.treasury = x.issued;
  x.listed = false;
  delete business.listed;
  post(b, A.Capital, A.Retained, -v[A.Capital]);
  post(b, A.Retained, A.Treasury, v[A.Treasury]);
  post(b, A.Retained, A.Cash, amount);
  closeBook(b, g.week);
  b.failed = g.week;
  b.closed = true;
  business.units = [];
  business.groups = [];
  m.entry.stage = "自主廃業";
  delete m.entry.closing;
  m.events.push({
    week: g.week,
    text: "再建を断念し自主廃業。残余財産" + amount + "万円を分配",
  });
  refresh(g, id);
  reweightStockIndex(g, id, before);
  reweightSectorIndex(g, id, before);
  invalidateIndex(g);
  return true;
}
