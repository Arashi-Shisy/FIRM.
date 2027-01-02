import { weeklyYenInterest } from "./yenCashPlan";
import { yenPayrollSummary, payYenPayroll } from "./yenPayroll";
import { yenOperatingCost } from "./yenProduction";
import { resolveMoneyUnit, transactionAmount, addMoney, requirePlayableMoneyWorld } from "./money";
import { transactJPY } from "./yenTransactions";
import { assertYenCompany } from "./yenTradeExecution";
import { manufacturerOf, recordSegmentSale } from "./companySegments";
import { recordProductionMetric } from "./careerMetrics";
import {
  beginProductProfitWeek,
  recordProfitMaintenance,
  finishProductProfitWeek,
  allocateProfitFacilities,
  recordProfitSale,
} from "./productProfitCapture";
import {
  recordReviewExecution,
  recordReviewTrade,
  recordPersonnelReviewWeek,
} from "./personnelReviewEvidence";
import { operationConstraint } from "./personnelReview";
import {
  beginCareerWork,
  finishCareerWork,
  recordProductWork,
  recordServiceWork,
} from "./careerExperience";
import { productionCoefficient } from "./productionCoefficients";
import { retailCapacity, retailCoefficient } from "./retailCoefficients";
import { shopUnits } from "./retailDemand";
import {
  chooseSellerItem,
  matchRoute,
  selectedQuantity,
  selectedStock,
  type ProductSelection,
} from "./productTrade";
import { specificSelection } from "./productSelection";
import {
  beginOrgWeek,
  finishOrgWeek,
  observeOrgOperation,
  recordOrgSale,
  recordOrgPurchase,
  type OrgWeek,
} from "./orgManagement";
import { npcGuidance } from "./disclosure";
import {
  stockSlices,
  sliceRange,
  sliceQuality,
  transferredOrigins,
} from "./inventoryLots";
import { openingOutput } from "./generation";
import { recordEntry } from "./entry";
import { reviewSize, type SizeReview } from "./companySize";
import { allocateOrders, customer, type Bid } from "./allocation";
import { tradeViews } from "./portfolio";
import {
  activity,
  observe,
  redeploy,
  updateStaffing,
  type Activity,
} from "./workforce";
import { isTrade } from "./types";
import { PLAYER_BOOK_WEEKS } from "./history";
import { npcProductName } from "./naming";
import { contractRound, type Desk } from "./contracts";
import { fitOpening, operatingCost, facilityAccess } from "./facilities";
import { awareness, runMedia, results } from "./publicity";
import { decide, type Management } from "./management";
import { productionPlan, purchaseRoom, type Plan } from "./planning";
import { recordAssignments } from "./careers";
import {
  addLots,
  recordWeek,
  saleable,
  preparing,
  strategy,
} from "./lifecycle";
import { design } from "./design";
import {
  A,
  assets,
  carrying,
  closeBook,
  windDown,
  playerBook,
  playerPost,
  settle,
  sell,
} from "./accounting";
import type { Game, Item, Unit, Task, Trade } from "./types";
import type { Group } from "./economy";
import { entrant } from "./economy";
import { field, materials, roles, skill } from "./catalog";
import { indexFor, shareIndex } from "./indexes";
import { execute } from "./operations";
import { materialFlows, clearMarkets, negotiate, receive } from "./exchange";

