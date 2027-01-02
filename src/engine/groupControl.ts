import { requirePlayableMoneyWorld } from "./money";
import {absorbYenLeaf} from "./yenAbsorption";
import {establishYenSubsidiary} from "./yenFormationInventory";
import {yenGroupLoan,yenGroupCapital} from "./yenGroupFinance";
import { A, assets, post, carrying } from "./accounting";
import { firmState } from "./business";
import { groupAuthority } from "./groupManagement";
import { ownershipGraph } from "./ownership";
import { detach, leaveFirm } from "./careers";
import {
  ipoReference,
  bookOf,
  distribute,
  outstanding,
  stockOrder,
  nativeGroupSale,
} from "./stocks";
import { indexPosition, reweightStockIndex } from "./stockIndex";
import type { Game } from "./types";
import { lines } from "./portfolio";
import { internalDeal } from "./contracts";
import { reorganize, type Allocation } from "./restructure";
import type { ReorganizationDraft } from "./reorganization";
import { syncGroup, absorbPeriod } from "./consolidation";

export interface GroupState {
  moneyUnit?: "JPY";
  focus?: number;
  loans: { from: number; to: number; amount: number }[];
  moves: {
    from: number;
    to: number;
    person: number;
    until: number;
    project?: string;
  }[];
  basis: Record<
    number,
    {
      moneyUnit?: "JPY";
      acquiredUnits?: number;
      acquiredOutstanding?: number;
      acquiredCost?: number;
      formationNoncash?: {inventory:number;plant:number};
      parent: number;
      week: number;
      net: number;
      cost: number;
      ratio: number;
      goodwill: number;
      opening: number[];
      realized: number;
      legacy?: boolean;
    }
  >;
  rows: import("./consolidation").GroupReport[];
  absorbedPL?: { sales: number; operating: number; net: number };
  mergedGoodwill?: number;
  absorption?: import("./yenAbsorption").YenAbsorption;
  minorityCash?: number;
  exitCash?: number;
  /** Actual native loss of direct control, pending this week’s close. */
  formationNoncash?: {week:number;from:number;to:number;cash:number;inventory:number;plant:number;
    lines:{sku:number;quantity:number;cost:number;deferred:number;right?:true;destinationSku?:number}[];equipment?:import("./yenFormationEquipment").FormationEquipmentFact[]}[];
  exits?: {id:number;parent:number;listed:boolean;week:number;cash:number;net:number;cost:number;goodwill:number;
    priorQty:number;outstanding:number;soldQty:number;soldBasis:number;amount:number;priorRealized:number;gain:number;adjustment:number}[];
  exitGain?: number;
  noncash?: { operating: number; investing: number; financing: number };
  capital?: number;
  sales: number;
  credit: number;
  income: number;
  previousMargin: number;
}
export function ledger(g: Game): GroupState {
  requirePlayableMoneyWorld(g);
  return (g.group ??= {
    loans: [],
    moves: [],
    basis: {},
    rows: [],
    sales: 0,
    credit: 0,
    income: 0,
    previousMargin: 0,
  });
}
export const policies = [
  "成長投資",
  "技術重視",
  "堅実経営",
  "販路重視",
  "価格競争",
];
export type GroupCommand = { type: "groupAction" } & (
  | {
      action: "reorganize";
      draft: ReorganizationDraft;
      allocation?: Allocation;
    }
  | { action: "mode"; id: number; direct: boolean }
  | { action: "focus"; id: number }
  | { action: "policy"; id: number; policy: string; reserve: number }
  | { action: "ceo"; id: number; person: number }
  | {
      action: "fund" | "loan" | "repay" | "dividend" | "sell";
      id: number;
      amount: number;
    }
  | {
      action: "transfer" | "second" | "research";
      id: number;
      person: number;
      reverse?: boolean;
      term?: number;
      unit?: number;
    }
  | {
      action: "contract";
      id: number;
      reverse?: boolean;
      unit: number;
      line: number;
      count: number;
      pricing: "cost" | "market" | "custom";
      price: number;
      term: number;
    }
);
export function ensure(
  v: unknown,
  text = "対象と条件を確認してください",
): asserts v {
  if (!v) throw Error(text);
}
export function access(g: Game, target: number, root = g.companies.length) {
  const stocks = g.economy.exchange!,
    stopped = new Set(
      g.economy.firms.flatMap((f, i) => (f.book.failed != null || (g.moneyUnit==="JPY"&&(f.book.closed||f.business?.absorbed)) ? [i] : [])),
    );
  if (g.book?.failed != null||(g.moneyUnit==="JPY"&&g.book?.closed)) stopped.add(g.companies.length);
  return groupAuthority(stocks, ownershipGraph(stocks), root, target, stopped);
}
export function directView(g: Game, id = g.group?.focus) {
  requirePlayableMoneyWorld(g);
  if (id == null) return g;
  const b = g.economy.firms[id]?.business;
  ensure(b?.direct && access(g, id).mayDirect, "直接経営の権限がありません");
  const v = firmState(g, id);
  v.controlledId = id;
  v.homeView = { name: g.name, items: g.items };
  const jobs = new Map(
      b.units.flatMap((u) => u.ids.map((i) => [i, u.name] as const)),
    ),
    known = new Set(b.known);
  v.people = g.people.map((p, i) => ({
    ...p,
    hired:
      v.economy.profiles[i].employer === id &&
      v.economy.profiles[i].executive == null,
    known: known.has(i),
    unit: jobs.get(i) ?? null,
  }));
  const f = g.economy.firms[id];
  v.history = f.history.flatMap((r) => {
    const delta = f.book.weeks.find((d) => d[A.Count] === r.week);
    if (!delta) return [];
    const cash =
      f.book.balance[A.Cash] -
      f.book.delta[A.Cash] -
      f.book.weeks
        .filter((d) => d[A.Count] > r.week)
        .reduce((n, d) => n + d[A.Cash], 0);
    return [
      {
        ...r,
        cash,
        net: r.profit,
        stock: r.price,
        interest: delta[A.Interest],
        wages: delta[A.Wages],
        log: [],
      },
    ];
  });
  return v;
}
export function revoke(g: Game) {
  requirePlayableMoneyWorld(g);
  if (!g.group && !g.economy.firms.some((f) => f.business?.direct)) return;
  for (const [i, f] of g.economy.firms.entries()) {
    const b = f.business;
    if (!b?.direct && b?.reserve == null) continue;
    const a = access(g, i);
    if (!a.mayDirect && b.direct) {
      delete b.direct;
      b.groups = b.groups.map((a) => ({
        ...a,
        proposal: undefined,
        delegation: undefined,
      }));
    }
    if (!a.maySupervise) delete b.reserve;
  }
  if (
    g.group?.focus != null &&
    !g.economy.firms[g.group.focus]?.business?.direct
  )
    delete g.group.focus;
}
export function notice(g: Game, ids: number[], text: string) {
  requirePlayableMoneyWorld(g);
  for (const id of ids)
    (g.economy.exchange![id].capitalHistory ??= []).push({
      week: g.week,
      text,
      passive: true,
    });
  (g.news ??= []).unshift({
    key:
      "group:" +
      g.week +
      "/" +
      ids.join("-") +
      "/" +
      g.economy.exchange![ids[0]].capitalHistory!.length,
    week: g.week,
    title: text,
    body: text,
    section: "企業",
    companies: ids,
    relations: [ids.includes(g.companies.length) ? "自社" : "その他"],
    importance: 3,
  });
}
export const title = (g: Game, id: number) => g.companies[id]?.name ?? g.name;
export function refresh(g: Game, id: number) {
  requirePlayableMoneyWorld(g);
  const f = g.economy.firms[id],
    b = bookOf(g, id);
  if (f) {
    f.assets = assets(b.balance);
    f.debt = -b.balance[A.Loan] - (b.internalDebt ?? 0) || 0;
  } else {
    g.cash = b.balance[A.Cash];
    g.debt = -b.balance[A.Loan] - (b.internalDebt ?? 0) || 0;
  }
}
export function employer(g: Game, i: number) {
  return g.people[i]?.hired
    ? g.companies.length
    : g.economy.profiles[i]?.employer;
}
export function movePerson(
  g: Game,
  i: number,
  from: number,
  to: number,
  reason: string,
) {
  requirePlayableMoneyWorld(g);
  const p = g.economy.profiles[i],
    person = g.people[i];
  ensure(
    p && employer(g, i) === from && !p.retired && p.executive == null,
    "所属・兼務を確認してください",
  );
  if (person.hired) detach(g, i);
  else leaveFirm(g, i, from);
  person.hired = to === g.companies.length;
  person.unit = null;
  p.employer = person.hired ? null : to;
  p.career.push(
    "第" +
      g.week +
      "週 " +
      title(g, from) +
      " → " +
      title(g, to) +
      " " +
      reason,
  );
}
export function appoint(g: Game, id: number, i: number, initial = false) {
  requirePlayableMoneyWorld(g);
  const f = g.economy.firms[id],
    p = g.economy.profiles[i];
  ensure(
    p &&
      !p.retired &&
      p.executive == null &&
      p.employer === id &&
      !g.people[i].hired &&
      !g.group?.moves.some((m) => m.person === i),
    "兼務・出向中または所属外の候補です",
  );
  if (!initial) {
    const old = f.ceo;
    (f.formerExecutives ??= []).push({
      ...old,
      reason: "代表交代",
      retiredWeek: g.week,
    });
    if (old.person != null) {
      const prev = g.economy.profiles[old.person];
      delete prev.executive;
      prev.career.push("第" + g.week + "週 " + title(g, id) + " 代表退任");
    }
  }
  leaveFirm(g, i, id);
  g.people[i].unit = null;
  p.executive = id;
  f.ceo = {
    person: i,
    name: g.people[i].name,
    strategy: f.ceo.strategy,
    age: p.age,
    tenure: { from: g.week, to: g.week, peak: 0 },
  };
  p.career.push("第" + g.week + "週 " + title(g, id) + " 代表就任");
}
export function returns(g: Game) {
  requirePlayableMoneyWorld(g);
  if (!g.group) return;
  g.group.moves = g.group.moves.filter((m) => {
    const p = g.economy.profiles[m.person];
    if (
      employer(g, m.person) !== m.to ||
      p.retired ||
      p.executive != null ||
      bookOf(g, m.from).failed != null
    )
      return false;
    if (
      m.until > g.week &&
      bookOf(g, m.to).failed == null &&
      access(g, m.from).mayDirect &&
      access(g, m.to).mayDirect
    )
      return true;
    movePerson(g, m.person, m.to, m.from, "出向満了");
    return false;
  });
}
export function finance(
  g: Game,
  parent: number,
  id: number,
  action: "fund" | "loan" | "repay" | "dividend",
  amount: number,
) {
  requirePlayableMoneyWorld(g);
  const x = g.economy.exchange![id],
    a = bookOf(g, parent),
    b = bookOf(g, id),
    ls = ledger(g);
  ensure(Number.isSafeInteger(amount) && amount > 0);
  if (action === "dividend") {
    ensure(amount % outstanding(x) === 0, "配当総額は流通単位数の倍数です");
    distribute(g, id, amount);
  } else if (action === "fund") {
    ensure(
      a.balance[A.Cash] >= amount && x.holders[parent]?.qty === outstanding(x),
      "完全子会社と出資余力を確認してください",
    );
    const before = indexPosition(g, id);
    const q = Math.max(1, Math.floor(amount / x.price));
    ensure(x.issued + q <= 1000000);
    post(a, A.Securities, A.Cash, amount);
    post(b, A.Cash, A.Capital, amount);
    x.issued += q;
    x.holders[parent].qty += q;
    x.holders[parent].cost += amount;
    x.adjustment = (x.adjustment ?? 0) + amount;
    reweightStockIndex(g, id, before);
  } else {
    let l = ls.loans.find((l) => l.from === parent && l.to === id);
    if (action === "loan") {
      ensure(a.balance[A.Cash] >= amount, "貸付資金不足");
      if (!l) {
        l = { from: parent, to: id, amount: 0 };
        ls.loans.push(l);
      }
      post(a, A.Securities, A.Cash, amount);
      post(b, A.Cash, A.Loan, amount);
      l.amount += amount;
      b.internalDebt = (b.internalDebt ?? 0) + amount;
    } else {
      ensure(
        l && l.amount >= amount && b.balance[A.Cash] >= amount,
        "貸付残高または返済資金が不足しています",
      );
      post(b, A.Loan, A.Cash, amount);
      post(a, A.Cash, A.Securities, amount);
      l.amount -= amount;
      b.internalDebt = (b.internalDebt ?? 0) - amount;
    }
  }
  if (action !== "dividend" && ls.basis[id])
    ls.capital = (ls.capital ?? 0) + (action === "repay" ? -amount : amount);
  refresh(g, parent);
  refresh(g, id);
}
export function groupAction(state: Game, c: GroupCommand) {
  if(state.moneyUnit==="JPY"&&c.action==="reorganize"&&c.draft.kind==="establish")
    return establishYenSubsidiary(state,c.draft,c.allocation);
  if(state.moneyUnit==="JPY"&&c.action==="reorganize"&&c.draft.kind==="absorb")
    return absorbYenLeaf(state,c.draft,c.allocation);
  if(state.moneyUnit==="JPY"&&c.action==="sell")return nativeGroupSale(state,c.id,c.amount);
  if(state.moneyUnit==="JPY"&&(c.action==="loan"||c.action==="repay"))
    return yenGroupLoan(state,c.id,c.action,c.amount);
  if(state.moneyUnit==="JPY"&&(c.action==="fund"||c.action==="dividend"))
    return yenGroupCapital(state,c.id,c.action,c.amount);
  requirePlayableMoneyWorld(state);
  let g = structuredClone(state);
  bookOf(g, g.companies.length);
  syncGroup(g);
  const home = g.companies.length,
    ls = ledger(g);
  if (c.action === "reorganize") {
    const d = c.draft;
    const parent =
      d.kind === "absorb" ? access(g, d.source).path.at(-2) : d.source;
    ensure(parent != null && access(g, d.source).mayDirect);
    const b = bookOf(g, parent),
      prior = b.delta.slice();

    if (d.kind === "absorb") absorbPeriod(g, d.source);
    reorganize(g, d, c.allocation);
    const changes = b.delta.map((n, i) => n - prior[i]);
    // Noncash transfers of plant, inventory and assumed debt are not cash flows.
    const skip = (ls.noncash ??= { operating: 0, investing: 0, financing: 0 });
    skip.operating +=
      -changes[A.Receivable] -
      changes[A.Inventory] -
      changes[A.Payable] -
      changes[A.Unpaid];
    skip.investing +=
      -changes[A.Plant] -
      changes[A.Securities] +
      (d.kind === "establish" ? d.capital : 0);
    skip.financing +=
      -changes[A.Loan] - changes[A.Capital] - changes[A.Retained];
  } else {
    ensure(Number.isInteger(c.id));
    const id = c.id,
      a = access(g, id),
      b = g.economy.firms[id]?.business;
    if (c.action === "focus" && id === home) {
      delete ls.focus;
      return g;
    }
    ensure(
      a.maySupervise && id !== home && b,
      "子会社の支配関係を確認してください",
    );
    const parent = a.path.at(-2)!;
    const f = g.economy.firms[id];
    let message = "";
    switch (c.action) {
      case "mode":
        ensure(a.mayDirect && typeof c.direct === "boolean");
        b.direct = c.direct;
        if (!c.direct)
          b.groups = b.groups.map((a) => ({
            ...a,
            proposal: undefined,
            delegation: undefined,
          }));
        if (c.direct) ls.focus = id;
        else if (ls.focus === id) delete ls.focus;
        message = c.direct ? "直接経営に変更" : "自律経営に変更";
        break;
      case "focus":
        ensure(a.mayDirect && b.direct);
        ls.focus = id;
        return g;
      case "policy":
        ensure(
          policies.includes(c.policy) &&
            Number.isSafeInteger(c.reserve) &&
            c.reserve >= 0,
        );
        b.reserve = c.reserve;
        f.ceo.strategy = c.policy;
        message = c.policy + "・留保予算 " + c.reserve + "万円";
        break;
      case "ceo":
        appoint(g, id, c.person);
        message = f.ceo.name + " が代表就任";
        break;
      case "sell": {
        ensure(
          access(g, parent).mayDirect &&
            !ls.loans.some(
              (l) =>
                l.amount &&
                (access(g, l.to).path.includes(id) ||
                  access(g, l.from).path.includes(id)),
            ),
          "先に貸付を精算してください",
        );
        const x = g.economy.exchange![id];
        if (x.listed) {
          g = stockOrder(
            { ...g, controlledId: parent },
            { type: "sell", target: id, qty: c.amount },
          );
          g.controlledId = home;
        } else {
          const h = x.holders[parent],
            q = c.amount;
          ensure(Number.isSafeInteger(q) && q > 0 && q <= h.qty);
          const price = Math.max(1, Math.round(ipoReference(g, id) * 0.9));
          const cost = Math.round((h.cost * q) / h.qty);
          let left = q;
          for (const [i, v] of g.economy.investors.entries()) {
            const n = Math.min(
              left,
              Math.floor((v.budget * (v.profile?.maxPosition ?? 0.1)) / price),
            );
            v.budget -= price * n;
            x.funds[i] += n;
            left -= n;
            if (!left) break;
          }
          ensure(!left, "引受資金不足");
          const book = bookOf(g, parent);
          post(book, A.Cash, A.Securities, cost);
          if (price * q >= cost) post(book, A.Cash, A.Gain, price * q - cost);
          else post(book, A.Gain, A.Cash, cost - price * q);
          h.cost -= cost;
          h.qty -= q;
          h.realized += price * q - cost;
          refresh(g, parent);
        }
        message = "株式売却 " + c.amount + "単位";
        break;
      }
      case "loan":
      case "repay":
      case "fund":
      case "dividend":
        ensure(
          c.action === "dividend" || a.mayDirect,
          "少数株主保護のため完全支配が必要です",
        );
        finance(g, parent, id, c.action, c.amount);
        message =
          { loan: "貸付", repay: "返済", fund: "出資", dividend: "配当" }[
            c.action
          ] +
          " " +
          c.amount +
          "万円";
        break;
      case "contract": {
        const seller = c.reverse ? id : home,
          buyer = c.reverse ? home : id;
        ensure(
          a.mayDirect || c.pricing === "market",
          "少数株主のいる企業には市場価格を使用してください",
        );
        ensure(["cost", "market", "custom"].includes(c.pricing));
        const v = seller === home ? g : firmState(g, seller),
          t = lines(v.units[c.unit]?.task)[c.line];
        ensure(v.units[c.unit]?.ids.length, "営業担当が不在です");
        ensure(t && !t.buy);
        const x = v.items[t.item],
          item = x.own
            ? g.items.findIndex((p) => p.name === x.category)
            : t.item;
        const market = g.economy.markets[item]?.average ?? x.price;
        if (c.pricing === "cost")
          ensure(x.qty || x.cost != null, "在庫原価が未確定です");
        const price =
          c.pricing === "custom"
            ? c.price
            : Math.max(
                1,
                Math.round(
                  c.pricing === "cost"
                    ? x.qty
                      ? carrying(x) / x.qty
                      : (x.cost ?? market)
                    : market,
                ),
              );
        internalDeal(g, seller, buyer, t, item, price, c.count, c.term);
        message = "内部優先契約 " + x.name + " " + price + "万円／個";
        break;
      }
      default: {
        ensure(
          ["transfer", "second", "research"].includes(c.action) && a.mayDirect,
        );
        const from = c.reverse ? id : home,
          to = c.reverse ? home : id;
        ensure(!ls.moves.some((m) => m.person === c.person));
        message =
          c.action === "transfer"
            ? "移籍"
            : c.action === "research"
              ? "共同開発"
              : "出向";
        movePerson(g, c.person, from, to, message);
        if (c.action !== "transfer") {
          const term = c.term ?? 13;
          ensure(Number.isSafeInteger(term) && term > 0 && term <= 52);
          const u = (to === home ? g.units : b.units)[c.unit ?? -1];
          if (c.action === "research") {
            ensure(
              u?.task?.role === 0 && !u.task.done && u.ids.length < 5,
              "稼働中の開発ユニットを選択してください",
            );
            u.ids.push(c.person);
            if (to === home) g.people[c.person].unit = u.name;
          }
          ls.moves.push({
            person: c.person,
            from,
            to,
            until: g.week + term,
            ...(c.action === "research" ? { project: u.name } : {}),
          });
        }
        message += " " + g.people[c.person].name;
      }
    }
    notice(g, [parent, id], title(g, id) + " " + message);
  }
  revoke(g);
  returns(g);
  syncGroup(g);
  return g;
}
