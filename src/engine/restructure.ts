import { requirePlayableMoneyWorld } from "./money";
import { reweightSectorIndex } from "./sectorIndex";
import { markNoncashReorganization } from "./equipmentCash";
import { remapProductProfitAfterReorganization } from "./productProfitCapture";
import { remapSelection, remapStoreSelections } from "./productSelection";
import { A, openBook, post, carrying, withdraw } from "./accounting";
import { firmState } from "./business";
import {
  npcAbsorption,
  previewReorganization,
  type ReorganizationDraft,
  type OrgNode,
} from "./reorganization";
import { shiftHome } from "./startups";
import { firm, type Group } from "./economy";
import { type Game, type Unit, type Item, type Task, isTrade } from "./types";
import {
  appoint,
  ensure,
  refresh,
  notice,
  title,
  ledger,
} from "./groupControl";
import { syncStaff, join, minimum } from "./careers";
import { lines } from "./portfolio";
import { live } from "./contracts";
import { addLots, type Origin, type Ref } from "./lifecycle";
import { stockSlices, sliceRange, sliceQuality } from "./inventoryLots";
import { indexPosition, reweightStockIndex } from "./stockIndex";
import { receive } from "./exchange";
import { bookOf } from "./stocks";
import { invalidateIndex } from "./indexes";
export interface Allocation {
  products?: number[];
  inventory?: Record<number, number>;
  equipment?: number[];
  /** Reserved batches following selected units in a yen formation. */
  cohorts?: Record<string, number>;
  contracts?: number[];
}
const view = (g: Game, i: number) =>
  i === g.companies.length ? g : firmState(g, i);