// Corporate state is persisted sparsely. Catalogue definitions are shared only
// during a turn. No world, employee or market arrays are copied into a save.
export interface Business {
  productProfit?: Game["productProfit"];
  orgWeek?: OrgWeek;
  sizeReview?: SizeReview;
  direct?: boolean;
  reserve?: number;
  absorbed?: { by: number; week: number };
  technology?: Game["technology"];
  publicity?: Game["publicity"];
  management?: Management;
  listed?: number;
  proceeds?: number;
  shares?: number[];
  known?: number[];
  units: Unit[];
  groups: Group[];
  inventory: Record<number, Item>;
  brand: number;
  bank: number;
}
export interface Company {
  views?: Unit[];
  id: number;
  state: Game;
  employees: number[];
  output: Map<number, number>;
  plan?: Plan;
  activity?: Map<number, Activity>;
  controller: "human" | "policy";
}
export function categoryOf(c: Company, id: number) {
  const x = c.state.items[id];
  return x.own ? indexFor(c.state).categories.get(x.category!)! : id;
}
export function catalogue(g: Game) {
  return g.items
    .filter((p) => !p.own)
    .map(
      ({ name, price, q, inputs, component, mat, group, yenProcessing, yenMassProfile }) =>
        ({
          name,
          price,
          q,
          ...(g.moneyUnit==="JPY"&&yenProcessing!==undefined?{yenProcessing}:{}),
          ...(g.moneyUnit==="JPY"&&yenMassProfile!==undefined?{yenMassProfile}:{}),
          ...(inputs ? { inputs } : {}),
          ...(component ? { component } : {}),
          ...(mat ? { mat } : {}),
          ...(group ? { group } : {}),
        }) as Item,
    );
}
export function initializeBusinesses(g: Game, seed = false, standard = false) {
  g.controlledId ??= g.companies.length;
  const firms = g.economy.firms;
  if (firms.every((f) => f.business)) return;
  const originalSeed = g.seed;
  const base = catalogue(g);
  const required = base.map(() => 0),
    sellers = base.map(() => 0);
  const expanded = !!g.worldSize;
  const linesPerProduct = (plants: number) =>
    !g.industrial ? 1 : plants >= 12 ? 8 : plants >= 6 ? 2 : 1;
  function requireInputs(id: number, n: number) {
    for (const part of materials(base[id])) {
      required[part.id] += n * part.count;
      requireInputs(part.id, n * part.count);
    }
  }
  for (const f of firms)
    for (const id of f.products) {
      sellers[id]++;
      if (!standard && !base[id].mat)
        requireInputs(id, expanded ? 4.5 * linesPerProduct(f.plants) : 10);
    }
  const output = standard ? openingOutput(base, sellers) : [];
  if (standard) {
    output.forEach((n, id) => {
      if (n) requireInputs(id, n);
    });
  }
  const clients = base.map(() => 0);
  for (const info of g.companies)
    for (const id of info.buys ?? []) clients[id]++;
  const staff = firms.map(() => [] as number[]);
  g.economy.profiles.forEach((p, id) => {
    if (p.employer != null) staff[p.employer].push(id);
  });
  const anchors = new Set<number>();
  const contracted = new Set<number>();
  firms.forEach((f, i) => {
    if (f.business) return;
    const b: Business = {
      units: [],
      inventory: {},
      groups: [],
      brand: 45 + f.plants * 3,
      bank: 0,
    };
    f.business = b;
    const info = g.companies[i];
    const main = f.products[0] ?? info.buys?.[0];
    if (seed && expanded && main != null)
      b.management = { specialty: field(base[main]), events: [] };
    const add = (task: Task) => {
      if (seed && expanded && info.channel === "卸売" && isTrade(task)) {
        const pair = b.units.find(
          (u) => u.task?.role === task.role && isTrade(u.task) && !u.task.more,
        );
        if (isTrade(pair?.task)) {
          pair.task.more = [task];
          return;
        }
      }
      b.units.push({
        role: task.role,
        task,
        name: roles[task.role] + " " + (b.units.length + 1),
        ids: [],
      });
    };
    const needs = new Map<number, number>(),
      list: number[] = [];
    let next = base.length;
    const storeLines: number[] = [];
    for (const id of f.products) {
      const p = base[id];
      const sku = p.mat ? id : next++;
      if (!p.mat) {
        const focus =
          expanded && f.ceo.strategy === "価格競争"
            ? -4
            : f.ceo.strategy === "技術重視"
              ? 3
              : f.ceo.strategy === "販路重視"
                ? -3
                : 0;
        const spec = design(p, f.tech, focus);
        b.inventory[sku] = {
          ...p,
          ...(seed ? { price: spec.price, efficiency: spec.efficiency } : {}),
          own: true,
          category: p.name,
          name: seed
            ? npcProductName(
                g.companies[i].name,
                i,
                p.name,
                id,
                field(p),
                Object.values(b.inventory),
              )
            : g.companies[i].name + " " + p.name,
          launched: g.week - (g.industrial ? 52 : 13) - ((i + id) % 52),
          q: seed ? spec.q : f.tech,
          version: 1,
        };
        list.push(sku);
      }
      // Plan around 7 components or 7.5 finished units per staffed line.
      const lines = standard
        ? Math.max(
            1,
            Math.round(
              (output[id] + required[id]) / sellers[id] / (p.mat ? 7 : 7.5),
            ),
          )
        : p.mat
          ? Math.max(1, Math.ceil(required[id] / Math.max(1, sellers[id]) / 8))
          : linesPerProduct(f.plants) +
            Math.ceil(required[id] / Math.max(1, sellers[id]) / 10);
      if (standard && !p.mat)
        for (
          let j = 0;
          j < Math.ceil((lines * 0.72) / retailCoefficient(p));
          j++
        )
          storeLines.push(sku);
      for (let j = 0; j < lines; j++)
        add({ role: 1, item: sku, label: p.name + " 生産" });
      for (const m of materials(p))
        needs.set(m.id, (needs.get(m.id) ?? 0) + m.count * lines);
    }
    for (const [item, n] of needs)
      if (!f.products.includes(item)) {
        // One procurement desk aggregates the requirements of all lines.
        add({
          role: 6,
          item,
          company: -1,
          buy: true,
          count: Math.min(999, n * 10),
          credit: true,
          label: base[item].name + " 仕入",
        });
      }
    for (const id of info.buys ?? []) {
      if (base[id].mat || needs.has(id)) continue;
      if (info.channel === "卸売") {
        add({
          role: 6,
          item: id,
          buy: true,
          count: 10,
          credit: true,
          company: -1,
          label: base[id].name + " 仕入",
        });
        add({
          role: 2,
          item: id,
          buy: false,
          count: 10,
          credit: true,
          company: -1,
          label: base[id].name + " 卸売",
        });
      } else {
        list.push(id);
        if (info.channel === "小売")
          add({
            role: 6,
            item: id,
            buy: true,
            count: 10,
            credit: true,
            company: -1,
            label: base[id].name + " 仕入",
          });
      }
    }
    if (list.length && b.inventory[list[0]]?.own)
      add({
        role: 0,
        item: list[0],
        effort: f.ceo.strategy === "技術重視" ? 2 : 1,
        label: "製品改良",
      });
    const owned = list.filter((id) => b.inventory[id]?.own);
    if (standard && info.channel === "小売") {
      for (const id of list) {
        // Concentrate the first retail route, then add independent outlets.
        const slots = !anchors.has(id)
          ? Math.max(1, Math.ceil(output[id] / retailCapacity(23, base[id])))
          : 1;
        anchors.add(id);
        for (let j = 0; j < slots; j++) storeLines.push(id);
      }
    }
    const stores = Array.from(
      {
        length: Math.max(
          1,
          info.channel === "小売"
            ? Math.max(
                f.plants,
                seed && expanded
                  ? f.plants >= 6
                    ? list.length * (f.ceo.strategy === "販路重視" ? 4 : 3)
                    : Math.ceil(list.length / 2)
                  : 0,
              )
            : 0,
          storeLines.length ||
            Math.ceil(
              owned.reduce(
                (n, id) => n + 1 / retailCoefficient(b.inventory[id]),
                0,
              ) *
                0.7 *
                linesPerProduct(f.plants),
            ),
        ),
      },
      () => [] as number[],
    );
    // Some single-line suppliers sell entirely through downstream sales teams.
    const contractOnly =
      expanded &&
      owned.length === 1 &&
      f.plants === 1 &&
      (!standard || storeLines.length <= 2) &&
      sellers[f.products[0]] > 1 &&
      !contracted.has(f.products[0]) &&
      g.companies.some(
        (peer) => peer.channel === "卸売" && peer.buys?.includes(f.products[0]),
      );
    if (contractOnly) contracted.add(f.products[0]);
    else if (!standard && owned.length && list.length > stores.length) {
      const load = stores.map(() => 0);
      const work = (id: number) =>
        (b.inventory[id]?.own ? productionCoefficient(b.inventory[id]) : 1) /
        retailCoefficient(b.inventory[id] ?? base[id]);
      for (const id of [...list].sort((a, z) => work(z) - work(a))) {
        const j = load.indexOf(Math.min(...load));
        stores[j].push(id);
        load[j] += work(id);
      }
    } else
      for (
        let j = 0;
        j < Math.max(list.length, stores.length) && list.length;
        j++
      )
        stores[j % stores.length].push(storeLines[j] ?? list[j % list.length]);
    stores.forEach((items, j) => {
      if (items.length)
        add({
          role: 3,
          list: items,
          // Budget the launch markup against realised store capacity and payroll.
          rate:
            info.channel === "小売" && expanded
              ? 100 +
                Math.min(
                  25,
                  Math.ceil(
                    (100 * (g.economy.wage + 2)) /
                      (Math.max(
                        1,
                        Math.min(
                          ...items.map(
                            (id) =>
                              base[id].price * retailCoefficient(base[id]),
                          ),
                        ),
                      ) *
                        5),
                  ),
                )
              : 120,
          name: "直営" + (j + 1),
          label: "直営" + (j + 1),
        });
    });
    if (info.channel === "小売")
      for (const u of b.units) {
        const t = u.task;
        if (t?.role === 6)
          t.count = Math.min(
            999,
            stores.reduce(
              (n, items) => n + (shopUnits(base, items, 10).get(t.item) ?? 0),
              0,
            ) || 1,
          );
      }
    for (const [key, [qty, book]] of Object.entries(f.book.stock)) {
      if (!qty) continue;
      const old = base[+key];
      if (!old) throw Error("旧在庫の品目が不明です");
      const target =
        list.find((id) => b.inventory[id]?.category === old.name) ?? +key;
      b.inventory[target] = {
        ...(b.inventory[target] ?? old),
        qty,
        book,
        cost: book / qty,
        value: book / qty,
      };
    }
    if (seed) {
      // Staff incoming orders from actual counterparties, with payroll and skill costs.
      for (const id of f.products) {
        const teams = Math.max(
          1,
          Math.ceil(clients[id] / Math.max(1, sellers[id]) / 2),
        );
        for (let j = 0; j < teams; j++)
          b.units.push({
            role: 2,
            inbound: id,
            name: "法人営業 " + base[id].name + " " + (j + 1),
            ids: [],
          });
      }
      for (const id of info.buys ?? [])
        if (
          !tradeViews(b.units).some((u) => u.role === 6 && u.task?.item === id)
        )
          b.units.push({
            role: 6,
            inbound: id,
            name: "調達 " + base[id].name,
            ids: [],
          });
      // Opening working capital covers material-intensive production and the pre-game payroll.
      const exposure = Math.max(
        0,
        ...[...needs.keys()].map((id) => base[id].price),
      );
      // Fund two input cycles of eight units per line, in addition to fixed costs.
      const funds =
        b.units.length * (g.industrial ? 850 : 65) +
        (standard
          ? [...needs].reduce(
              (sum, [id, n]) => sum + base[id].price * n * 16,
              0,
            )
          : 0) +
        800 +
        (g.industrial ? 60 * exposure : 0);
      f.book.balance[A.Cash] += funds;
      f.book.balance[A.Capital] -= funds;
      f.assets += funds;
    }
    while (staff[i].length < b.units.length) {
      staff[i].push(g.people.length);
      entrant(g, i);
    }
    staff[i].forEach((id, j) => {
      const unit = b.units[j % b.units.length];
      if (unit) unit.ids.push(id);
    });
  });
  if (seed)
    for (const [id, f] of firms.entries()) {
      fitOpening(firmState(g, id, g.week, base), true);
      f.assets = assets(f.book.balance);
    }
  if (!seed) g.seed = originalSeed;
}

