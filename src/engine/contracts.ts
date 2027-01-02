import { addMoney,subtractMoney,transactionAmount,mulDivMoney } from "./money";
import { recordCareerFact } from "./careerMilestones";
import { recordReviewTrade } from "./personnelReviewEvidence";
import {
  chooseSellerItem,
  matchRoute,
  selectedQuantity,
  type ProductSelection,
} from "./productTrade";
import {
  matchesProduct,
  satisfiesSelection,
  specificSelection,
} from "./productSelection";
import { demandRoom } from "./retailDemand";
import { lines, pack, tradeViews, ownerOf } from "./portfolio";
import { blocked } from "./workforce";
import { isTrade, tradePoints, loadPoints } from "./types";
import type { Game, Trade, Unit } from "./types";
import { skill } from "./catalog";
import { indexFor, relationKey } from "./indexes";
import { negotiate } from "./exchange";
import { firmState, transfer, type Company } from "./business";
import { note, preparing } from "./lifecycle";
import { A } from "./accounting";
export type Terms = { price: number; term: number; count?: number };
export interface Contract extends Terms {
  internal?: boolean;
  id: number;
  owner: number;
  buyer: number;
  seller: number;
  item: number;
  sku: number;
  selection?: ProductSelection;
  count: number;
  credit: boolean;
  opened: number;
  negotiated?: boolean;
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
  const quantity = terms.count ?? t.count;
  validate(terms, quantity);
  if (quantity > t.count) throw Error("契約数量は週次総目標以下にしてください");
  const buyer = t.buy ? owner : t.company,
    seller = t.buy ? t.company : owner;
  const local = g.controlledId ?? g.companies.length;
  const model =
    seller === local
      ? g.items[sku]
      : seller === g.companies.length
        ? (g.homeView?.items ?? g.items)[sku]
        : g.economy.firms[seller]?.business?.inventory[sku];
  if (preparing(model)) throw Error("発売前の製品は契約できません");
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
    ...(specificSelection(t.selection)
      ? { selection: structuredClone(t.selection) }
      : {}),
    price: terms.price,
    term: terms.term,
    count: quantity,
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
export function internalDeal(
  g: Game,
  seller: number,
  buyer: number,
  t: Trade,
  item: number,
  price: number,
  count: number,
  term: number,
) {
  const units =
    buyer === g.companies.length
      ? g.units
      : g.economy.firms[buyer].business!.units;
  if (
    t.buy ||
    item < 0 ||
    g.economy.contracts.some((d) => live(d) && d.id === t.contractId) ||
    !units.some(
      (u) =>
        u.ids.length &&
        u.role === 6 &&
        (u.inbound === item ||
          lines(u.task).some(
            (r) => r.item === item && r.buy && r.count >= count,
          )),
    )
  )
    throw Error("契約の重複・調達担当・数量を確認してください");
  const rows = units
    .flatMap((u) => (u.ids.length ? lines(u.task) : []))
    .filter(
      (r) =>
        r.item === item &&
        r.buy &&
        r.count >= count &&
        !g.economy.contracts.some((d) => d.id === r.contractId && live(d)),
    );
  // The group proposal may already have a route on another desk for this item.
  const row =
    rows.find((r) => [r.company, ...(r.backups ?? [])].includes(seller)) ??
    rows.find(
      (r) => [r.company, ...(r.backups ?? [])].filter((i) => i >= 0).length < 3,
    ) ??
    rows[0];
  if (row && ![row.company, ...(row.backups ?? [])].includes(seller)) {
    const peers = [row.company, ...(row.backups ?? [])].filter((i) => i >= 0);
    if (peers.length >= 3) throw Error("調達の取引先枠が不足しています");
    row.company = seller;
    row.backups = peers;
  }
  const d = create(
    g,
    seller,
    { ...t, company: buyer },
    { price, count, term },
    t.item,
    item,
  );
  t.company = buyer;
  t.contractId = d.id;
  t.backups = t.backups?.filter((i) => i !== buyer);
  d.internal = true;
  return d;
}
export function propose(g: Game, u: Unit, terms: Terms) {
  const t = u.task;
  if (!isTrade(t)) throw Error("営業・調達ユニットを選んでください");
  const p = g.items[t.item],
    item = p.own ? indexFor(g).categories.get(p.category!)! : t.item;
  const b = g.economy.firms[t.company].business!;
  const selection = specificSelection(t.selection);
  const sku = t.buy
    ? selection
      ? chooseSellerItem(firmState(g, t.company), t.company, item, selection)
      : tradeViews(b.units).find((u) => {
          const a = u.task;
          if (a?.role === 2 && a.item === item) return true;
          if (a?.role !== 1) return false;
          const x = b.inventory[a.item];
          return (
            !preparing(x) && (x?.own ? x.category === p.name : a.item === item)
          );
        })?.task?.item
    : t.item;
  if (sku == null) throw Error("相手に稼働中の生産・卸売部門がありません");
  const peer = firmState(g, t.company);
  const owner = g.controlledId ?? g.companies.length;
  const filters = (t.buy ? g : peer).units.flatMap((u) =>
    u.task?.role === 3 ? (u.task.selections?.[item] ?? []) : [],
  );
  const route = matchRoute(
    t.buy ? peer : g,
    t.buy ? t.company : owner,
    item,
    sku,
    selection,
    t.buy,
    peer,
    filters,
  );
  const d = create(
    g,
    owner,
    { ...t, selection: route.selection },
    terms,
    route.sku ?? sku,
    item,
  );
  u.task = { ...t, contractId: d.id };
  u.status = "新規商談中";
}
function bind(u: Unit, d: Contract) {
  const buy = d.buyer === d.owner;
  u.task = {
    ...(isTrade(u.task) ? u.task : {}),
    role: buy ? 6 : 2,
    company: buy ? d.seller : d.buyer,
    buy,
    item: buy ? d.item : d.sku,
    count: isTrade(u.task) ? u.task.count : d.count,
    credit: d.credit,
    contractId: d.id,
    ...(d.selection ? { selection: structuredClone(d.selection) } : {}),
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
  const team = g.units.find((u) =>
    lines(u.task).some((t) => t.contractId === d.id),
  );
  const rows = lines(team?.task);
  const pos = rows.findIndex((t) => t.contractId === d.id);
  const u = team ? { ...team, task: pack([rows[pos]]) } : undefined;
  function update() {
    if (!team || !u) return;
    rows.splice(pos, 1, ...lines(u.task));
    team.task = pack(rows);
    team.status = u.status;
  }
  if (c.action === "close") {
    d.status = "closed";
    if (u) {
      u.task = null;
      u.status = "待機中";
    }
    update();
    for (const v of g.units) {
      const rest = lines(v.vacancy);
      if (rest.some((t) => t.contractId === d.id))
        v.vacancy =
          pack(rest.filter((t) => t.contractId !== d.id)) ?? undefined;
    }
    return;
  }
  if (!u?.ids.length) throw Error("取引担当者を配属してください");
  if (c.action === "accept") {
    if (d.status !== "counter") throw Error("対案がありません");
    d.status = "pending";
    bind(u, d);
    update();
    return;
  }
  if (c.action === "renew" && d.status !== "expired")
    throw Error("満了後に更新できます");
  const t = u.task as Trade;
  const terms = c.terms ?? d;
  const count = c.count ?? c.terms?.count ?? d.count;
  validate(terms, count);
  d.status = "closed";
  bind(
    u,
    create(
      g,
      d.owner,
      { ...t, credit: c.credit ?? d.credit },
      { ...terms, count },
      d.sku,
      d.item,
      d,
    ),
  );
  update();
}
export type Desk = {
  unit: Unit;
  left: number;
  remaining: number;
  held: number;
  item?: number;
  peers: Set<number>;
};
export function contractRound(g: Game, all: Company[], week: number) {
  const e = g.economy, yen=g.moneyUnit==="JPY";
  const desks = all.map(() => [] as Desk[]);
  const budgets = new Map<Unit, Desk>();
  function charge(s: Desk, cost: number, item: number, peer: number) {
    s.item = item;
    s.peers.add(peer);
    s.left -= cost;
    s.unit.managed = (s.unit.managed ?? 0) + cost;
    const owner = ownerOf(s.unit);
    if (isTrade(owner.task) && owner.task.more) {
      const usage = (owner.usage ??= {});
      const id = s.unit.task?.item ?? item;
      usage[id] = (usage[id] ?? 0) + cost;
    }
  }
  const proposed = new Map<Desk, number>();
  const futurePoints = new Map<Unit, number>();
  const available = (s: Desk) => s.remaining - s.held - (proposed.get(s) ?? 0);
  function counterpart(
    id: number,
    role: 2 | 6,
    item: number,
    peer: number,
    cost: number,
    selection?: ProductSelection,
    sellerItem?: number,
    requested = 0,
    contractId?:number,
  ) {
    let best: Desk | undefined;
    for (const s of desks[id] ?? []) {
      if (
        requested &&
        cost !== loadPoints.contract &&
        s.left < 1 + (futurePoints.get(ownerOf(s.unit)) ?? 0)
      )
        continue;
      if (
        s.unit.role !== role ||
        s.left < cost ||
        (s.item != null && s.item !== item) ||
        (!s.peers.has(peer) && s.peers.size >= 3)
      )
        continue;
      const t = s.unit.task;
      if(yen && contractId!=null && (!isTrade(t)||t.contractId!==contractId))continue;
      if (isTrade(t)) {
        if (
          !satisfiesSelection(t.selection, selection) ||
          (role === 2 && sellerItem != null && t.item !== sellerItem)
        )
          continue;
        if (t.contractId && !activeIds.has(t.contractId)) continue;
      }
      if (
        all[id].controller === "human" &&
        (!isTrade(t) || ![t.company, ...(t.backups ?? [])].includes(peer))
      )
        continue;
      const room = requested ? available(s) : s.remaining - s.held;
      if (room <= 0) continue;
      if (room >= requested) return s;
      if (!best || available(best) < room) best = s;
    }
    return best;
  }
  function capacityMiss(id: number, role: 2 | 6, item: number, cost: number) {
    if (
      desks[id]?.some(
        (d) =>
          d.unit.role === role &&
          d.item === item &&
          d.remaining > 0 &&
          (d.left < cost || d.peers.size >= 3),
      )
    )
      blocked(all[id], item, role);
  }
  const attempted = new Set<string>();
  function spot(
    c: Company,
    t: Trade,
    desk: Desk,
    peer: number,
    item: number,
    price: number,
    selection?: ProductSelection,
    sellerItem?: number,
  ) {
    const key = [t.buy ? peer : c.id, t.buy ? c.id : peer, item].join("/");
    if (attempted.has(key)) return { reason: "同一取引処理済み", room: 0 };
    if (
      desk.left < loadPoints.spot ||
      (!desk.peers.has(peer) && desk.peers.size >= 3)
    ) {
      blocked(c, item, t.role);
      return { reason: "取引管理能力不足", room: 0 };
    }
    const other = counterpart(
      peer,
      t.buy ? 2 : 6,
      item,
      c.id,
      loadPoints.spot,
      selection,
      sellerItem,
    );
    if (!other) {
      blocked(c, item, t.role, true);
      capacityMiss(peer, t.buy ? 2 : 6, item, loadPoints.spot);
      return { reason: "先方の取引管理能力不足", room: 0 };
    }
    const remote = other.unit.task;
    if (
      isTrade(remote) &&
      remote.priceLimit != null &&
      (remote.buy ? price > remote.priceLimit : price < remote.priceLimit)
    )
      return { reason: "先方価格条件外", room: 0 };
    attempted.add(key);
    charge(desk, loadPoints.spot, item, peer);
    charge(other, loadPoints.spot, item, c.id);
    return {
      room: Math.min(other.remaining - other.held, desk.remaining - desk.held),
      other,
    };
  }
  const byCompany = all.map(() => [] as Contract[]);
  // Incoming commitments provide stock for a wholesaler's outgoing commitments.
  const reserved = new Map<string, number>();
  const pendingCash = all.map(() => 0);
  const pendingDeals = all.map(() => [] as Contract[]);
  const reservation = (d: Contract, id: number) =>
    (id === d.buyer ? "b/" : "s/") +
    id +
    "/" +
    (id === d.buyer ? d.item : d.sku);
  function commit(d: Contract) {
    for (const id of [d.buyer, d.seller]) {
      const key = reservation(d, id);
      reserved.set(key, yen?addMoney(reserved.get(key)??0,d.count):(reserved.get(key) ?? 0) + d.count);
    }
  }
  const active: Contract[] = [];
  const totals = all.map(() => 0);
  function register(d: Contract) {
    active.push(d);
    commit(d);
    byCompany[d.buyer].push(d);
    byCompany[d.seller].push(d);
  }
  // Keep the complete player's ledger. Retire stale NPC bids once the next
  // quarterly review has had a chance to use their delivery record.
  if (!yen && week > 0 && week % 13 === 0)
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
      d.end = yen?addMoney(week,d.term-1):week + d.term - 1;
    }
    if (d.status === "active") register(d);
  }
  const activeIds = new Set(active.map((d) => d.id));
  const initiator = (d: Contract) =>
    desks[d.owner].find(
      (x) => isTrade(x.unit.task) && x.unit.task.contractId === d.id,
    );
  const other = (d: Contract) => (d.owner === d.buyer ? d.seller : d.buyer);
  const contractSelection = (d: Contract) =>
    all[d.seller]?.state.items[d.sku]?.own
      ? { kind: "product" as const, ref: { company: d.seller, sku: d.sku } }
      : specificSelection(d.selection);
  const free = (d: Contract, cost: number) =>
    counterpart(
      other(d),
      d.owner === d.buyer ? 2 : 6,
      d.item,
      d.owner,
      cost,
      contractSelection(d),
      d.owner === d.buyer ? d.sku : undefined,
      d.count,d.id,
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
    const s = skill(a.state, desk.unit, t.item);
    desk.unit.status = "商談中";

    const wait = week - d.opened < (s >= 80 ? 1 : 2);
    if (d.negotiated && wait) return;
    const cost = d.negotiated ? 0 : loadPoints.talk;
    let remote = free(d, cost);
    if (!remote && !d.internal) {
      const route = matchRoute(
        all[d.seller].state,
        d.seller,
        d.item,
        d.sku,
        d.selection,
        t.buy,
        peer.state,
        all[d.buyer].plan?.assortment.get(d.item)?.flatMap((r) => r.filters),
      );
      if (
        route.selection &&
        route.sku != null &&
        satisfiesSelection(t.selection, route.selection)
      ) {
        d.sku = route.sku;
        d.selection = route.selection;
        remote = free(d, cost);
      }
    }
    if (
      desk.left <
        Math.max(cost, 1 + (futurePoints.get(ownerOf(desk.unit)) ?? 0)) ||
      !remote
    ) {
      d.status = "rejected";
      const role = d.owner === d.buyer ? 6 : 2;
      blocked(a, d.item, role, desk.left >= cost);
      if (!remote) capacityMiss(peer.id, role === 6 ? 2 : 6, d.item, cost);
      d.reason = desk.unit.status = "取引管理能力不足";
      return;
    }
    if (cost) {
      charge(desk, cost, d.item, peer.id);
      charge(remote, cost, d.item, d.owner);
      d.negotiated = true;
    }
    if (wait) return;
    const offer = d.internal
      ? { price: d.price, credit: 100 }
      : negotiate(
          a.state,
          {
            ...t,
            owner: d.owner,
            selection: d.selection,
            ...(d.selection && t.buy ? { sourceSku: d.sku } : {}),
          },
          s,
          week,
          peer,
        );
    const seller = all[d.seller],
      buyer = all[d.buyer],
      x = seller.state.items[d.sku];
    // A full warehouse can pause this week's replenishment. A staffed
    // wholesale route can still sustain its weekly target after shipments.
    const ability = Math.min(
      seller.plan!.capacity.get(d.sku) ?? 0,
      Math.max(
        seller.plan!.routes.get(d.sku) ?? 0,
        (seller.plan!.planned.get(d.sku) ?? 0) -
          (seller.plan!.internal.get(d.item) ?? 0),
      ),
    );
    let supply = Math.max(
      0,
      Math.floor(
        ((x?.qty ?? 0) - (seller.plan!.internal.get(d.item) ?? 0)) /
          (seller.state.units.some(
            (u) => u.task?.role === 1 && u.task.item === d.sku,
          )
            ? d.term
            : 1),
      ),
      ability,
      (seller.views ?? seller.state.units).some(
        (u) => isTrade(u.task) && u.task.buy && u.task.item === d.sku,
      )
        ? (seller.plan!.needs.get(d.sku) ?? 0)
        : 0,
    );
    if (d.selection && x) {
      const ownRef = x.own ? { company: d.seller, sku: d.sku } : undefined;
      if (x.own && !matchesProduct({ ref: ownRef }, d.selection)) supply = 0;
      else if (!x.own)
        supply = Math.min(supply, selectedQuantity(x, d.selection));
    }
    const demand = demandRoom(
      buyer.state,
      d.item,
      buyer.plan!.needs.get(d.item) ?? 0,
      buyer.plan!.assortment,
      [...buyer.plan!.incoming, ...pendingDeals[d.buyer]],
      contractSelection(d) ?? { kind: "category" },
      true,
    );
    const balance = buyer.state.book!.balance;
    const funds = buyer.state.cash + balance[A.Payable] + balance[A.Receivable];
    const spare = (id: number, n: number) =>
      n - (reserved.get(reservation(d, id)) ?? 0);
    const room = Math.min(
      available(remote),
      available(desk),
      spare(d.seller, supply),
      demand,
      Math.floor(
        Math.max(
          0,
          (d.credit ? funds : Math.min(funds, buyer.state.cash)) -
            buyer.plan!.reservedCash -
            pendingCash[d.buyer],
        ) / d.price,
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
    const skew = d.internal
      ? 0
      : t.buy
        ? (fair - d.price) / fair
        : (d.price - fair) / fair;
    if (
      !x ||
      preparing(x) ||
      x.life?.salesEnd != null ||
      room <= 0 ||
      skew > 0.4
    ) {
      d.status = "rejected";
      d.reason =
        room <= 0
          ? "需要・供給・管理余力または資金が不足"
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
      d.status = (
        t.buy ? d.price <= offer.price * 1.1 : d.price >= offer.price * 0.9
      )
        ? "pending"
        : "rejected";
    }
    if (d.status === "pending") {
      bind(desk.unit, d);
      if (ownerOf(desk.unit) !== desk.unit) Object.assign(t, desk.unit.task);
      commit(d);
      pendingCash[d.buyer] += d.count * d.price;
      pendingDeals[d.buyer].push(d);
      for (const s of [desk, remote]) {
        proposed.set(s, (proposed.get(s) ?? 0) + d.count);
        const team = ownerOf(s.unit);
        futurePoints.set(
          team,
          (futurePoints.get(team) ?? 0) + loadPoints.contract,
        );
        s.peers.add(s === desk ? peer.id : a.id);
        s.item = d.item;
      }
    }
  }
  function review() {
    for (const c of all)
      if (c.plan || (yen && !c.state.book?.closed && c.state.book?.failed==null))
        for (const unit of c.views ?? c.state.units)
          if ((unit.role === 2 || unit.role === 6) && unit.ids.length) {
            unit.managed = 0;
            delete unit.trades;
            if (unit.inbound != null) unit.status = "待機中";
            delete unit.usage;
            const task = unit.task;
            const parent = ownerOf(unit);
            const shared = parent !== unit ? budgets.get(parent) : undefined;
            const desk: Desk = {
              unit,
              left: tradePoints(skill(c.state, unit)),
              held: 0,
              remaining: isTrade(task) ? task.count : Infinity,
              item: isTrade(task)
                ? c.state.items[task.item].own
                  ? indexFor(c.state).categories.get(
                      c.state.items[task.item].category!,
                    )
                  : task.item
                : unit.inbound,
              peers: new Set(),
            };
            if (shared)
              Object.defineProperty(desk, "left", {
                get: () => shared.left,
                set: (n: number) => {
                  shared.left = n;
                },
              });
            budgets.set(unit, desk);
            desks[c.id].push(desk);
            if (!shared) totals[c.id] += desk.left;
          }
    active.sort(
      (a, b) =>
        (a.start ?? week) - (b.start ?? week) ||
        Number(!!b.internal) - Number(!!a.internal),
    );
    reserve();
    if(yen)return; // Negotiation and policy bids are not part of the settlement week.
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
        t.label = g.items[d.item].name + (t.buy ? " 仕入" : " 卸売");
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
      // Give proven outbound customers a chance before routine replenishment.
      const ranked = desks[c.id]
        .slice()
        .sort((a, b) => Number(b.unit.role === 2) - Number(a.unit.role === 2));
      for (const desk of ranked) {
        const t = desk.unit.task;
        if (
          isTrade(t) &&
          !t.buy &&
          !t.contractId &&
          t.company >= 0 &&
          desk.item != null &&
          desk.left >= loadPoints.talk
        ) {
          const item = desk.item,
            peer = all[t.company],
            key = t.company + "/" + item;
          if (
            !peer?.plan ||
            booked.has(key) ||
            !counterpart(peer.id, 6, item, c.id, loadPoints.talk)
          )
            continue;
          const history = f.business?.management?.observations ?? [];
          const recent = history.slice(-13);
          const source =
            recent.reduce((n, r) => {
              const row = r.lines[item];
              return n + (row ? row.made + row.bought - row.retail : 0);
            }, 0) / Math.max(1, recent.length);
          const q = negotiate(a, t, skill(a, desk.unit, t.item), week, peer);
          const stock = a.items[t.item].qty ?? 0;
          const sustainable = Math.max(
            0,
            source +
              stock / 13 -
              (c.plan.internal.get(item) ?? 0) -
              (c.plan.sales.get(t.item) ?? 0),
          );
          const count = Math.floor(
            Math.min(
              t.count,
              sustainable,
              q.capacity,
              peer.state.cash / (q.price * 4),
            ) * (style === "堅実経営" ? 0.55 : 0.75),
          );
          if (
            !count ||
            !q.accepted ||
            q.price <= (a.items[t.item].cost ?? 0) ||
            !q.history ||
            (q.fulfillment ?? 100) < 65
          )
            continue;
          const d = create(
            g,
            c.id,
            t,
            {
              count,
              price: q.price,
              term: style === "堅実経営" ? 52 : style === "成長投資" ? 26 : 13,
            },
            t.item,
            item,
          );
          t.contractId = d.id;
          answer(d);
          booked.add(key);
          break;
        }
        if (
          !isTrade(t) ||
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
        const q = negotiate(a, t, skill(a, desk.unit, t.item), week, peer);
        const count = Math.min(
          t.count,
          Math.floor((c.plan.needs.get(t.item) ?? 0) * 0.6),
          Math.floor(a.cash / (q.price * 8)),
        );
        if (
          count < 1 ||
          desk.left < loadPoints.talk ||
          !counterpart(peer.id, 2, t.item, c.id, loadPoints.talk) ||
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
        answer(d);
        desk.unit.status = "商談中";
        booked.add(c.id + "/" + t.item);
        break;
      }
    }
  }
  // Reserve counterpart capacity before any spot orders, even for earlier inputs.
  const bookedDesks = new Map<number, Desk>();
  const allocations = new Map<number, number>();
  function reserve() {
    for (const d of active) {
      const local = initiator(d),
        remote = free(d, loadPoints.contract);
      if (!local || local.left < loadPoints.contract) {
        if (local) blocked(all[d.owner], d.item, local.unit.role === 2 ? 2 : 6);
        continue;
      }
      if (!local.peers.has(other(d)) && local.peers.size >= 3) continue;
      charge(local, loadPoints.contract, d.item, other(d));
      if (!remote) {
        blocked(all[d.owner], d.item, d.owner === d.buyer ? 6 : 2, true);
        capacityMiss(
          other(d),
          d.owner === d.buyer ? 2 : 6,
          d.item,
          loadPoints.contract,
        );
        continue;
      }
      charge(remote, loadPoints.contract, d.item, d.owner);
      const allocated = Math.min(
        d.count,
        local.remaining - local.held,
        remote.remaining - remote.held,
      );
      local.held += allocated;
      remote.held += allocated;
      allocations.set(d.id, allocated);
      bookedDesks.set(d.id, remote);
    }
  }
  function fulfill(d: Contract) {
    if (d.history?.at(-1)?.week === week) return;
    const seller = all[d.seller],
      buyer = all[d.buyer],
      x = seller.state.items[d.sku],
      desk = initiator(d);
    const remote = bookedDesks.get(d.id);
    const sales = allocations.get(d.id) ?? 0;
    if (desk) desk.held -= sales;
    if (remote) remote.held -= sales;
    const stock =
      x && d.selection
        ? selectedQuantity(
            x,
            d.selection,
            x.own ? { company: d.seller, sku: d.sku } : undefined,
          )
        : (x?.qty ?? 0);
    // Release this reservation only; earlier spot orders cannot spend it.
    if (buyer.plan) {
      buyer.plan.incoming = buyer.plan.incoming.filter((r) => r.id !== d.id);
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
    const funds = yen?addMoney(addMoney(buyer.state.cash,balance[A.Payable]),balance[A.Receivable])
      :buyer.state.cash + balance[A.Payable] + balance[A.Receivable];
    const room = yen?mulDivMoney(Math.max(0,d.credit?funds:Math.min(buyer.state.cash,funds)),1,d.price,"floor"):Math.floor(
      Math.max(0, d.credit ? funds : Math.min(buyer.state.cash, funds)) /
        d.price,
    );
    const n = Math.min(d.count, sales, stock, room);
    const before = seller.state.book!.delta[A.Cost];
    const done =
      n > 0 &&
      transfer(
        seller,
        buyer,
        d.sku,
        n,
        d.price,
        d.credit,
        d.owner === d.seller ? desk?.unit : remote?.unit,
        d.owner === d.buyer ? desk?.unit : remote?.unit,
        d.selection,
      )
        ? n
        : 0;
    if (done) {
      e.trades.at(-1)!.contractId = d.id;
      if(yen){
        const amount=transactionAmount(d.price,done);
        d.amount=addMoney(d.amount,amount);
        d.profit=addMoney(d.profit,subtractMoney(amount,subtractMoney(seller.state.book!.delta[A.Cost],before)));
      }else{
        d.amount += done * d.price;
        d.profit += done * d.price - (seller.state.book!.delta[A.Cost] - before);
      }
      desk!.remaining -= done;
      remote!.remaining -= done;
    }
    d.last = done;
    d.due=yen?addMoney(d.due,d.count):d.due+d.count;
    d.delivered=yen?addMoney(d.delivered,done):d.delivered+done;
    d.reason =
      done === d.count
        ? undefined
        : (!yen && (!buyer.plan || !seller.plan)) || x?.life?.salesEnd != null
          ? "取引停止"
          : sales <= done
            ? "取引管理能力不足"
            : stock <= done
              ? "供給不足"
              : "資金不足";
    if (yen && d.reason === undefined) delete d.reason;
    recordReviewTrade(desk?.unit, week, done, d.reason);
    recordReviewTrade(remote?.unit, week, done, d.reason);
    const history = (d.history ??= []);
    history.push({
      week,
      delivered: done,
      missing: d.count - done,
      reason: d.reason,
    });
    if (history.length > 13) history.shift();
    if (remote) {
      const unit = remote.unit;
      unit.status =
        "契約履行 " + done + " / " + d.count + "個 " + (d.reason ?? "");
      if (
        all[other(d)].controller === "human" ||
        all[other(d)].views !== all[other(d)].state.units
      )
        (unit.trades ??= []).push({
          company: d.owner,
          contract: true,
          count: done,
          amount: done * d.price,
          reason: d.reason,
        });
      if (week === d.start)
        for (const id of unit.ids)
          g.economy.profiles[id].career.push(
            "第" +
              week +
              "週 " +
              all[d.owner].state.name +
              "と" +
              g.items[d.item].name +
              "の" +
              d.term +
              "週契約を締結",
          );
    }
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
      d.misses[d.reason] = yen?addMoney(d.misses[d.reason]??0,d.count-done):(d.misses[d.reason] ?? 0) + d.count - done;
    if (desk && week === d.start) {
      const peer = all[other(d)].state.name;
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
      if (done > 0 && d.term >= 13 && d.due > 0 && d.delivered >= d.due * 0.9) {
        const label = `${g.items[d.item].name} ${d.term}週継続契約満了、累計納入${d.delivered}/${d.due}個（満了時の担当チーム）`;
        if (desk)
          recordCareerFact(
            g,
            desk.unit.ids,
            all[d.owner].state.name,
            label,
            week,
          );
        if (remote)
          recordCareerFact(
            g,
            remote.unit.ids,
            all[other(d)].state.name,
            label,
            week,
          );
      }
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

  function summarize() {
    for (const c of all) {
      if (!c.views || c.views === c.state.units) continue;
      for (const u of c.views) {
        if (!isTrade(u.task)) continue;
        const parent = ownerOf(u);
        if (u.trades) for (const r of u.trades) r.item = u.task.item;
        if (parent === u) continue;
        parent.managed = (parent.managed ?? 0) + (u.managed ?? 0);
        if (u.trades) (parent.trades ??= []).push(...u.trades);
      }
    }
  }
  return { active, byCompany, review, fulfill, budgets, spot, summarize };
}