function organization(
  g: Game,
  id: number,
  nodes: OrgNode[],
  original: Map<string, Unit>,
  source: number,
  sku: Map<number, number>,
  removed: Set<number>,
) {
  const home = g.companies.length,
    units: Unit[] = [],
    groups: Group[] = [];
  const keys = new Map<string, number>();
  for (const node of nodes) {
    const { kind, key, name } = node;
    if (kind === "person") continue;
    if (kind === "unit") {
      const u = structuredClone(original.get(key)!);
      ensure(u);
      while (units.some((v) => v.name === u.name)) u.name += "（承継）";
      if (+key.split(":")[0] === source) {
        const remap = (i: number) => {
          ensure(!removed.has(i), "移管製品の元会社割当を解除してください");
          return sku.get(i) ?? i;
        };
        for (const t of [u.task, u.vacancy]) if (t) mapTask(t, remap);
        if (u.retailSales)
          u.retailSales.items = Object.fromEntries(
            Object.entries(u.retailSales.items).map(([i, r]) => [remap(+i), r]),
          );
      }
      u.ids = [];
      keys.set(key, units.length);
      units.push(u);
    } else {
      keys.set(key, groups.length);
      let unique = name;
      while (groups.some((v) => v.name === unique)) unique += "（承継）";
      groups.push({
        name: unique,
        manager: null,
        children: [],
        division: kind === "division",
      });
    }
  }
  const people = new Set<number>();
  for (const n of nodes) {
    const parent = n.parent ? keys.get(n.parent) : undefined;
    if (n.kind !== "person") {
      if (parent != null) groups[parent].children.push(keys.get(n.key)!);
      continue;
    }
    const p = g.economy.profiles[n.id],
      person = g.people[n.id];
    ensure(!people.has(n.id) && p.executive == null && !p.retired);
    people.add(n.id);
    const before = person.hired ? home : p.employer;
    if (before !== id)
      p.career.push("第" + g.week + "週 " + title(g, id) + " 再編移籍");
    p.employer = id === home ? null : id;
    person.hired = id === home;
    person.unit = null;
    if (parent == null) continue;
    if (n.parent!.includes(":unit:")) {
      const u = units[parent];
      u.ids.push(n.id);
      if (person.hired) person.unit = u.name;
    } else {
      ensure(groups[parent].manager == null);
      groups[parent].manager = n.id;
    }
  }
  for (const u of units) {
    if (!u.ids.length && u.task) u.vacancy = u.task;
    syncStaff(u);
  }
  if (id === home) {
    g.units = units;
    g.economy.groups = groups;
  } else Object.assign(g.economy.firms[id].business!, { units, groups });
}
function mapTask(t: Task, map: (i: number) => number) {
  if (isTrade(t)) {
    for (const line of lines(t)) line.item = map(line.item);
  } else if (t.role === 3) {
    t.list = t.list.map(map);
    if (t.selections)
      t.selections = Object.fromEntries(
        Object.entries(t.selections).map(([i, s]) => [map(Number(i)), s]),
      );
  } else if (t.item != null) t.item = map(t.item);
  if (t.role === 0 && t.predecessor != null) t.predecessor = map(t.predecessor);
}
function rebuild(g: Game, id: number, items: Item[]) {
  const b = bookOf(g, id);
  b.stock = {};
  const inv: Record<number, Item> = {};
  items.forEach((p, i) => {
    if (p.own || p.qty || p.ad) inv[i] = p;
    if (p.qty) b.stock[i] = [p.qty, carrying(p)];
  });
  if (id === g.companies.length) g.items = items;
  else {
    const f = g.economy.firms[id];
    f.business!.inventory = inv;
    const products = new Set<number>();
    for (const u of f.business!.units) {
      const t = u.task ?? u.vacancy;
      if (t?.role === 1 || t?.role === 2) {
        const p = items[t.item];
        if (p)
          products.add(
            p.own ? g.items.findIndex((x) => x.name === p.category) : t.item,
          );
      }
    }
    f.products = [...products].filter((i) => i >= 0);
    g.companies[id].makes = f.products.slice();
  }
  refresh(g, id);
}
function lsMovesConflict(g: Game, nodes: OrgNode[], ceo?: number) {
  return g.group?.moves.some(
    (m) =>
      m.person === ceo ||
      nodes.some((n) => n.kind === "person" && n.id === m.person),
  );
}
function distinct(ids: number[], valid: number[]) {
  ensure(
    new Set(ids).size === ids.length &&
      ids.every((i) => Number.isInteger(i) && valid.includes(i)),
    "移管資産が変更されています",
  );
  return new Set(ids);
}
export function reorganize(
  g: Game,
  d: ReorganizationDraft,
  a: Allocation = {},
  npcParent?: number,
) {
  requirePlayableMoneyWorld(g);
  ensure(!Object.keys(a.cohorts??{}).length,"集計設備の選択は円設立専用です");
  const preview =
    npcParent == null
      ? previewReorganization(g, d)
      : npcAbsorption(g, d, npcParent);
  ensure(
    preview && !preview.issues.length,
    preview?.issues.join("・") || "再編権限がありません",
  );
  const e = g.economy,
    absorb = d.kind === "absorb",
    prior = g.companies.length;
  ensure(
    absorb ||
      (d.kind === "establish" && ["autonomous", "direct"].includes(d.mode)),
  );
  ensure(
    Object.keys(d.placement).every((k) =>
      preview.source.nodes.some((n) => n.key === k && n.kind !== "person"),
    ),
  );
  const deps = preview.dependencies;
  const productIds = deps.products.filter((p) => p.own).map((p) => p.id);
  const rights = distinct(absorb ? productIds : (a.products ?? []), productIds);
  const contracts = distinct(
    absorb ? deps.contracts.map((t) => t.id) : (a.contracts ?? []),
    deps.contracts.map((t) => t.id),
  );
  const src = absorb || d.source !== prior ? d.source : prior + 1;
  const dst = absorb ? preview.destination!.company : prior;
  if (!absorb) {
    ensure(d.ceo != null || d.externalCEO != null, "CEOを選択してください");
    shiftHome(g, 1);
    g.companies.push({
      name: d.name.trim(),
      rate: 100,
      plants: 1,
      buys: [],
      makes: [],
    });
    const f = firm(g, dst);
    f.book = openBook(d.capital, 0);
    f.assets = d.capital;
    f.debt = 0;
    f.foundedWeek = g.week;
    f.founded = 2026 + Math.floor((g.week - 1) / 52);
    f.business = {
      units: [],
      inventory: {},
      bank: 0,
      groups: [],
      brand: 0,
      direct: d.mode === "direct",
      management: { specialty: "新興", events: [] },
    };
    e.firms.push(f);
    e.exchange!.splice(dst, 0, {
      price: Math.max(1, Math.round(d.capital / 100)),
      listed: false,
      issued: 100,
      treasury: 0,
      founder: 0,
      founderCash: 0,
      funds: e.investors.map(() => 0),
      holders: { [src]: { qty: 100, cost: d.capital, realized: 0, income: 0 } },
      bars: [],
      events: [],
      payouts: [],
    });
    post(bookOf(g, src), A.Securities, A.Cash, d.capital);
  }
  const s = view(g, src),
    t = view(g, dst),
    sb = s.book!,
    tb = t.book!,
    home = g.companies.length;
  const original = new Map<string, Unit>();
  ensure(
    absorb || !lsMovesConflict(g, preview.right.nodes, d.ceo),
    "出向中の人員は復帰後に移管してください",
  );
  for (const org of [preview.source, preview.destination])
    if (org)
      for (const n of org.nodes)
        if (n.kind === "unit")
          original.set(n.key, (org === preview.source ? s : t).units[n.id]);
  const lotIds = distinct(
    absorb ? sb.equipment.map((_, i) => i) : (a.equipment ?? []),
    absorb
      ? sb.equipment.map((_, i) => i)
      : deps.facilities.flatMap((f) => f.lots.map((l) => l.index)),
  );
  for (const f of deps.facilities)
    for (const lot of f.lots) if (lot.dedicated) lotIds.add(lot.index);
  let inKind = 0;
  const moveValue = (account: A, n: number) => {
    if (absorb || !n) return;
    markNoncashReorganization(sb);
    markNoncashReorganization(tb);
    post(sb, A.Securities, account, n);
    post(tb, account, A.Capital, n);
    inKind += n;
  };
  sb.equipment = sb.equipment.filter((lot, i) => {
    if (!lotIds.has(i)) return true;
    tb.equipment.push(lot);
    moveValue(A.Plant, lot[0]);
    return false;
  });
  const moved = new Map<number, number>(),
    kept = new Map<number, number>();
  for (const i of rights) {
    const p = s.items[i];
    ensure(p?.own);
    moved.set(i, t.items.length);
    t.items.push(p);
    moveValue(A.Inventory, carrying(p));
  }
  const stock = absorb
    ? Object.fromEntries(
        s.items.flatMap((p, i) => (p.qty && !p.own ? [[i, p.qty]] : [])),
      )
    : (a.inventory ?? {});
  const quantities = new Set<number>();
  for (const [key, q] of Object.entries(stock)) {
    const i = +key,
      p = s.items[i];
    ensure(
      !quantities.has(i) &&
        deps.products.some((r) => r.id === i) &&
        !p.own &&
        Number.isSafeInteger(q) &&
        q >= 0 &&
        q <= (p.qty ?? 0),
      "移管数量を確認してください",
    );
    quantities.add(i);
    if (!q) continue;
    const quality = sliceQuality(
      sliceRange(stockSlices(p), q),
      p.quality ?? p.q,
    );
    const lots: Origin[] = [],
      margin = p.deferred ?? 0,
      cost = withdraw(p, q, undefined, lots),
      target = t.items[i];
    receive(target, q, cost / q, quality);
    addLots(target, lots);
    if (margin)
      target.deferred = (target.deferred ?? 0) + margin - (p.deferred ?? 0);
    moveValue(A.Inventory, cost);
  }
  const remaining = s.items.filter((_, i) => !rights.has(i));
  let next = 0;
  s.items.forEach((_, i) => {
    if (!rights.has(i)) kept.set(i, next++);
  });
  const remap = (r: Ref) => {
    if (r.company !== src) return;
    if (moved.has(r.sku)) {
      r.company = dst;
      r.sku = moved.get(r.sku)!;
    } else if (kept.has(r.sku)) r.sku = kept.get(r.sku)!;
  };
  const touched = new Set<Item>();
  function update(p: Item) {
    if (touched.has(p)) return;
    touched.add(p);
    for (const lot of p.origins ?? []) remap(lot);
    if (absorb && p.supplier === src) p.supplier = dst;
  }
  g.items.forEach(update);
  for (const f of e.firms) Object.values(f.business!.inventory).forEach(update);
  t.items.forEach(update);
  for (const m of e.markets)
    for (const p of m.products) if (p.ref) remap(p.ref);
  for (const n of g.news ?? []) if (n.product) remap(n.product);
  for (const trade of e.trades)
    for (const p of trade.products ?? []) remap(p.ref);
  for (const [i, p] of s.items.entries())
    if (p.life?.predecessor != null) {
      const old = p.life.predecessor;
      p.life.predecessor = (rights.has(i) ? moved : kept).get(old);
    }
  const removed = new Set(
    s.items.flatMap((p, i) => (p.own && !rights.has(i) ? [i] : [])),
  );
  organization(g, dst, preview.right.nodes, original, d.source, moved, removed);
  if (!absorb)
    organization(g, src, preview.left.nodes, original, d.source, kept, rights);
  const updateSelection = (r: {
    selection?: import("./productSelection").ProductSelection;
  }) => {
    if (r.selection)
      r.selection = remapSelection(
        r.selection,
        (id) => (absorb && id === src ? dst : id),
        remap,
      );
  };
  for (const contract of e.contracts) updateSelection(contract);
  if (!absorb && src === home)
    for (const r of e.trades) {
      if (r.from !== g.name) continue;
      if (moved.has(r.item))
        r.item = g.items.findIndex((v) => v.name === s.items[r.item].category);
      else r.item = kept.get(r.item) ?? r.item;
    }
  for (const c of e.contracts) {
    if (!live(c)) continue;
    const transfer = contracts.has(c.id);
    if (c.seller === src) {
      if (s.items[c.sku]?.own)
        ensure(
          transfer === rights.has(c.sku),
          "製品権利と販売契約を一緒に移管してください",
        );
      c.sku = (transfer ? moved : kept).get(c.sku) ?? c.sku;
      if (transfer) c.seller = dst;
    }
    if (c.buyer === src && transfer) c.buyer = dst;
    if (c.owner === src && transfer) c.owner = dst;
    if (transfer && c.buyer === c.seller) {
      c.status = "closed";
      c.reason = "吸収により内部契約終了";
      c.end = g.week;
      continue;
    }
    if ((!absorb || transfer) && (c.owner === src || c.owner === dst)) {
      const units =
        c.owner === home ? g.units : e.firms[c.owner].business!.units;
      ensure(
        units.some((u) =>
          lines(u.task ?? u.vacancy).some((l) => l.contractId === c.id),
        ),
        "契約担当と契約を一緒に移管してください",
      );
    }
  }
  for (const [id, units] of [
    ...e.firms.map((f) => f.business!.units),
    g.units,
  ].entries()) {
    if (absorb && id === src) continue;
    for (const u of units) {
      for (const t of [u.task, u.vacancy])
        if (t?.role === 3 && t.selections)
          t.selections = remapStoreSelections(
            t.selections,
            (id) => (absorb && id === src ? dst : id),
            remap,
          );
    }
    for (const u of units)
      for (const l of [...lines(u.task), ...lines(u.vacancy)]) {
        updateSelection(l);
        const c =
          l.contractId &&
          e.contracts.find((c) => c.id === l.contractId && live(c));
        if (
          l.contractId &&
          !c &&
          e.contracts.some(
            (c) =>
              c.id === l.contractId && c.reason === "吸収により内部契約終了",
          )
        )
          delete l.contractId;
        if (c) l.company = l.buy ? c.seller : c.buyer;
        else if (absorb && l.company === src) {
          l.company = id === dst ? -1 : dst;
          delete l.contractId;
        }
        if (absorb && l.backups)
          l.backups = [
            ...new Set(l.backups.map((i) => (i === src ? dst : i))),
          ].filter((i) => i !== l.company && i !== id);
      }
  }
  remapProductProfitAfterReorganization(
    s.productProfit,
    s.items,
    moved,
    kept,
    absorb ? [] : view(g, src).units,
    g.week,
    absorb,
  );
  if (!absorb) {
    const x = e.exchange![dst];
    x.holders[src].cost += inKind;
    x.price = Math.max(1, Math.round((d.capital + inKind) / x.issued));
    e.firms[dst].price = x.price;
    if (d.externalCEO != null) {
      const id = d.externalCEO,
        job = e.profiles[id].preference;
      join(g, id, minimum(g, id, job, dst), job, dst);
    }
    appoint(g, dst, (d.ceo ?? d.externalCEO)!, true);
    rebuild(g, src, remaining);
  } else {
    absorbLedger(g, src, dst);
  }
  rebuild(g, dst, t.items);
  for (const id of [src, dst]) {
    const b = bookOf(g, id);
    ensure(b.balance.reduce((a, b) => a + b, 0) === 0, "再編後の貸借不一致");
  }
  invalidateIndex(g);
  notice(
    g,
    [src, dst],
    absorb
      ? title(g, dst) + " が " + title(g, src) + " を吸収合併"
      : title(g, src) +
          " が " +
          title(g, dst) +
          " を設立・資本金 " +
          d.capital +
          "万円",
  );
}
function absorbLedger(g: Game, src: number, dst: number) {
  const e = g.economy,
    f = e.firms[src],
    x = e.exchange![src],
    b = f.book,
    to = bookOf(g, dst),
    ls = ledger(g);
  const before = indexPosition(g, src);
  const i = f.ceo.person;
  if (i != null) {
    const p = e.profiles[i];
    delete p.executive;
    p.employer = dst === g.companies.length ? null : dst;
    g.people[i].hired = p.employer == null;
    g.people[i].unit = null;
    p.career.push(
      "第" + g.week + "週 合併により退任・" + title(g, dst) + "に移籍",
    );
  }
  (f.formerExecutives ??= []).push({
    ...f.ceo,
    reason: "吸収合併",
    retiredWeek: g.week,
  });
  const cost = x.holders[dst].cost;
  markNoncashReorganization(to);
  markNoncashReorganization(b);

  for (const account of [
    A.Cash,
    A.Receivable,
    A.Inventory,
    A.Plant,
    A.Payable,
    A.Unpaid,
    A.Loan,
    A.Securities,
  ]) {
    const amount = b.balance[account];
    if (amount > 0) post(to, account, A.Retained, amount);
    else post(to, A.Retained, account, -amount);
  }
  post(to, A.Retained, A.Securities, cost);
  to.internalDebt = (to.internalDebt ?? 0) + (b.internalDebt ?? 0);
  for (const l of ls.loans) {
    if (l.from === src) l.from = dst;
    if (l.to === src) l.to = dst;
    if (l.from === l.to && l.amount) {
      post(to, A.Loan, A.Securities, l.amount);
      to.internalDebt -= l.amount;
      l.amount = 0;
    }
  }
  for (const m of ls.moves) {
    if (m.from === src) m.from = dst;
    if (m.to === src) m.to = dst;
  }
  ls.moves = ls.moves.filter((m) => m.from !== m.to);
  for (const basis of Object.values(ls.basis))
    if (basis.parent === src) basis.parent = dst;
  for (const y of e.exchange!) {
    const h = y.holders[src];
    if (!h) continue;
    const out = (y.holders[dst] ??= {
      qty: 0,
      cost: 0,
      income: 0,
      realized: 0,
    });
    out.qty += h.qty;
    out.cost += h.cost;
    out.income += h.income;
    out.realized += h.realized;
    delete y.holders[src];
  }
  x.holders[dst].qty = 0;
  x.holders[dst].cost = 0;
  x.treasury = x.issued;
  x.listed = false;
  f.business!.absorbed = { by: dst, week: g.week };
  delete f.business!.listed;
  f.business!.inventory = {};
  f.business!.units = [];
  f.business!.groups = [];
  f.products = [];
  g.companies[src].makes = [];
  g.companies[src].buys = [];
  b.balance.fill(0);
  b.delta.fill(0);
  b.equipment = [];
  b.stock = {};
  b.failed = g.week;
  b.internalDebt = 0;
  refresh(g, src);
  reweightStockIndex(g, src, before);
  reweightSectorIndex(g, src, before);
}