export function firmState(
  g: Game,
  i: number,
  week = g.week,
  base = catalogue(g),
): Game {
  const f = g.economy.firms[i],
    b = f.business!;
  const items = base.slice();
  for (const [id, p] of Object.entries(b.inventory)) items[+id] = p;
  for (const u of b.units) {
    const t = u.task ?? u.vacancy;
    if (
      (t?.role === 1 || (t?.role === 5 && t.mode === 0)) &&
      items[t.item] === base[t.item]
    )
      items[t.item] = { ...base[t.item] };
  }
  return {
    ...g,
    week,
    name: g.companies[i].name,
    items,
    units: b.units,
    orgWeek: b.orgWeek,
    productProfit: b.productProfit,
    book: f.book,
    technology: b.technology,
    publicity: b.publicity,
    brand: b.brand,
    stock: f.price,
    cash: f.book.balance[A.Cash],
    debt: f.debt,
    economy: {
      ...g.economy,
      groups: b.groups,
      bank: b.bank,
      listed: b.listed,
      proceeds: b.proceeds ?? 0,
    },
  };
}
export function companiesForWeek(
  g: Game,
  week: number,
  beforeFounding = false,
) {
  const lookup = indexFor(g, week),
    base = catalogue(g);
  const staff = g.companies.map(() => [] as number[]);
  const own: number[] = [];
  for (const [id, p] of g.economy.profiles.entries()) {
    if (g.people[id].hired) own.push(id);
    else if (p.employer != null) staff[p.employer].push(id);
  }
  const companies: Company[] = [];
  function add(state: Game, id: number, employees: number[]) {
    const output = new Map<number, number>();
    shareIndex(state, lookup);
    const c: Company = {
      state,
      id,
      employees,
      output,
      controller:
        g.controlledId === id || g.economy.firms[id]?.business?.direct
          ? "human"
          : "policy",
    };
    for (const u of tradeViews(state.units))
      if (
        (u.task?.role === 1 || u.task?.role === 2) &&
        !preparing(state.items[u.task.item])
      )
        output.set(categoryOf(c, u.task.item), u.task.item);
    companies.push(c);
  }
  for (const i of g.economy.firms.keys()) {
    add(firmState(g, i, week, base), i, staff[i]);
  }
  if (!beforeFounding && week === g.week) {
    g.book ??= playerBook(g);
    add(g, g.companies.length, own);
  }
  return companies;
}
// Actual wholesale entry for a future fully connected JPY world. The
// standard week/market entry guards still prohibit that world from running.
function transferYen(
  seller: Company, buyer: Company, sku: number, n: number, price: number,
  credit: boolean, sellerUnit?: Unit, buyerUnit?: Unit, selection?: ProductSelection,
) {
  assertYenCompany(seller); assertYenCompany(buyer);
  const from = seller.state, to = buyer.state, x = from.items[sku];
  if (from === to || seller.id === buyer.id || !x || !saleable(x) ||
      !Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(price) || price < 1 ||
      from.book?.failed != null || to.book?.failed != null || (x.qty ?? 0) < n)
    return false;
  const amount = transactionAmount(price, n);
  const available = credit
    ? addMoney(addMoney(to.cash, to.book!.balance[A.Payable]), to.book!.balance[A.Receivable])
    : to.cash;
  if (available < amount) return false;
  const id = x.own ? from.items.findIndex((p) => !p.own && p.name === x.category) : sku;
  const target = to.items[id];
  if (!target || target.own) return false;
  const ownRef = x.own ? { company: seller.id, sku } : undefined;
  const filter = { selection: selection ?? { kind: "category" as const }, ownRef };
  const parts = sliceRange(selectedStock(x, filter.selection, ownRef), n);
  if (parts.reduce((sum, part) => addMoney(sum, part.qty), 0) !== n) return false;
  transactJPY({
    seller: { state: from, item: x, sku, companyId: seller.id },
    buyer: { state: to, item: target, sku: id, companyId: buyer.id },
    quantity: n, unitPrice: price, credit, filter,
    execution: { channel: "wholesale", seller, buyer, sellerUnit, buyerUnit, selection },
  });
  return true;
}
export function transfer(
  seller: Company,
  buyer: Company,
  sku: number,
  n: number,
  price: number,
  credit: boolean,
  sellerUnit?: Unit,
  buyerUnit?: Unit,
  selection?: ProductSelection,
) {
  const sellerMode = resolveMoneyUnit(seller.state.moneyUnit),
    buyerMode = resolveMoneyUnit(buyer.state.moneyUnit);
  if (sellerMode !== buyerMode ||
      resolveMoneyUnit(seller.state.book?.moneyUnit) !== sellerMode ||
      resolveMoneyUnit(buyer.state.book?.moneyUnit) !== buyerMode)
    throw Error("取引法人の金額単位が不一致です");
  if (sellerMode === "JPY")
    return transferYen(seller, buyer, sku, n, price, credit, sellerUnit, buyerUnit, selection);
  const from = seller.state,
    to = buyer.state,
    x = from.items[sku],
    amount = n * price;
  if (
    from === to ||
    seller.id === buyer.id ||
    !x ||
    !saleable(x) ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(price) ||
    price < 1 ||
    !Number.isSafeInteger(amount) ||
    from.book?.failed != null ||
    to.book?.failed != null ||
    (x.qty ?? 0) < n ||
    (!credit && to.cash < amount) ||
    (credit &&
      to.cash + to.book!.balance[A.Payable] + to.book!.balance[A.Receivable] <
        amount)
  )
    return false;
  const id = categoryOf(seller, sku);
  if (!to.items[id]) return false;
  const ownRef = x.own ? { company: seller.id, sku } : undefined;
  const parts = sliceRange(
    selection ? selectedStock(x, selection, ownRef) : stockSlices(x, ownRef),
    n,
  );
  // Reject insufficient selected product BEFORE mutating either side.
  if (parts.reduce((sum, part) => sum + part.qty, 0) < n) return false;
  if (buyer.controller === "policy" && from.week > 0)
    activity(buyer, id).bought += n;
  const target = (to.items[id] = { ...to.items[id] });
  const lots = transferredOrigins(parts);
  const deliveredQuality = sliceQuality(parts, x.quality ?? x.q);
  const margin = x.deferred ?? 0,
    cost = carrying(x);
  sell(
    from,
    x,
    n,
    amount,
    credit,
    undefined,
    undefined,
    undefined,
    selection ? { selection, ownRef } : undefined,
  );
  recordOrgSale(from, sellerUnit, sku, n, amount, cost - carrying(x));
  recordProfitSale(from, sku, "wholesale", n, amount, cost - carrying(x));
  recordSegmentSale(
    from,
    sku,
    n,
    price,
    "wholesale",
    manufacturerOf(seller.id, from.companies.length),
    parts,
  );
  recordOrgPurchase(to, buyerUnit, amount);
  const ls = from.group,
    home = from.companies.length;
  if (
    ls &&
    (seller.id === home || ls.basis[seller.id]) &&
    (buyer.id === home || ls.basis[buyer.id])
  ) {
    ls.sales += amount;
    if (credit) ls.credit += amount;
    target.deferred =
      (target.deferred ?? 0) +
      amount -
      (cost - carrying(x)) +
      margin -
      (x.deferred ?? 0);
  }
  playerPost(to, A.Inventory, credit ? A.Payable : A.Cash, amount);
  receive(target, n, price, deliveredQuality);
  if (lots.length) addLots(target, lots);
  target.supplier = seller.id;
  from.economy.trades.push({
    week: from.week,
    from: from.name,
    to: to.name,
    item: seller.id === from.companies.length ? sku : id,
    qty: n,
    amount,
    credit,
    ...(selection && selection.kind !== "category"
      ? {
          products: lots.map((l) => ({
            ref: { company: l.company, sku: l.sku },
            qty: l.qty,
          })),
        }
      : {}),
  });
  if (sellerUnit) recordProductWork(from, sellerUnit.ids, 2, x);
  if (buyerUnit) recordProductWork(to, buyerUnit.ids, 6, target);
  recordReviewTrade(sellerUnit, from.week, n);
  recordReviewTrade(buyerUnit, to.week, n);
  return true;
}
function plan(c: Company) {
  const g = c.state;
  const available = new Set(
    c.employees.filter((id) => g.economy.profiles[id].executive == null),
  );
  for (const a of g.economy.groups)
    if (a.manager != null) available.delete(a.manager);
  for (const u of g.units) u.ids = u.ids.filter((id) => available.delete(id));
  redeploy(c, [...available]);
}
// Give a profitable sell-out its own shop and consolidate the slower lines.
function rebalanceStores(g: Game) {
  const stores = g.units.flatMap((u) =>
    u.ids.length && u.task?.role === 3 ? [u.task] : [],
  );
  if (stores.length < 2) return;
  let best = 0,
    focus = -1;
  let source: (typeof stores)[number] | undefined;
  for (const store of stores) {
    if (store.list.length < 2) continue;
    for (const id of store.list) {
      const p = g.items[id],
        w = p.weekly;
      if (p.qty || !w?.sold) continue;
      const gross = w.revenue - (w.cost ?? 0);
      if (gross > best) {
        best = gross;
        focus = id;
        source = store;
      }
    }
  }
  if (!source) return;
  const other = stores.find(
    (t) =>
      t !== source &&
      t.list.length < 4 &&
      !t.list.includes(focus) &&
      t.list.some((id) => (g.items[id].qty ?? 0) > 3),
  );
  if (!other) return;
  const rest = source.list.filter((id) => id !== focus);
  if (rest.length + other.list.length > 6) return;
  other.list = [...new Set([...other.list, ...rest])];
  source.list = [focus];
}

