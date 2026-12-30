import type { Game, Task, Unit } from "./types";
import { skill } from "./catalog";
import { indexFor, relationKey } from "./indexes";
import { negotiate } from "./exchange";
import { transfer, type Company } from "./business";
import { note } from "./lifecycle";
import { A } from "./accounting";
import { facility, holdings, loadFor } from "./facilities";
type Trade = Extract<Task, { role: 2 }>;
export type Terms = { price: number; term: number };
export interface Contract extends Terms {
  id: number;
  owner: number;
  buyer: number;
  seller: number;
  item: number;
  sku: number;
  count: number;
  credit: boolean;
  opened: number;
  status:
    | "talk"
    | "counter"
    | "pending"
    | "active"
    | "expired"
    | "closed"
    | "rejected";
  start?: number;
  end?: number;
  reason?: string;
  last?: number;
  due: number;
  delivered: number;
  amount: number;
  profit: number;
  misses: Record<string, number>;
  trust: number;
  history?: {
    week: number;
    delivered: number;
    missing: number;
    reason?: string;
  }[];
}
export type Response = {
  type: "respond";
  id: number;
  action: "accept" | "close" | "renew" | "revise";
  terms?: Terms;
  count?: number;
  credit?: boolean;
};
export const rateOf = (d: Contract) => (d.due ? d.delivered / d.due : 0);
export const live = (d: Contract) =>
  ["talk", "counter", "pending", "active"].includes(d.status);
function validate(t: Terms, count: number) {
  if (
    !Number.isSafeInteger(t.price) ||
    t.price < 1 ||
    t.price > 99999 ||
    ![13, 26, 52].includes(t.term) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 999
  )
    throw Error("単価・週次数量・契約期間を確認してください");
}
function create(
  g: Game,
  owner: number,
  t: Trade,
  terms: Terms,
  sku: number,
  item: number,
  prior?: Contract,
) {
  validate(terms, t.count);
  const buyer = t.buy ? owner : t.company,
    seller = t.buy ? t.company : owner;
  if (buyer === seller || sku < 0) throw Error("供給元を確認してください");
  if (
    g.economy.contracts.some(
      (d) =>
        live(d) &&
        d.buyer === buyer &&
        d.seller === seller &&
        d.sku === sku &&
        d.item === item,
    )
  )
    throw Error("同じ取引の商談・契約があります");
  const id = (g.economy.sequence = (g.economy.sequence ?? 0) + 1);
  const previous =
    prior ??
    g.economy.contracts.findLast(
      (d) =>
        d.buyer === buyer && d.seller === seller && d.item === item && d.due,
    );
  const d: Contract = {
    id,
    owner,
    seller,
    buyer,
    item,
    sku,
    price: terms.price,
    term: terms.term,
    count: t.count,
    credit: !!t.credit,
    opened: g.week,
    status: "talk",
    due: 0,
    delivered: 0,
    amount: 0,
    profit: 0,
    misses: {},
    trust: previous?.due ? rateOf(previous) - 0.8 : (previous?.trust ?? 0),
  };
  g.economy.contracts.push(d);
  return d;
}
export function propose(g: Game, u: Unit, terms: Terms) {
  const t = u.task;
  if (t?.role !== 2) throw Error("営業ユニットを選んでください");
  const p = g.items[t.item],
    item = p.own ? indexFor(g).categories.get(p.category!)! : t.item;
  const b = g.economy.firms[t.company].business!;
  const sku = t.buy
    ? b.units.find((u) => {
        const a = u.task;
        if (a?.role !== 1) return false;
        const x = b.inventory[a.item];
        return x?.own ? x.category === p.name : a.item === item;
      })?.task?.item
    : t.item;
  if (sku == null) throw Error("相手に稼働中の生産部門がありません");
  const d = create(
    g,
    g.controlledId ?? g.companies.length,
    t,
    terms,
    sku,
    item,
  );
  u.task = { ...t, contractId: d.id };
  u.status = "新規商談中";
}
function bind(u: Unit, d: Contract) {
  const buy = d.buyer === d.owner;
  u.task = {
    ...(u.task?.role === 2 ? u.task : {}),
    role: 2,
    company: buy ? d.seller : d.buyer,
    buy,
    item: buy ? d.item : d.sku,
    count: d.count,
    credit: d.credit,
    contractId: d.id,
    label: "継続契約 #" + d.id,
  };
  u.status = d.status === "pending" ? "成立・履行予定" : "再交渉中";
}
export function respond(g: Game, c: Response) {
  const d = g.economy.contracts.find((x) => x.id === c.id);
  if (
    !d ||
    d.owner !== g.controlledId ||
    !["counter", "expired", "talk", "rejected"].includes(d.status)
  )
    throw Error("回答できる商談がありません");
  const u = g.units.find(
    (u) => u.task?.role === 2 && u.task.contractId === d.id,
  );
  if (c.action === "close") {
    d.status = "closed";
    if (u) {
      u.task = null;
      u.status = "待機中";
    }
    for (const team of g.units)
      if (team.vacancy?.role === 2 && team.vacancy.contractId === d.id)
        delete team.vacancy;
    return;
  }
  if (!u?.ids.length) throw Error("営業担当を配属してください");
  if (c.action === "accept") {
    if (d.status !== "counter") throw Error("対案がありません");
    d.status = "pending";
    bind(u, d);
    return;
  }
  if (c.action === "renew" && d.status !== "expired")
    throw Error("満了後に更新できます");
  const t = u.task as Trade;
  const terms = c.terms ?? d;
  const count = c.count ?? d.count;
  validate(terms, count);
  d.status = "closed";
  bind(
    u,
    create(
      g,
      d.owner,
      { ...t, count, credit: c.credit ?? d.credit },
      terms,
      d.sku,
      d.item,
      d,
    ),
  );
}
function allowance(a: Company, u: Unit) {
  return u.ids.length ? 3 + Math.floor(skill(a.state, u) / 12) : 0;
}

