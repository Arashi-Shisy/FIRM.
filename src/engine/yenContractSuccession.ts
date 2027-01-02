import { A } from "./accounting";
import { addMoney, multiplyMoney, sumMoney } from "./money";
import { lines } from "./portfolio";
import type { Contract } from "./contracts";
import type { Game } from "./types";

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("契約承継の精算・履行履歴または契約番号が不正です");
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function verifyCurrentYenContract(g: Game, c: Contract) {
  const w = g.week,
    history = c.history ?? [],
    elapsed = c.start == null ? 0 : w - c.start;
  check(
    natural(c.id) &&
      c.id > 0 &&
      natural(c.opened) &&
      c.opened <= w &&
      natural(c.term) &&
      c.term > 0 &&
      Number.isFinite(c.trust) &&
      natural(c.due) &&
      natural(c.delivered) &&
      natural(c.amount) &&
      Number.isSafeInteger(c.profit) &&
      typeof c.credit === "boolean" &&
      c.misses &&
      Object.values(c.misses).every(natural),
  );
  if (c.start == null || c.end == null)
    check(c.start == null && c.end == null && c.status === "pending");
  else
    check(
      natural(c.start) &&
        natural(c.end) &&
        c.start >= c.opened &&
        c.end >= w &&
        BigInt(c.end) - BigInt(c.start) + 1n === BigInt(c.term),
    );
  for (const id of [c.buyer, c.seller]) {
    const b = id === g.companies.length ? g.book : g.economy.firms[id]?.book;
    check(
      natural(id) && b?.moneyUnit === "JPY" && !b.closed && b.failed == null,
    );
  }
  if (!c.due) {
    check(
      c.last == null &&
        !history.length &&
        !c.delivered &&
        !c.amount &&
        !c.profit &&
        !Object.keys(c.misses).length &&
        (c.status === "pending" ? elapsed <= 0 : elapsed === 0),
    );
    return;
  }
  check(
    c.status === "active" &&
      elapsed > 0 &&
      c.due === multiplyMoney(elapsed, c.count) &&
      c.delivered <= c.due &&
      c.amount === multiplyMoney(c.delivered, c.price) &&
      sumMoney(Object.values(c.misses)) === c.due - c.delivered &&
      history.length === Math.min(13, elapsed) &&
      history.every(
        (h, i) =>
          h.week === w - history.length + i &&
          natural(h.delivered) &&
          natural(h.missing) &&
          addMoney(h.delivered, h.missing) === c.count,
      ) &&
      c.last === history.at(-1)?.delivered,
  );
  const recent = sumMoney(history.map((h) => h.delivered));
  check(
    recent <= c.delivered &&
      c.delivered - recent <= multiplyMoney(elapsed - history.length, c.count),
  );
}

export function verifySuccession(g: Game, c: Contract) {
  verifyCurrentYenContract(g, c);
  if (!c.due) {
    check(!c.credit);
    return;
  }
  // The ledger has aggregate credit balances. A nonzero balance cannot be
  // attributed reliably to a particular contract, so require both cleared.
  for (const id of [c.buyer, c.seller]) {
    const b = id === g.companies.length ? g.book : g.economy.firms[id]?.book;
    check(
      b?.moneyUnit === "JPY" &&
        !b.closed &&
        b.failed == null &&
        b.balance[A.Receivable] === 0 &&
        b.balance[A.Payable] === 0 &&
        b.balance[A.Unpaid] === 0,
    );
  }
}

// Called on the isolated draft before SKU remapping. Keep the original
// legal party, SKU and all historical amounts on the closed contract.
export function succeedContracts(g: Game, selected: ReadonlySet<number>) {
  const e = g.economy,
    ids = new Set(selected),
    replace = new Map<number, number>();
  const settled = e.contracts.filter((c) => ids.has(c.id) && c.due > 0);
  if (!settled.length) return ids;
  let sequence = e.sequence ?? 0;
  check(
    natural(sequence) &&
      new Set(e.contracts.map((c) => c.id)).size === e.contracts.length,
  );
  for (const c of e.contracts) {
    check(natural(c.id));
    sequence = Math.max(sequence, c.id);
  }
  for (const old of settled) {
    const id = (sequence = addMoney(sequence, 1));
    const next: Contract = {
      id,
      owner: old.owner,
      buyer: old.buyer,
      seller: old.seller,
      item: old.item,
      sku: old.sku,
      ...(old.selection ? { selection: structuredClone(old.selection) } : {}),
      price: old.price,
      count: old.count,
      credit: old.credit,
      opened: g.week,
      status: "active",
      start: g.week,
      end: old.end,
      term: old.end! - g.week + 1,
      due: 0,
      delivered: 0,
      amount: 0,
      profit: 0,
      misses: {},
      trust: old.trust,
    };
    if (old.negotiated != null) next.negotiated = old.negotiated;
    old.status = "closed";
    old.reason = "再編により契約 #" + id + " へ承継";
    if (old.selection) old.selection = structuredClone(old.selection);
    e.contracts.push(next);
    replace.set(old.id, id);
    ids.delete(old.id);
    ids.add(id);
  }
  e.sequence = sequence;
  const destinations = new Set(replace.values());
  for (const office of [...e.firms.map((f) => f.business!), g])
    for (const u of office.units)
      for (const line of [...lines(u.task), ...lines(u.vacancy)]) {
        if (line.contractId == null) continue;
        const id = replace.get(line.contractId);
        if (id != null) {
          if (line.label === "継続契約 #" + line.contractId)
            line.label = "継続契約 #" + id;
          line.contractId = id;
        } else check(!destinations.has(line.contractId));
      }
  return ids;
}

// Only the owner's assigned desk can consent. Any third party's current
// desk must also point to the same legal pair before it can be redirected.
export function transferContractParties(
  g: Game,
  ids: ReadonlySet<number>,
  from: number,
  to: number,
) {
  if (!ids.size) return;
  const byId = new Map<number, Contract>();
  for (const c of g.economy.contracts)
    if (ids.has(c.id)) {
      check(
        !byId.has(c.id) &&
          c.owner === from &&
          (c.seller === from || c.buyer === from),
      );
      c.owner = to;
      if (c.seller === from) c.seller = to;
      else c.buyer = to;
      check(c.seller !== c.buyer);
      byId.set(c.id, c);
    }
  check(byId.size === ids.size);
  for (const [id, office] of [
    ...g.economy.firms.map((f) => f.business!),
    g,
  ].entries())
    for (const u of office.units)
      for (const line of [...lines(u.task), ...lines(u.vacancy)]) {
        if (line.contractId == null) continue;
        const c = byId.get(line.contractId);
        if (!c) continue;
        const other = line.buy ? c.seller : c.buyer;
        check(
          id === (line.buy ? c.buyer : c.seller) &&
            line.company === (other === to ? from : other) &&
            line.item === (line.buy ? c.item : c.sku),
        );
        line.company = other;
      }
}