function reviewPartners(
  all: Company[],
  c: Company,
  t: Trade,
  ability: number,
  id: number,
) {
  const g = c.state;
  if (c.controller !== "policy" || t.contractId) return;
  if (
    t.company >= 0 &&
    all[t.company]?.plan &&
    t.review != null &&
    t.review > g.week
  )
    return;
  const lookup = indexFor(g),
    style = g.economy.firms[c.id]?.ceo.strategy;
  const candidates = t.buy ? lookup.sellers[id] : lookup.buyers[id];
  const ranked: { id: number; score: number }[] = [];
  for (const j of candidates) {
    const peer = all[j];
    if (
      j === c.id ||
      !peer?.plan ||
      (t.buy &&
        g.companies[c.id]?.channel === "卸売" &&
        g.companies[j].channel === "卸売") ||
      (!t.buy &&
        g.companies[c.id]?.channel === "卸売" &&
        g.companies[j].channel !== "小売")
    )
      continue;
    if (
      !t.buy &&
      !(peer.views ?? peer.state.units).some(
        (u) =>
          u.role === 6 &&
          u.ids.length &&
          (u.inbound === id || u.task?.item === id),
      )
    )
      continue;
    const q = negotiate(
      g,
      { ...t, company: j, owner: c.id },
      ability,
      g.week,
      peer,
    );
    const product = t.buy
      ? peer.state.items[peer.output.get(id) ?? id]
      : undefined;
    if (
      !t.buy &&
      (q.price <= (g.items[t.item].cost ?? 0) ||
        (style === "技術重視" && q.quality < g.items[id].q * 0.65))
    )
      continue;
    if (!q.accepted || !q.capacity) continue;
    const score =
      Math.min(q.capacity, t.count) * (style === "販路重視" ? 5 : 3) +
      q.price * (t.buy ? -1 : 1) * (style === "価格競争" ? 1.6 : 1) +
      q.quality * (style === "技術重視" ? 0.2 : 0.05) +
      ((q.stability ?? 45) + (q.fulfillment ?? 70)) *
        (style === "堅実経営" ? 0.09 : 0.025) +
      (product?.own
        ? awareness(product) * (style === "販路重視" ? 0.06 : 0.02)
        : 0) +
      q.credit * 0.02 -
      q.delivery +
      Math.min(13, q.history) * 0.1 +
      (j === t.company ? 2 : 0);
    ranked.push({ id: j, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  if (ranked.length) {
    t.company = ranked[0].id;
    t.backups = ranked.slice(1, 3).map((x) => x.id);
  }
  t.review = g.week + 13;
}

type Spot = ReturnType<typeof contractRound>["spot"];
function* order(
  all: Company[],
  c: Company,
  t: Trade,
  s: number,
  limit: number,
  company: number,
  desk: Desk,
  spot: Spot,
) {
  const g = c.state,
    id = categoryOf(c, t.item);
  const peer = all[company];
  const miss = (reason: string) => ({ company, count: 0, amount: 0, reason });
  if (!t.buy && preparing(g.items[t.item])) return miss("発売準備中");
  if (!peer?.plan || peer === c) return miss("取引先なし");
  const [seller, buyer] = t.buy ? [peer, c] : [c, peer];
  const original = specificSelection(t.selection);
  const key = t.buy
    ? original
      ? chooseSellerItem(seller.state, seller.id, id, original)
      : seller.output.get(id)
    : t.item;
  const { sku, selection } = matchRoute(
    seller.state,
    seller.id,
    id,
    key,
    original,
    t.buy,
    peer.state,
    buyer.plan!.assortment.get(id)?.flatMap((r) => r.filters),
  );
  if (selection && sku == null) return miss("指定製品の供給なし");
  const offer = negotiate(
    g,
    { ...t, company, count: limit, owner: c.id, selection, sourceSku: sku },
    s,
    g.week,
    peer,
  );
  if (
    t.priceLimit != null &&
    (t.buy ? offer.price > t.priceLimit : offer.price < t.priceLimit)
  )
    return miss("価格条件外");
  if (!t.buy && !offer.capacity) return miss("先方の在庫充足・資金枠なし");
  if (!offer.accepted) return miss("交渉不成立");
  if (sku == null) return miss(selection ? "指定製品の供給なし" : "供給なし");
  const source = seller.state.items[sku];
  const ownRef = source?.own ? { company: seller.id, sku } : undefined;
  const proposed = ownRef
    ? { kind: "product" as const, ref: ownRef }
    : selection;
  const stockQty = () =>
    selection
      ? selectedQuantity(seller.state.items[sku], selection, ownRef)
      : (seller.state.items[sku].qty ?? 0);

  const room = Math.min(
    purchaseRoom(
      buyer.state,
      buyer.plan!,
      id,
      offer.price,
      proposed ?? { kind: "category" },
    ),
    t.credit
      ? Infinity
      : Math.floor(
          Math.max(0, buyer.state.cash - buyer.plan!.reservedCash) /
            offer.price,
        ),
  );
  if (room <= 0) return miss("仕入資金・需要枠なし");
  const stock =
    stockQty() -
    (seller.plan!.pendingSales.get(sku) ?? 0) -
    (seller.plan!.internal.get(sku) ?? 0);
  const want = Math.min(room, limit, offer.capacity, stock);
  if (want <= 0) return miss(t.buy ? "供給不足" : "販売在庫なし");
  const cap: number = yield {
    seller: seller.id,
    buyer: buyer.id,
    item: id,
    sku,
    stock,
    want,
    ...customer(seller, buyer, id, sku, offer.price),
  };
  const available = Math.min(
    cap,
    desk.remaining - desk.held,
    purchaseRoom(
      buyer.state,
      buyer.plan!,
      id,
      offer.price,
      proposed ?? { kind: "category" },
    ),
    t.credit
      ? Infinity
      : Math.floor((buyer.state.cash - buyer.plan!.reservedCash) / offer.price),
    stockQty() -
      (seller.plan!.pendingSales.get(sku) ?? 0) -
      (seller.plan!.internal.get(sku) ?? 0),
  );
  if (available <= 0) return miss("在庫・購入枠不足");
  const match = spot(
    c,
    t,
    desk,
    company,
    id,
    offer.price,
    proposed,
    t.buy ? sku : undefined,
  );
  if (!match.other) return miss(match.reason ?? "取引管理能力不足");
  const count = Math.min(available, match.room);
  if (count <= 0) return miss(t.buy ? "供給不足" : "販売在庫なし");
  if (
    !transfer(
      seller,
      buyer,
      sku,
      count,
      offer.price,
      !!t.credit,
      t.buy ? match.other.unit : desk.unit,
      t.buy ? desk.unit : match.other.unit,
      selection,
    )
  )
    return miss("決済不可");
  match.other.remaining -= count;
  desk.remaining -= count;
  const other = match.other.unit;
  other.status =
    (t.buy ? "売却 " : "仕入 ") +
    count +
    " 個 / " +
    count * offer.price +
    "万円";
  if (peer.controller === "human" || peer.views !== peer.state.units)
    (other.trades ??= []).push({
      company: c.id,
      count,
      amount: count * offer.price,
    });
  if (!offer.history && g.week > 0) {
    for (const [team, name] of [
      [desk.unit, peer.state.name],
      [match.other.unit, g.name],
    ] as const)
      for (const i of team.ids) {
        const career = g.economy.profiles[i].career;
        const line = name + "・" + g.items[id].name + "の取引先開拓";
        if (!career.some((x) => x.endsWith(line)))
          career.push("第" + g.week + "週 " + line);
      }
  }
  return {
    company,
    count,
    amount: count * offer.price,
    reason:
      count === limit ? undefined : room === count ? "購入枠不足" : "供給不足",
  };
}

function* tradeRound(
  all: Company[],
  c: Company,
  u: Unit,
  t: Trade,
  desk: Desk,
  spot: Spot,
): Generator<Bid, void, number> {
  const a = c.state;
  const contract = t.contractId ? u.trades?.find((x) => x.contract) : undefined;
  if (t.contractId && !contract) return;
  let left = desk.remaining - desk.held;
  if (left <= 0) {
    return;
  }
  if (t.buy) {
    left = Math.min(left, purchaseRoom(a, c.plan!, t.item, 1, t.selection));
    if (left <= 0) {
      if (!contract) u.status = "在庫充足";
      return;
    }
  }
  const ability = skill(a, u, t.item);
  reviewPartners(all, c, t, ability, categoryOf(c, t.item));
  const peers = contract
    ? [
        ...(t.backups ?? []),
        ...(contract.count > 0 && contract.count < t.count ? [t.company] : []),
      ]
    : [t.company, ...(t.backups ?? [])];
  const results = [];
  for (const company of peers) {
    if (!left) break;
    // A reciprocal spot request has already consumed points. A contract uses a separate quote.
    if (desk.peers.has(company) && !(contract && company === t.company))
      continue;
    const result = yield* order(all, c, t, ability, left, company, desk, spot);
    if (c.controller === "policy" && result.reason) {
      const a = activity(c, categoryOf(c, t.item));
      if (result.reason === "供給不足" && t.buy) a.supply = 1;
      if (
        result.reason === "価格条件外" ||
        result.reason === "先方価格条件外" ||
        result.reason === "交渉不成立"
      )
        a.terms = 1;
      if (result.reason === "決済不可" && t.buy) a.funds = 1;
    }
    results.push(result);
    left -= result.count;
    if (result.reason === "取引管理能力不足") break;
  }
  if (!results.length) return;
  if (results.every((r) => !r.count))
    recordReviewTrade(u, a.week, 0, results[0].reason);
  if (!contract && c.controller === "policy" && results[0].reason)
    t.review = a.week + (results[0].count ? 4 : 1);
  const qty = results.reduce((n, x) => n + x.count, 0);
  const amount = results.reduce((n, x) => n + x.amount, 0);
  if (c.controller === "human" || contract || c.views !== a.units)
    u.trades = [...(u.trades ?? []), ...results];
  u.status =
    (contract ? u.status + " ・ スポット" : "") +
    (qty
      ? (t.buy ? "仕入 " : "売却 ") + qty + " 個 / " + amount + "万円"
      : results[0].reason);
}
export function operate(g: Game, week: number, beforeFounding = false) {
  requirePlayableMoneyWorld(g);
  const all = companiesForWeek(g, week, beforeFounding);
  // Due releases happen before contracting, production and the consumer market.
  // Work on the week draft; propagate any newly public contributor records to the root.
  for (const c of all) {
    if (c.state.book?.failed != null) continue;
    for (const [item, p] of c.state.items.entries()) {
      const due = p.life?.launch?.scheduled;
      if (!p.own || !preparing(p) || due == null || due > week) continue;
      c.state.economy.profiles = g.economy.profiles;
      strategy(c.state, { type: "product", item, action: "launch" }, c.id);
      g.economy.profiles = c.state.economy.profiles;
      // Entry records its own transition from recruitment to sales in enter().
      const management = g.economy.firms[c.id]?.business?.management;
      if (
        c.controller === "policy" &&
        c.state !== g &&
        management &&
        (!management.entry || management.entry.stage === "営業中")
      ) {
        management.events.push({
          week,
          text: p.category + "市場に参入。「" + p.name + "」を発売",
          market: categoryOf(c, item),
          sku: item,
        });
      }
      for (const u of tradeViews(c.state.units))
        if ((u.task?.role === 1 || u.task?.role === 2) && u.task.item === item)
          c.output.set(categoryOf(c, item), item);
    }
  }
  for (const c of all) c.state.economy.profiles = g.economy.profiles;
  if (week > 0) beginCareerWork(g);
  const contracts = contractRound(g, all, week);
  const plans = new Set<number>();
  const pool =
    week > 0
      ? g.economy.profiles.flatMap((p, i) =>
          p.employer == null &&
          !g.people[i].hired &&
          !p.retired &&
          !p.founder &&
          p.executive == null
            ? [i]
            : [],
        )
      : [];
  const depths = new Map<number, number>();
  function depth(id: number): number {
    if (depths.has(id)) return depths.get(id)!;
    const d = Math.max(
      0,
      ...materials(g.items[id]).map((m) => 1 + depth(m.id)),
    );
    depths.set(id, d);
    return d;
  }
  const last = 4 * (1 + Math.max(...g.items.map((_, id) => depth(id))));
  const priority = new Set<Unit>();
  const phases = Array.from({ length: last + 1 }, () => [] as (() => void)[]);
  const requests: Generator<Bid, void, number>[] = [];
  const urgent = phases.map(() => [] as (() => void)[]);
  for (const c of all) {
    const a = c.state,
      b = a.book!;
    if (b.failed != null) {
      windDown(b, week, a === g ? PLAYER_BOOK_WEEKS : undefined);
      if (a !== g) g.economy.firms[c.id].assets = assets(b.balance);
      continue;
    }
    a.economy.profiles = g.economy.profiles;
    if (c.controller === "policy") plan(c);
    if (
      a !== g &&
      a.units.some((u) => u.task?.role === 4 && !u.task.campaign)
    ) {
      const known = new Set(g.economy.firms[c.id].business!.known);
      a.people = g.people.map((p, i) => ({
        ...p,
        known: known.has(i),
        hired: g.economy.profiles[i].employer === c.id,
      }));
    }
    settle(b);
    a.cash = b.balance[A.Cash];
    if (c.controller === "policy" && week > 0 && a !== g) {
      if (week % 13 === 0) rebalanceStores(a);
      decide(c, pool, plans, beforeFounding);
      g.economy.profiles = a.economy.profiles;
      if (week % 13 === 0)
        updateStaffing(
          c,
          a.moneyUnit === "JPY"
            ? BigInt(a.cash) < BigInt(yenPayrollSummary(c).total) * 6n
            : a.cash < c.employees.reduce((sum, i) => sum + g.people[i].salary, 0) * 6,
        );
    }
    beginOrgWeek(a, week, c.employees);
    if (week > 0 && !beforeFounding && (a === g || c.controller === "human"))
      beginProductProfitWeek(
        a,
        week,
        c.employees,
        a === g ? "home" : `firm:${c.id}`,
      );
    if (a.moneyUnit === "JPY") payYenPayroll(c);
    else playerPost(
      a,
      A.Wages,
      A.Cash,
      c.employees.reduce((v, i) => v + g.people[i].salary, 0),
    );
    playerPost(
      a,
      A.Interest,
      A.Cash,
      a.moneyUnit === "JPY" ? weeklyYenInterest(a) : Math.ceil((a.debt * (g.economy.rate - 3 * a.economy.bank)) / 10000),
    );

    b.running = 0;
    for (const [, , s] of b.equipment) if (s) s.used = 0;
    c.views = tradeViews(a.units);
    const schedule = (c.plan = productionPlan(
      a,
      contracts.byCompany[c.id],
      c.id,
    ));
    if (
      week > 0 &&
      c.controller === "policy" &&
      a !== g &&
      g.economy.exchange?.[c.id]?.listed
    )
      npcGuidance(a, c.id, schedule, c.employees);
    if (schedule.sales.size) {
      const required = new Set(schedule.sales.keys());
      function mark(id: number) {
        for (const m of materials(a.items[id]))
          if (!required.has(m.id)) {
            required.add(m.id);
            mark(m.id);
          }
      }
      for (const id of schedule.sales.keys()) mark(id);
      for (const u of a.units)
        if (
          (u.task?.role === 1 || (isTrade(u.task) && u.task.buy)) &&
          required.has(u.task.item)
        )
          priority.add(u);
    }
    if (schedule.maintenance) {
      playerPost(a, A.Admin, A.Cash, schedule.maintenance);
      recordProfitMaintenance(a, schedule.maintenance);
    }
    allocateProfitFacilities(a, schedule);
    for (const x of a.items)
      if (a === g || x.own || x.qty || x.weekly)
        x.weekly = { sold: 0, revenue: 0 };
    for (const u of c.views) {
      const t = u.task;
      if (!t || !u.ids.length || t.role === 3 || t.role === 5) continue;
      const phase =
        t.role === 1 || isTrade(t) ? depth(categoryOf(c, t.item)) * 4 : 0;
      const stage =
        t.role === 1
          ? phase + 1
          : !isTrade(t)
            ? 0
            : g.companies[c.id]?.channel === "卸売" ||
                (c.controller === "human" &&
                  c.views.some(
                    (v) =>
                      isTrade(v.task) && !v.task.buy && v.task.item === t.item,
                  ))
              ? phase + (t.buy ? 2 : 3)
              : t.buy
                ? phase + 4
                : phase + 3;

      // A wholesaler may deliver one phase later than a manufacturer.
      const runAt =
        isTrade(t) && t.contractId && g.companies[t.company]?.channel === "卸売"
          ? Math.max(stage, phase + 3)
          : stage;
      (priority.has(u) ? urgent : phases)[runAt].push(() => {
        if (isTrade(t)) {
          const desk = contracts.budgets.get(u);
          if (desk)
            requests.push(tradeRound(all, c, u, t, desk, contracts.spot));
        } else {
          let limit = schedule.limits.get(u);
          if (t.role === 1 && schedule.reservedCash > 0)
            limit = Math.min(
              limit ?? 0,
              Math.floor(
                Math.max(0, a.cash - schedule.reservedCash) /
                  (a.moneyUnit === "JPY" ? yenOperatingCost(a.items[t.item]) : operatingCost(a.items[t.item])),
              ),
            );
          const progress = t.role === 0 ? (t.progress ?? 0) : 0;
          const made = t.role === 1 ? (a.items[t.item].weekly?.made ?? 0) : 0;
          const recruitmentWeeks = t.role === 4 ? (t.campaign?.weeks ?? 0) : 0;
          const yenProduction = a.moneyUnit === "JPY" && t.role === 1;
          const run = () => execute(
              a,
              t,
              skill(a, u),
              u.ids,
              limit,
              facilityAccess(schedule.facilities, u),
              yenProduction ? undefined : (qty, quality) => recordProductionMetric(a, u, qty, quality),
              manufacturerOf(c.id, g.companies.length),
              yenProduction ? { company: c, unit: u } : undefined,
            );
          u.status = yenProduction ? run() : observeOrgOperation(a, u, run);
          if (!yenProduction && (
            (t.role === 0 && (t.progress ?? 0) > progress) ||
            (t.role === 1 && (a.items[t.item].weekly?.made ?? 0) > made)
          ))
            recordProductWork(a, u.ids, t.role, a.items[t.item]);
          const constraint = operationConstraint(u.status);
          if (t.role === 1) {
            const actual = Math.max(
              0,
              (a.items[t.item].weekly?.made ?? 0) - made,
            );
            if (!yenProduction || !actual) recordReviewExecution(u, week, {
              executed: actual > 0,
              actual,
              expected: limit,
              comparable: limit != null && actual >= limit,
              constraint:
                constraint ??
                (limit != null && actual < limit
                  ? "素材・設備・資金"
                  : undefined),
            });
          } else if (t.role === 0) {
            recordReviewExecution(u, week, {
              executed: (t.progress ?? 0) > progress,
              constraint,
            });
          } else if (t.role === 4) {
            recordReviewExecution(u, week, {
              executed: t.campaign
                ? t.campaign.weeks > recruitmentWeeks
                : /^([1-9]\d*) 名を調査/.test(u.status ?? ""),
              constraint,
            });
          }
        }
      });
    }
  }
  for (const c of all) c.state.economy.profiles = g.economy.profiles;
  // Open one outbound route per surplus item. Keep the desk available to incoming orders.
  if (week > 0)
    for (const c of all) {
      if (!c.plan || c.controller !== "policy" || (week + c.id) % 13) continue;
      const a = c.state;
      for (const u of a.units) {
        const id = u.inbound;
        if (id == null || u.role !== 2 || !u.ids.length || u.task) continue;
        const sku = c.output.get(id);
        if (
          sku == null ||
          a.units.some((v) => v.task?.role === 2 && v.task.item === sku)
        )
          continue;
        const rows =
          a.economy.firms[c.id]?.business?.management?.observations ?? [];
        if (rows.length < 8) continue;
        const stock = a.items[sku].qty ?? 0;
        const typical =
          rows.reduce(
            (n, r) => n + (r.lines[id]?.made ?? 0) - (r.lines[id]?.retail ?? 0),
            0,
          ) / Math.max(1, rows.length);
        const spare = Math.floor(
          Math.min(
            stock + (c.plan.planned.get(sku) ?? 0),
            stock / 3 + Math.max(0, typical),
          ) -
            (c.plan.internal.get(id) ?? 0) -
            (c.plan.sales.get(sku) ?? 0),
        );
        if (spare <= 0) continue;
        const task: Trade = {
          role: 2,
          item: sku,
          buy: false,
          company: -1,
          count: Math.min(999, spare),
          credit: true,
          label: a.items[id].name + " 卸売",
        };
        reviewPartners(all, c, task, skill(a, u, task.item), id);
        if (task.company < 0) continue;
        u.task = task;
        phases[depth(id) * 4 + 3].push(() => {
          const desk = contracts.budgets.get(u);
          if (desk)
            requests.push(tradeRound(all, c, u, task, desk, contracts.spot));
        });
      }
    }
  contracts.review();
  const snapshots = materialFlows(g, all, depth);

  // Each stage clears contracted deliveries before discretionary orders.
  const deliveries = new Map<number, typeof contracts.active>();
  for (const d of contracts.active) {
    const stage =
      depth(d.item) * 4 +
      (g.companies[d.seller]?.channel === "卸売" ||
      ((all[d.seller].views ?? all[d.seller].state.units).some(
        (u) => u.task?.role === 2 && u.task.item === d.item,
      ) &&
        (all[d.seller].views ?? all[d.seller].state.units).some(
          (u) => isTrade(u.task) && u.task.buy && u.task.item === d.item,
        ))
        ? 3
        : 2);
    const scheduled = deliveries.get(stage) ?? [];
    scheduled.push(d);
    deliveries.set(stage, scheduled);
  }
  // Rotate ties only. Clear each distribution phase before downstream purchases.
  for (const [stage, phase] of phases.entries()) {
    snapshots.capture(stage);
    for (const d of deliveries.get(stage) ?? []) contracts.fulfill(d);
    for (const run of urgent[stage]) run();
    const start =
      (stage % 4 === 0 || (week > 0 && stage % 4 === 3)) &&
      stage > 0 &&
      phase.length
        ? Math.floor(((((week * 0.61803398875) % 1) + 1) % 1) * phase.length)
        : 0;
    for (let j = 0; j < phase.length; j++) phase[(start + j) % phase.length]();
    if (requests.length) {
      allocateOrders(requests, week);
      requests.length = 0;
    }
  }
  contracts.summarize();
  runMedia(all);
  clearMarkets(g, week, all, snapshots);
  for (const c of all) recordServiceWork(c.state, week);
  finishCareerWork(g);
  recordWeek(g, all, week);
  for (const c of all) {
    const a = c.state,
      b = a.book!;
    if (b.failed != null) continue;
    if (week > 0) recordAssignments(a, c.id);
    const result = closeBook(b, week, a === g ? PLAYER_BOOK_WEEKS : undefined);
    a.cash = b.balance[A.Cash];
    finishOrgWeek(a, b.weeks.at(-1)!, week);
    finishProductProfitWeek(a, b.weeks.at(-1)!, week);
    if (week > 0) recordPersonnelReviewWeek(a, c.id, week);

    results(a, result.sales, b.weeks.at(-1)![A.Ads], a === g);
    if (a.economy.announcement) {
      const issue = g.economy.exchange?.[c.id];
      if (issue) {
        issue.ir = { week, ...a.economy.announcement };
      }
      delete a.economy.announcement;
    }
    if (a === g) continue;
    const f = g.economy.firms[c.id],
      business = f.business!;
    if (week > 0) recordEntry(business.management, week, result.sales);
    if (week > 0 && c.controller === "policy")
      observe(c, contracts.budgets, contracts.byCompany[c.id]);
    if (week > 0) {
      const tenure = (f.ceo.tenure ??= { from: week, to: week, peak: 0 });
      tenure.to = week;
      tenure.peak = Math.max(tenure.peak, c.employees.length);
    }
    if (a.people !== g.people)
      business.known = a.people.flatMap((p, i) => (p.known ? [i] : []));
    if (a.orgWeek) business.orgWeek = a.orgWeek;
    if (a.productProfit) business.productProfit = a.productProfit;
    business.technology = a.technology;
    business.publicity = a.publicity;
    business.brand = a.brand;
    business.inventory = {};
    b.stock = {};
    f.lastSales.fill(0);
    for (const [id, x] of a.items.entries()) {
      if (x.own || x.qty || x.ad || x.weekly?.sold) business.inventory[id] = x;
      if (x.qty) b.stock[id] = [x.qty, carrying(x)];
      const sold = x.weekly?.sold ?? 0;
      if (sold) {
        const k = categoryOf(c, id);
        f.sold[k] += sold;
        f.lastSales[k] += sold;
      }
    }
    f.assets = assets(b.balance);
    f.price = a.stock;
    f.debt = a.debt;
    f.history.push({
      week,
      sales: result.sales,
      profit: result.net,
      price: f.price,
    });
    if (f.history.length > 52) f.history.shift();
    if (week >= 0 && week % 13 === 0 && b.failed == null && !business.absorbed)
      reviewSize(
        business,
        week,
        c.employees.filter(
          (id) =>
            !g.economy.profiles[id].retired &&
            g.economy.profiles[id].executive == null,
        ).length,
        f.history,
      );
  }
}