export function contractRound(g: Game, all: Company[], week: number) {
  const e = g.economy;
  const desks = all.map(() => [] as { unit: Unit; left: number }[]);
  const budgets = new Map<Unit, { unit: Unit; left: number }>();
  const byCompany = all.map(() => [] as Contract[]);
  const reserved = new Map<string, number>();
  const active: Contract[] = [];
  const totals = all.map(() => 0);
  function register(d: Contract) {
    active.push(d);
    for (const id of [d.buyer, d.seller]) {
      byCompany[id].push(d);
      const key = id + "/" + d.item;
      reserved.set(key, (reserved.get(key) ?? 0) + d.count);
    }
  }
  // Keep the complete player's ledger. Retire stale NPC bids once the next
  // quarterly review has had a chance to use their delivery record.
  if (week > 0 && week % 13 === 0)
    e.contracts = e.contracts.filter(
      (d) =>
        live(d) ||
        d.owner === g.companies.length ||
        week - (d.end ?? d.opened) <= 52,
    );
  for (const d of e.contracts) {
    if (d.status === "pending") {
      d.status = "active";
      d.start = week;
      d.end = week + d.term - 1;
    }
    if (d.status === "active") register(d);
  }
  const initiator = (d: Contract) =>
    desks[d.owner].find(
      (x) => x.unit.task?.role === 2 && x.unit.task.contractId === d.id,
    );
  const other = (d: Contract) => (d.owner === d.buyer ? d.seller : d.buyer);
  const free = (d: Contract) =>
    desks[other(d)].filter(
      (x) => x.unit.task?.role !== 2 || !x.unit.task.contractId,
    );
  function answer(d: Contract) {
    const a = all[d.owner],
      peer = all[other(d)],
      desk = initiator(d);
    if (!desk || !a.plan || !peer.plan) {
      d.status = "rejected";
      d.reason = "担当者不在・取引停止";
      return;
    }
    const t = desk.unit.task as Trade;
    const s = skill(a.state, desk.unit);
    desk.left = 0;
    desk.unit.status = "商談中";
    if (week - d.opened < (s >= 80 ? 1 : 2)) return;
    const offer = negotiate(a.state, t, s, week, peer);
    const seller = all[d.seller],
      buyer = all[d.buyer],
      x = seller.state.items[d.sku];
    const ability = seller.state.units.reduce(
      (n, u) =>
        n +
        (u.task?.role === 1 && u.task.item === d.sku
          ? loadFor(seller.state, u)
          : 0),
      0,
    );
    const supply = Math.max(
      x?.qty ?? 0,
      Math.min(
        ability,
        holdings(seller.state.book).get(facility(x))?.capacity ?? 0,
      ),
      seller.state.units.some(
        (u) => u.task?.role === 2 && u.task.buy && u.task.item === d.sku,
      )
        ? (seller.plan!.needs.get(d.sku) ?? 0)
        : 0,
    );
    const demand = buyer.plan!.needs.get(d.item) ?? 0;
    const spare = (id: number, n: number) =>
      n - (reserved.get(id + "/" + d.item) ?? 0);
    const room = Math.min(
      allowance(a, desk.unit),
      free(d).reduce((n, x) => n + x.left, 0),
      spare(d.seller, supply),
      spare(d.buyer, demand),
      Math.floor(
        Math.max(0, buyer.state.cash - buyer.plan!.reservedCash) / d.price,
      ),
    );
    const relation =
      indexFor(g, week).relations.get(
        relationKey(a.state.name, peer.state.name, t.item),
      ) ?? 0;
    const quality = x?.quality ?? x?.q ?? 0;
    const confidence = Math.min(
      0.12,
      (s - 60) / 800 +
        (offer.credit - 60) / 1500 +
        (quality - 60) / 1600 +
        Math.min(13, relation) * 0.003 +
        d.trust * 0.15 -
        (d.credit ? 0.01 : 0),
    );
    const fair = Math.max(
      1,
      Math.round(offer.price * (1 + (t.buy ? -1 : 1) * confidence)),
    );
    const skew = t.buy ? (fair - d.price) / fair : (d.price - fair) / fair;
    if (!x || x.life?.salesEnd != null || room <= 0 || skew > 0.4) {
      d.status = "rejected";
      d.reason =
        room <= 0
          ? "需要・供給・営業余力または資金が不足"
          : "価格・品質条件が不一致";
    } else if (skew > 0.04 || d.count > room) {
      d.price = fair;
      d.count = Math.min(room, d.count);
      d.status = "counter";
    } else d.status = "pending";
    desk.unit.status =
      d.status === "counter"
        ? "対案あり"
        : d.status === "pending"
          ? "契約成立"
          : d.reason;
    if (a.controller === "policy" && d.status === "counter") {
      d.status = d.price <= offer.price * 1.1 ? "pending" : "rejected";
    }
    if (d.status === "pending") {
      bind(desk.unit, d);
      for (const id of [d.seller, d.buyer]) {
        const key = id + "/" + d.item;
        reserved.set(key, (reserved.get(key) ?? 0) + d.count);
      }
    }
  }
  function review() {
    for (const c of all)
      if (c.plan)
        for (const unit of c.state.units)
          if (unit.role === 2 && unit.ids.length) {
            const desk = {
              unit,
              left: Math.min(
                allowance(c, unit),
                unit.task?.role === 2 ? unit.task.count : Infinity,
              ),
            };
            budgets.set(unit, desk);
            desks[c.id].push(desk);
            totals[c.id] += desk.left;
          }
    reserve();
    for (const d of e.contracts) {
      if (d.status === "talk") answer(d);
      if (
        all[d.owner]?.controller !== "policy" ||
        !["expired", "rejected"].includes(d.status)
      )
        continue;
      const desk = initiator(d);
      if (desk) {
        const t = desk.unit.task as Trade;
        delete t.contractId;
        t.label = g.items[d.item].name + " 仕入";
      }
      d.status = "closed";
    }
    if (week < 1) return;
    const booked = new Set(
      e.contracts.filter(live).map((d) => d.buyer + "/" + d.item),
    );
    for (const c of all) {
      if (
        c.controller !== "policy" ||
        !c.plan ||
        c.id >= e.firms.length ||
        (week + c.id) % 13
      )
        continue;
      const a = c.state,
        f = e.firms[c.id],
        style = f.ceo.strategy;
      if (
        a.cash < 150 ||
        byCompany[c.id].length >= Math.min(4, Math.ceil(f.plants / 3))
      )
        continue;
      for (const desk of desks[c.id]) {
        const t = desk.unit.task;
        if (
          t?.role !== 2 ||
          !t.buy ||
          t.contractId ||
          t.company < 0 ||
          booked.has(c.id + "/" + t.item)
        )
          continue;
        const peer = all[t.company],
          sku = peer?.output.get(t.item);
        if (
          !peer?.plan ||
          sku == null ||
          !totals[peer.id] ||
          !indexFor(g, week).relations.get(
            relationKey(a.name, peer.state.name, t.item),
          )
        )
          continue;
        const q = negotiate(a, t, skill(a, desk.unit), week, peer);
        const count = Math.min(
          5,
          desk.left,
          Math.floor((c.plan.needs.get(t.item) ?? 0) * 0.6),
          Math.floor(a.cash / (q.price * 8)),
        );
        if (
          count < 1 ||
          desk.left < allowance(c, desk.unit) ||
          (style === "技術重視" && q.quality < f.tech * 0.65)
        )
          continue;
        const d = create(
          g,
          c.id,
          { ...t, count },
          {
            price: Math.max(
              1,
              q.price - (style === "価格競争" && q.price > 8 ? 1 : 0),
            ),
            term: style === "堅実経営" ? 52 : style === "成長投資" ? 26 : 13,
          },
          sku,
          t.item,
        );
        t.contractId = d.id;
        desk.left = 0;
        desk.unit.status = "商談中";
        booked.add(c.id + "/" + t.item);
        break;
      }
    }
  }
  // Reserve counterpart capacity before any spot orders, even for earlier inputs.
  const bookedDesks = new Map<number, number>();
  function reserve() {
    for (const d of active) {
      let rest = d.count;
      for (const s of free(d)) {
        const used = Math.min(rest, s.left);
        s.left -= used;
        rest -= used;
        if (!rest) break;
      }
      bookedDesks.set(d.id, d.count - rest);
    }
  }
  function fulfill(d: Contract) {
    const seller = all[d.seller],
      buyer = all[d.buyer],
      x = seller.state.items[d.sku],
      desk = initiator(d);
    const sales = Math.min(desk?.left ?? 0, bookedDesks.get(d.id) ?? 0);
    const stock = x?.qty ?? 0;
    // Release this reservation only; earlier spot orders cannot spend it.
    if (buyer.plan) {
      buyer.plan.reservedCash -= d.price * d.count;
      buyer.plan.pendingBuys.set(
        d.item,
        (buyer.plan.pendingBuys.get(d.item) ?? 0) - d.count,
      );
    }
    if (seller.plan)
      seller.plan.pendingSales.set(
        d.sku,
        (seller.plan.pendingSales.get(d.sku) ?? 0) - d.count,
      );
    const balance = buyer.state.book!.balance;
    const funds = buyer.state.cash + balance[A.Payable] + balance[A.Receivable];
    const room = Math.floor(
      Math.max(0, d.credit ? funds : Math.min(buyer.state.cash, funds)) /
        d.price,
    );
    const n = Math.min(d.count, sales, stock, room);
    const before = seller.state.book!.delta[A.Cost];
    const done =
      n > 0 && transfer(seller, buyer, d.sku, n, d.price, d.credit) ? n : 0;
    if (done) {
      e.trades.at(-1)!.contractId = d.id;
      d.amount += done * d.price;
      d.profit += done * d.price - (seller.state.book!.delta[A.Cost] - before);
      desk!.left -= done;
    }
    d.last = done;
    d.due += d.count;
    d.delivered += done;
    d.reason =
      done === d.count
        ? undefined
        : !buyer.plan || !seller.plan || x?.life?.salesEnd != null
          ? "取引停止"
          : sales <= done
            ? "営業能力不足"
            : stock <= done
              ? "供給不足"
              : "資金不足";
    const history = (d.history ??= []);
    history.push({
      week,
      delivered: done,
      missing: d.count - done,
      reason: d.reason,
    });
    if (history.length > 13) history.shift();
    if (desk)
      desk.unit.trades = [
        {
          company: other(d),
          contract: true,
          count: done,
          amount: done * d.price,
          reason: d.reason,
        },
      ];
    if (d.reason)
      d.misses[d.reason] = (d.misses[d.reason] ?? 0) + d.count - done;
    if (desk && week === d.start && d.owner === g.companies.length) {
      const peer = g.companies[other(d)].name;
      const label =
        peer +
        "と" +
        (d.owner === d.seller ? x.name : g.items[d.item].name) +
        "の" +
        d.term +
        "週契約を締結";
      if (d.seller === d.owner && x.life)
        note(x.life, week, label, desk.unit.ids);
      for (const id of desk.unit.ids)
        g.economy.profiles[id].career.push("第" + week + "週 " + label);
    }
    if (desk)
      desk.unit.status =
        "契約履行 " + done + " / " + d.count + "個 " + (d.reason ?? "");
    if (week === d.end) {
      d.status = "expired";
      if (d.seller === g.companies.length && x?.life)
        note(
          x.life,
          week,
          g.companies[d.buyer].name +
            "との契約満了 ・ 納入 " +
            d.delivered +
            "/" +
            d.due +
            "個",
        );
      if (desk) desk.unit.status += " ・ 満了（契約一覧で更新）";
    }
  }

  return { active, byCompany, review, fulfill, budgets };
}
