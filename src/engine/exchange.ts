import { addMoney,assertMoney,mulDivMoney,sumMoney,transactionAmount,requirePlayableMoneyWorld, resolveMoneyUnit } from "./money";
import { transactJPY } from "./yenTransactions";
import type { YenMarketTotals } from "./yenTradeExecution";
import {
  manufacturerOf,
  recordSegmentSale,
  type Manufacturer,
} from "./companySegments";
import { shopUnits } from "./retailDemand";
import { retailTicksPerPoint, retailUnitTicks, retailPointsForUnits } from "./retailCoefficients";
import {
  chooseSellerItem,
  selectedStock,
  eligibleStoreStock,
  reserveStoreStock,
  type ProductSelection,
} from "./productTrade";
import { specificSelection } from "./productSelection";
import { recordProfitSale } from "./productProfitCapture";
import { recordOrgSale } from "./orgManagement";
import { saleable, preparing } from "./lifecycle";
import { launchChoiceBonus } from "./launchPlanning";
import {
  recordProductionBatch,
  freezeLegacyOriginQuality,
  stockSlices,
  sliceQuality,
  sliceRange,
  shelfOffers,
  type StockSlice,
} from "./inventoryLots";
import { weeklyConsumerUnits, maturePotentialSignal } from "./yenScaleProfile";
import { consumerDemand, potentialDemand } from "./consumerDemand";
import { tradeViews } from "./portfolio";
import { activity } from "./workforce";
import { MARKET_WEEKS, historyGroups, type HistorySpan } from "./history";
import { remainingYenCohort } from "./yenCohortUse";
import { finishStoreExperience } from "./yenFieldCapacity";
import { operatingCost, recordUse, retail, facilityAccess,facilityAllocation,facilityRemaining,loadFor } from "./facilities";
import { awareness, fame } from "./publicity";
import { relationKey } from "./indexes";
import { productionPlan, purchaseRoom } from "./planning";
import { firmState } from "./business";
import type { Company } from "./business";
import {
  A,
  assets,
  carrying,
  liabilities,
  sell,
  playerPost,
} from "./accounting";
import { indexFor } from "./indexes";
import {
  materials,
  inputQty,
  groups,
  field,
  motorId,
  motor,
  theaterId,
  theater,
} from "./catalog";
import type { Game, Item } from "./types";

export const segments = [
  "価格重視",
  "性能重視",
  "ブランド重視",
  "最新製品重視",
];
export interface Product {
  ref?: import("./lifecycle").Ref;
  efficiency?: number;
  previousShare?: number;
  previousRank?: number;
  name: string;
  maker: string;
  price: number;
  performance: number;
  reliability: number;
  brand: number;
  awareness: number;
  age: number;
  launchBonus?: number;
  version?: number;
  versionMixed?: boolean;
  supply: number;
  sold: number;
  bySegment: number[];
}
export interface MaterialFlow {
  contractDemand: number;
  contractSupply: number;
  spotSupply: number;
  traded: number;
  fulfilled: number;
  unmet: number;
}
export interface Market {
  material?: MaterialFlow;
  id: number;
  size: number;
  growth: number;
  trend?: number;
  potential?: number;
  driver?: string;
  deferred?: number;
  demandVariation?: number; // Last settled consumer week, multiplicative (1 = neutral).
  demand: number;
  supply: number;
  average: number;
  elasticity: number;
  tech: number;
  season: number;
  preference: number[];
  products: Product[];
  history: number[];
  closes?: [number, number][];
  quantities?: [week: number, demand: number, supply: number][];
  quarterVolumes?: [week: number, demand: number, supply: number][];
}
type Order = {
  item: number;
  company: number;
  buy: boolean;
  count?: number;
  margin?: number;
  selection?: ProductSelection;
  owner?: number;
  sourceSku?: number;
};
const bound = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
const round = (n: number) => Math.round(n * 100) / 100;
const category = (g: Game, id: number) =>
  g.items[id].own
    ? g.items.findIndex((p) => p.name === g.items[id].category)
    : id;
export function receive(
  p: Item,
  n: number,
  cost: number,
  quality: number,
  manufacturer?: Manufacturer,
) {
  freezeLegacyOriginQuality(p);
  recordProductionBatch(p, n, quality, manufacturer);
  p.book = carrying(p) + Math.round(n * cost);
  const old = p.qty ?? 0;
  const blend = (a: number, b: number) => round((old * a + n * b) / (old + n));
  p.value = blend(p.value ?? p.cost ?? p.price, cost);
  p.cost = blend(p.cost ?? p.price, cost);
  p.quality = blend(p.quality ?? p.q, quality);
  p.qty = old + n;
}
export function upgradeCatalog(g: Game) {
  const e = g.economy;
  function insert(index: number, item: Item, sellers: number[]) {
    g.items.splice(index, 0, item);
    const shift = (id: number) => (id >= index ? id + 1 : id);
    for (const { task } of g.units)
      if (task) {
        if (task.item != null) task.item = shift(task.item);
        if (task.role === 3) {
          task.list = task.list.map(shift);
          if (task.selections)
            task.selections = Object.fromEntries(
              Object.entries(task.selections).map(([i, s]) => [
                shift(Number(i)),
                s,
              ]),
            );
        }
      }
    if (!e) return;
    for (const t of e.trades) t.item = shift(t.item);
    e.prices.splice(index, 0, 100);
    e.firms.forEach((f, i) => {
      if (sellers.includes(i)) f.products.push(index);
      f.sold.splice(index, 0, 0);
      f.lastSales.splice(index, 0, 0);
    });
  }
  if (!g.items[motorId]?.component) insert(motorId, motor(), [0, 1, 4]);
  if (g.items[theaterId]?.own || g.items[theaterId]?.name !== "ホームシアター")
    insert(theaterId, theater(), [0, 3]);
}
export function upgradeMarkets(g: Game) {
  upgradeCatalog(g);
  g.economy.markets ??= [];
  for (const p of g.items)
    if (p.qty) {
      p.cost ??= p.price;
      p.value ??= p.cost;
      p.quality ??= p.q;
    }
}
function baseCost(g: Game, id: number): number {
  const p = g.items[id];
  if (p.mat && !p.component) return operatingCost(p);
  return materials(p).reduce(
    (sum, m) =>
      sum + m.count * (g.economy.markets[m.id]?.average ?? g.items[m.id].price),
    operatingCost(p),
  );
}
function pressure(m?: Market) {
  return m
    ? bound(
        (m.demand - m.supply + (m.material?.unmet ?? 0) * 0.5) /
          Math.max(1, m.demand + m.supply),
        -0.65,
        0.65,
      )
    : 0;
}
function supplier(
  g: Game,
  item: number,
  company: number,
  week: number,
  buy: boolean,
  peer?: Company,
  selection?: ProductSelection,
  sourceSku?: number,
) {
  const f = g.economy.firms[company],
    p = g.items[item],
    lookup = indexFor(g, week);
  const state = peer?.state ?? firmState(g, company, week);
  const plan =
    peer?.plan ?? productionPlan(state, lookup.contracts[company], company);
  const selected = buy && specificSelection(selection);
  const selectedSku = selected
    ? sourceSku != null
      ? state.items[sourceSku] && saleable(state.items[sourceSku])
        ? sourceSku
        : undefined
      : chooseSellerItem(state, company, item, selected)
    : undefined;
  const sku =
    selectedSku ??
    peer?.output.get(item) ??
    (peer
      ? item
      : (tradeViews(state.units).findLast((u) => {
          const t = u.task;
          return (
            t?.role === 1 &&
            !preparing(state.items[t.item]) &&
            (t.item === item || state.items[t.item].category === p.name)
          );
        })?.task?.item ?? item));
  const product = state.items[sku];
  const parts =
    selected && selectedSku != null
      ? selectedStock(
          product,
          selected,
          product.own ? { company, sku } : undefined,
        )
      : undefined;
  const quality = parts?.length
    ? sliceQuality(parts, product.quality ?? product.q)
    : (product.quality ?? product.q);
  const designPrices =
    parts?.filter((x) => x.revision?.referencePrice != null) ?? [];
  const designQty = designPrices.reduce((n, x) => n + x.qty, 0);
  const selectedPrice =
    selected && selectedSku != null
      ? designQty
        ? designPrices.reduce(
            (n, x) => n + x.qty * x.revision!.referencePrice!,
            0,
          ) / designQty
        : product.own
          ? product.price
          : p.price
      : p.price;
  const history = lookup.sales.get(item * g.companies.length + company);
  const sold = (history?.qty ?? 0) / 13;
  const stock = selected
    ? (parts?.reduce((n, x) => n + x.qty, 0) ?? 0)
    : (product.qty ?? 0);
  let made =
    !selected || (selectedSku != null && product.own)
      ? (plan.planned.get(sku) ?? 0)
      : 0;
  if (!peer && made) {
    for (const m of materials(product)) {
      const prior = lookup.volumes.get("b/" + company + "/" + m.id);
      const typical = prior
        ? Math.floor([...prior.values()].reduce((a, b) => a + b, 0) / 13)
        : 0;
      const agreed = plan.buys.get(m.id) ?? 0;
      const spot = Math.min(
        plan.orders.get(m.id) ?? 0,
        Math.max(0, typical - agreed),
      );
      made = Math.min(
        made,
        Math.floor((inputQty(state, m.id) + agreed + spot) / m.count),
      );
    }
    made = Math.min(
      made,
      Math.floor(
        Math.max(0, state.cash - plan.reservedCash) / operatingCost(product),
      ),
    );
  }
  const internal = plan.internal.get(item) ?? 0;
  let arrivals = 0;
  if (
    !peer &&
    !selected &&
    sku === item &&
    tradeViews(state.units).some(
      (u) => u.task?.role === 2 && u.task.item === item,
    )
  ) {
    const receipts = lookup.volumes.get("b/" + company + "/" + item);
    const typical = receipts
      ? Math.floor([...receipts.values()].reduce((a, b) => a + b, 0) / 13)
      : 0;
    const contracted = plan.buys.get(item) ?? 0;
    arrivals =
      contracted +
      Math.min(plan.orders.get(item) ?? 0, Math.max(0, typical - contracted));
  }
  const available = Math.max(
    0,
    stock +
      arrivals +
      (peer ? 0 : made) -
      internal -
      (plan.pendingSales.get(sku) ?? 0),
  );
  const capacity = Math.max(1, stock + made);
  const inventory = Math.max(0, stock - internal);
  const key = (buy ? "s/" : "b/") + company + "/" + item;
  const weeks = lookup.volumes.get(key);
  const sample = weeks?.size ?? 0;
  // Effective active weeks: concentrated one-off volumes contribute less.
  let sum = 0,
    squares = 0;
  if (weeks)
    for (const n of weeks.values()) {
      sum += n;
      squares += n * n;
    }
  const stability =
    sample < 3 ? undefined : Math.round((100 * sum * sum) / (13 * squares));
  const record = lookup.performance.get(key);
  const fulfillment = record
    ? Math.round((record.done * 100) / record.due)
    : undefined;
  const credit = bound(
    Math.round(
      100 *
        (1 -
          liabilities(state.book!.balance) /
            Math.max(1, f?.assets ?? assets(state.book!.balance))) -
        0.25 * (100 - (fulfillment ?? 100)),
    ),
    10,
    100,
  );
  const delivery = 1 + ((company + item) % 4);
  const cost =
    p.mat && !p.component ? Math.max(2, p.price * 0.7) : baseCost(g, item);
  const margin = 0.12 + (company % 3) * 0.035;
  const market = g.economy.markets[item];
  const reference = market?.average ?? p.price;
  const competition = lookup.rates[item].flatMap((i) =>
    i !== company
      ? [((cost * 1.2 * 0.4 + reference * 0.6) * g.companies[i].rate) / 100]
      : [],
  );
  const competing = competition.length ? Math.min(...competition) : reference;
  const ask =
    (cost * (1 + margin) * 0.4 +
      reference * 0.32 +
      competing * 0.14 +
      selectedPrice * 0.14) *
    ((g.companies[company]?.rate ?? 100) / 100) *
    (1 +
      0.23 * pressure(market) -
      (0.05 * inventory) / capacity +
      0.04 * Math.min(1, sold / capacity) -
      (credit < 50 ? 0.08 : 0));
  return {
    quality,
    capacity,
    delivery,
    credit,
    ask: bound(ask, selectedPrice * 0.45, selectedPrice * 2.5),
    available,
    stability,
    sample,
    fulfillment,
    state,
    plan,
  };
}
export function negotiate(
  g: Game,
  t: Order,
  ability = 60,
  week = g.week,
  peer?: Company,
) {
  requirePlayableMoneyWorld(g);
  const id = category(g, t.item),
    base = g.items[t.item],
    selection = specificSelection(t.selection),
    parts =
      selection && !t.buy
        ? selectedStock(
            base,
            selection,
            base.own
              ? {
                  company: t.owner ?? g.controlledId ?? g.companies.length,
                  sku: t.item,
                }
              : undefined,
          )
        : undefined,
    design = parts?.filter((s) => s.revision?.referencePrice != null) ?? [],
    designQty = design.reduce((n, s) => n + s.qty, 0),
    p = parts?.length
      ? {
          ...base,
          quality: sliceQuality(parts, base.quality ?? base.q),
          price: designQty
            ? design.reduce(
                (n, s) => n + s.qty * s.revision!.referencePrice!,
                0,
              ) / designQty
            : base.price,
          qty: parts.reduce((n, s) => n + s.qty, 0),
        }
      : base,
    m = g.economy.markets[id];
  const seller = supplier(
    g,
    id,
    t.company,
    week,
    t.buy,
    peer,
    selection,
    t.sourceSku,
  );
  const volume = Math.min(t.count ?? 10, seller.capacity);

  const relation =
    indexFor(g, week).relations.get(
      relationKey(
        g.name,
        g.companies[t.company]?.name ?? peer!.state.name,
        t.item,
      ),
    ) ?? 0;
  const leverage = bound((ability - 60) / 550 + relation * 0.003, -0.1, 0.16);
  const average = m?.average ?? p.price;
  const quality = p.quality ?? p.q;
  const demand = bound(1 + 0.3 * pressure(m), 0.75, 1.25);
  const bid =
    (average * 0.55 + p.price * 0.45) *
    (1 + (quality - 60) / 350 + fame(g) / 1000) *
    demand *
    ((g.companies[t.company]?.rate ?? 100) / 100);
  const inventory = (p.qty ?? 0) / Math.max(1, volume);
  const cost = p.cost ?? baseCost(g, id);
  const ask =
    (cost * (1 + (t.margin ?? 20) / 100) * 0.45 +
      average * 0.35 +
      seller.ask * 0.2) *
    (1 -
      Math.min(0.13, inventory * 0.01) +
      (g.cash < 100 ? -0.06 : 0) +
      Math.min(0.06, relation * 0.006));
  const buyPrice =
    seller.ask *
    (1 -
      leverage -
      0.03 * Math.min(1, volume / seller.capacity) +
      0.001 * (seller.quality - 60));
  const sellPrice = (ask * 0.35 + bid * 0.65) * (1 + leverage);
  // A factory quote excludes the retail channel's handling margin.
  const wholesale = p.mat
    ? buyPrice
    : Math.max(baseCost(g, id), buyPrice * 0.86);
  const floor =
    p.mat && t.buy && g.worldSize ? (p.component ? baseCost(g, id) + 2 : 4) : 1;
  const price = Math.max(
    Math.round(floor),
    Math.round(t.buy ? wholesale : sellPrice),
  );
  const { state, plan, available, ...details } = seller;
  const exact = t.buy
    ? available
    : purchaseRoom(
        state,
        plan,
        id,
        price,
        base.own
          ? {
              kind: "product",
              ref: {
                company: t.owner ?? g.controlledId ?? g.companies.length,
                sku: t.item,
              },
            }
          : selection,
      );
  // Conservative public estimate. Settlement always checks actual stock and cash.
  const capacity = peer
    ? exact
    : Math.ceil(exact * (0.7 + 0.003 * bound(ability, 0, 100)));
  return {
    ...details,
    history: relation,
    capacity,
    price,
    accepted: t.buy
      ? !selection || capacity > 0
      : ask <= bid * 1.55 && capacity > 0 && (!selection || !!parts?.length),
  };
}

interface Listing extends Product {
  settle: (qty: number, market?: YenMarketTotals) => void;
}
export function allocate(
  products: Product[],
  demand: number,
  m: Market,
  basePrice: number,
  reconsider = true,
) {
  let assigned = 0;
  for (let k = 0; k < 4; k++) {
    let left =
      k === 3 ? demand - assigned : Math.floor(demand * m.preference[k]);
    assigned += left;
    const scores = products.map((p) => {
      // Consumers can defer a purchase even when competing lines sell out.
      const premium =
        (p.performance - 70) / 400 +
        (p.brand - 40) / 500 -
        Math.min(0.1, p.age / 1000);
      const ceiling = [1.35, 1.55, 1.65, 1.5][k] + premium;
      if (p.price > basePrice * ceiling) return 0;
      const value = [
        (-p.price / m.average) * 2.6,
        (p.performance -
          Math.min(24, p.age / 8) -
          Math.max(0, m.tech - p.performance) * 0.25) /
          32,
        p.brand / 25,
        3 / (1 + p.age / 13),
      ][k];
      return (
        Math.exp(
          bound(
            value +
              p.reliability / 150 +
              p.awareness / 120 -
              (p.price / m.average) * m.elasticity * 0.4,
            -12,
            12,
          ),
        ) *
        (1 + (p.launchBonus ?? 0))
      );
    });
    if (!reconsider) {
      // Preserve the original small-world allocation, including its rounding order.
      while (left > 0) {
        const total = scores.reduce(
          (s, v, i) => s + (products[i].sold < products[i].supply ? v : 0),
          0,
        );
        if (!total) break;
        const n = left;
        let best = -1;
        products.forEach((p, i) => {
          if (!scores[i] || p.sold >= p.supply) return;
          if (best < 0 || scores[i] > scores[best]) best = i;
          const qty = Math.min(
            p.supply - p.sold,
            Math.floor((n * scores[i]) / total),
          );
          p.sold += qty;
          p.bySegment[k] += qty;
          left -= qty;
        });
        if (left === n) {
          const p = products[best];
          p.sold++;
          p.bySegment[k]++;
          left--;
        }
      }
      continue;
    }
    // First choices are made against the original shelf, including lots
    // exhausted by earlier cohorts. Reconsider only unmet first choices.
    let reference = 0;
    while (left > 0) {
      const weights = products.map((p, i) =>
        (reference ? p.supply > p.sold : p.supply > 0) ? scores[i] : 0,
      );
      const total = weights.reduce((a, b) => a + b, 0);
      if (!total) break;
      const cohort = left;
      let cumulative = 0,
        assignedHere = 0,
        missedValue = 0;
      left = 0;
      products.forEach((p, i) => {
        cumulative += weights[i];
        const next = Math.round((cohort * cumulative) / total);
        const wanted = next - assignedHere;
        assignedHere = next;
        if (!wanted) return;
        // Compare each alternative with the mean score of the missed choices.
        const willingness = reference
          ? Math.min(1, (scores[i] / reference) ** [1.2, 1.5, 1.8, 1.6][k])
          : 1;
        const willing = Math.round(wanted * willingness);
        const qty = Math.min(willing, p.supply - p.sold);
        p.sold += qty;
        p.bySegment[k] += qty;
        missedValue += (willing - qty) * scores[i];
        left += willing - qty;
      });
      if (left) reference = missedValue / left;
    }
  }
}
function preferences(name: string, week: number) {
  const group = Math.max(
    0,
    Object.values(groups).findIndex((s) => s.split(" ").includes(name)),
  );
  const weights = [
    [18, 36, 18, 28],
    [36, 36, 18, 10],
    [23, 12, 42, 23],
    [47, 24, 21, 8],
    [19, 32, 35, 14],
  ][group] ?? [25, 25, 25, 25];
  const adjusted = weights.map(
    (v, i) => v + 3 * Math.sin(week / 9 + i + name.length),
  );
  return adjusted.map((v) => v / adjusted.reduce((a, b) => a + b));
}

export function productStats(g: Pick<Game, "brand">, x: Item) {
  const reach = Math.min(1, (x.life?.total[2] ?? 0) / 100);
  const reputation = reach * bound(((x.quality ?? x.q) - 60) / 5, -8, 8);
  return {
    performance: x.q,
    reliability: Math.round(x.quality ?? x.q),
    brand: x.own ? Math.round(bound(g.brand + reputation, 0, 100)) : 60,
    awareness: awareness(x),
  };
}
// Snapshot each material once, after its production phase and before its first delivery.
// The same goods may be invoiced twice in transit. Only downstream use clears demand.
export function materialFlows(
  g: Game,
  all: Company[],
  depth: (id: number) => number,
) {
  const flows = new Map<
    number,
    MaterialFlow & { demand: number; buyers: Map<string, number> }
  >();
  const phases = new Map<number, Array<() => void>>();
  for (const c of all) {
    const plan = c.plan;
    if (!plan) continue;
    const a = c.state;
    const sales = new Map<number, number>();
    for (const u of c.views ?? a.units) {
      if (!u.ids.length || u.role !== 2) continue;
      const id = u.task?.role === 2 ? u.task.item : u.inbound;
      if (id != null && a.items[id]?.mat)
        sales.set(
          id,
          (sales.get(id) ?? 0) + (u.task?.role === 2 ? u.task.count : Infinity),
        );
    }
    for (const id of new Set([
      ...plan.needs.keys(),
      ...plan.sales.keys(),
      ...sales.keys(),
    ])) {
      if (!a.items[id]?.mat) continue;
      const phase = depth(id) * 4 + 2;
      const jobs = phases.get(phase) ?? [];
      jobs.push(() => {
        let flow = flows.get(id);
        if (!flow) {
          flow = {
            demand: 0,
            contractDemand: 0,
            contractSupply: 0,
            spotSupply: 0,
            fulfilled: 0,
            unmet: 0,
            traded: 0,
            buyers: new Map(),
          };
          flows.set(id, flow);
        }
        const stock = inputQty(a, id),
          due = plan.sales.get(id) ?? 0,
          ordered = plan.buys.get(id) ?? 0;
        const internal = plan.internal.get(id) ?? 0;
        const exportable = Math.min(stock, sales.get(id) ?? 0);
        const held = Math.min(due, exportable);
        flow.contractSupply += held;
        flow.spotSupply += Math.max(
          0,
          Math.min(exportable - held, stock - held - internal),
        );
        const resale = plan.resale.has(id);
        const need = resale ? internal : (plan.needs.get(id) ?? 0);
        const gap = Math.max(0, need - Math.max(0, stock - held));
        const demand = resale ? gap : Math.max(gap, ordered);
        flow.demand += demand;
        flow.contractDemand += Math.min(demand, ordered);
        if (demand) flow.buyers.set(a.name, demand);
      });
      phases.set(phase, jobs);
    }
  }
  return {
    capture(stage: number) {
      for (const fn of phases.get(stage) ?? []) fn();
    },
    flows,
  };
}
// A single real store settlement can be tested independently of the still
// unsupported whole JPY consumer-market calculation.
export function settleYenRetail(
  c: Company, u: import("./types").Unit, item: number, sold: number, price: number,
  parts: readonly StockSlice[], revenues: Map<import("./types").Unit, number>,
  market: YenMarketTotals, facilityIndices?: number[],
) {
  if (!Number.isSafeInteger(sold) || sold < 0) throw Error("店頭売上数量が不正です");
  if (!sold) return;
  const x = c.state.items[item];
  if (!x) throw Error("店頭売上品目が不正です");
  transactJPY({
    seller: { state: c.state, item: x, sku: item, companyId: c.id },
    quantity: sold, unitPrice: price, exactSlices: parts,
    filter: { selection: { kind: "category" }, ownRef: x.own ? { company: c.id, sku: item } : undefined },
    execution: {
      channel: "retail", seller: c, unit: u, revenues, market,
      usage: retailPointsForUnits(x,sold), facilityIndices,
    },
  });
}
export function clearMarkets(
  g: Game,
  week: number,
  all: Company[],
  snapshots?: ReturnType<typeof materialFlows>,
) {
  requirePlayableMoneyWorld(g);
  runMarkets(g,week,all,snapshots,false);
}

// Only for the private clone owned by advanceYenSettlementWeek.
export function settleYenStoresOnDraft(g:Game,all:Company[]){
  if(g.moneyUnit!=="JPY"||g.economyScale!=="expanded-v1"||
    all.length!==g.companies.length+1||all.at(-1)?.state!==g||
    all.some((c,i)=>c.id!==i||c.state.book?.moneyUnit!=="JPY"||c.state.week!==g.week)||
    !Number.isFinite(g.economy.demand)||!Array.isArray(g.economy.prices))
    throw Error("円店頭市場の週・法人・需要が不正です");
  runMarkets(g,g.week,all,undefined,true);
}

function yenShops(g:Game){
  const facilities=facilityAllocation(g),shops=new Map<import("./types").Unit,number>();
  for(const u of g.units){
    const t=u.task;
    if(t?.role!==3)continue;
    if(!Number.isSafeInteger(t.rate)||t.rate<=0||!t.list.length||
       t.list.some(id=>!Number.isSafeInteger(id)||!g.items[id]||g.items[id].mat)||
       !(u.facilityAllocationId||u.facilityLine))throw Error("円店舗の専用設備・品目・価格設定が不正です");
    const remaining=u.facilityAllocationId?remainingYenCohort(g,u,retail)
      :facilityRemaining(g.book,retail,facilityAccess(facilities,u));
    shops.set(u,Math.min(loadFor(g,u),Math.floor(remaining)));
  }
  return {facilities,shops};
}

function runMarkets(g:Game,week:number,all:Company[],snapshots:ReturnType<typeof materialFlows>|undefined,yen:boolean){
  const e = g.economy;
  const listings = g.items.map(() => [] as Listing[]);
  const launchCount = new Map<string, number>();
  const revenues = new Map<import("./types").Unit, number>();
  const trades = e.trades.filter((t) => t.week === week);
  for (const c of all) {
    const a = c.state;
    for (const u of a.units) {
      if (u.role !== 3) continue;
      if (u.task?.role !== 3) {
        delete u.retailSales;
        continue;
      }
      u.retailSales = { week, store: u.task.name, items: {} };
      for (const item of u.task.list)
        u.retailSales.items[item] = { qty: 0, amount: 0 };
    }
    if (a.book?.failed != null) continue;
    const storePlan=yen?yenShops(a):undefined;
    const remaining = a.items.map((x) => x.qty ?? 0);
    // Keep the exact legacy path until a store explicitly specifies origins.
    const selective = a.units.some(
      (u) =>
        u.ids.length &&
        u.task?.role === 3 &&
        u.task.list.some(
          (i) => u.task?.role === 3 && u.task.selections?.[i]?.length,
        ),
    );
    const pool = new Map<number, StockSlice[]>();
    const stockPool = (i: number) => {
      let stock = pool.get(i);
      if (!stock) {
        stock = stockSlices(
          a.items[i],
          a.items[i].own ? { company: c.id, sku: i } : undefined,
        );
        pool.set(i, stock);
      }
      return stock;
    };
    for (const x of a.items)
      if (x.category && x.launched === week)
        launchCount.set(x.category, (launchCount.get(x.category) ?? 0) + 1);
    for (const u of a.units) {
      const t = u.task;
      if (!u.ids.length || !t) continue;
      if (t.role !== 3) continue;
      revenues.set(u, 0);
      const plan = storePlan??(c.plan ??= productionPlan(a));
      const cap = plan.shops.get(u) ?? 0;
      if (!cap) {
        revenues.delete(u);
        u.status = "店舗能力不足";
        continue;
      }
      const items = [...new Set(t.list)].filter((i) => saleable(a.items[i]));
      const eligible = selective
        ? new Map(
            items.map((i) => [
              i,
              eligibleStoreStock(stockPool(i), t.selections?.[i]).reduce(
                (n, s) => n + s.qty,
                0,
              ),
            ]),
          )
        : undefined;
      const quota = shopUnits(
        a.items,
        items,
        cap,
        (i) => eligible?.get(i) ?? remaining[i],
      );
      for (const item of items) {
        const x = a.items[item],
          id = category(a, item);
        if (!saleable(x)) continue;
        const n = quota.get(item) ?? 0;
        const offset = (x.qty ?? 0) - remaining[item];
        remaining[item] -= n;
        const ownRef = x.own ? { company: c.id, sku: item } : undefined;
        const available = stockSlices(x, ownRef);
        const parts = selective
          ? reserveStoreStock(stockPool(item), n, t.selections?.[item])
          : sliceRange(available, n, offset);
        // An explicitly selected store never advertises a different SKU at zero supply.
        if (!parts.length && t.selections?.[item]?.length) continue;
        if (!parts.length)
          parts.push(
            available[0]
              ? { ...available[0], qty: 0 }
              : {
                  qty: 0,
                  quality: x.quality ?? x.q,
                  ref: ownRef,
                  kind: "unknown",
                },
          );
        for (const part of shelfOffers(parts)) {
          const { ref, qty: count, revision } = part;
          const producer = ref ? all[ref.company]?.state : undefined;
          const model = (ref ? producer?.items[ref.sku] : undefined) ?? x;
          // Historical design price/performance travel with a known manufactured
          // batch; an unidentified legacy batch never becomes the newest version.
          const historical = !!ref && count > 0;
          const reference =
            revision?.referencePrice ??
            (historical ? g.items[id].price : model.price);
          const price =
            x.life?.price ??
            Math.max(
              1,
              yen ? Math.max(mulDivMoney(reference,t.rate,100,"round"),
                x.qty?mulDivMoney(carrying(x,"JPY"),t.rate,transactionAmount(100,x.qty),"round"):0)
                :Math.round((Math.max(reference, x.cost ?? 0) * t.rate) / 100),
            );
          if(yen && assertMoney(price)<1)throw Error("円店頭価格が不正です");
          const launchBonus = launchChoiceBonus(model, week);
          listings[id].push({
            ...(launchBonus ? { launchBonus } : {}),
            ...(ref ? { ref } : {}),
            ...(revision?.version == null ? {} : { version: revision.version }),
            ...(revision?.efficiency != null
              ? { efficiency: revision.efficiency }
              : !historical && model.efficiency
                ? { efficiency: model.efficiency }
                : {}),
            name: model.name,
            maker: a.name + " / " + t.name,
            price,
            age: Math.max(0, week - (model.launched ?? 1)),
            ...productStats(producer ?? a, model),
            ...(historical
              ? {
                  performance:
                    revision?.performance ?? Math.round(part.quality),
                  reliability: Math.round(part.quality),
                }
              : {}),
            // A shop can advertise a stocked category, even when the maker is known.
            awareness: Math.max(awareness(x), awareness(model)),
            supply: count,
            sold: 0,
            bySegment: [0, 0, 0, 0],
            settle: (sold, market) => {
              if (resolveMoneyUnit(a.moneyUnit) === "JPY") {
                if (!market) throw Error("店頭市場の円会計集計が未準備です");
                settleYenRetail(c, u, item, sold, price, sliceRange(part.parts, sold), revenues, market, u.facilityAllocationId?undefined:facilityAccess(plan.facilities, u));
                return;
              }
              const before = carrying(x);
              // Sales are assigned to the actual lots offered from this particular
              // store; use FIFO within the selected design, never another version.
              const actualParts = sliceRange(part.parts, sold);
              for (const slice of actualParts)
                sell(
                  a,
                  x,
                  slice.qty,
                  slice.qty * price,
                  false,
                  ref ?? null,
                  undefined,
                  slice,
                );
              recordOrgSale(
                a,
                u,
                item,
                sold,
                sold * price,
                before - carrying(x),
              );
              recordProfitSale(
                a,
                item,
                "retail",
                sold,
                sold * price,
                before - carrying(x),
              );
              recordSegmentSale(
                a,
                item,
                sold,
                price,
                "retail",
                manufacturerOf(c.id, g.companies.length),
                actualParts,
              );
              if (sold) {
                recordUse(
                  a.book!,
                  retail,
                  (sold * retailUnitTicks(x)) / retailTicksPerPoint,
                  facilityAccess(plan.facilities, u),
                );
                if (c.controller === "policy") activity(c, id).retail += sold;
              }
              const actual = u.retailSales!.items[item];
              actual.qty += sold;
              actual.amount += sold * price;
              revenues.set(u, revenues.get(u)! + sold * price);
            },
          });
        }
      }
    }
  }
  for (const [id, p] of g.items.entries()) {
    if (p.own || p.mat) continue;
    const previous = e.markets[id],
      products = listings[id];
    const supply = products.reduce((s, x) => yen?addMoney(s,x.supply):s+x.supply, 0);
    const tech = Math.max(1, ...products.map((x) => x.performance));
    const season = 1 + 0.14 * Math.cos((2 * Math.PI * (week + id * 5)) / 52);
    const preference = preferences(
      p.group ? groups[p.group as keyof typeof groups].split(" ")[0] : p.name,
      week,
    );
    const elasticity = 0.65 + preference[0] * 2;
    const average = previous?.average ?? p.price;
    const offered = yen?mulDivMoney(sumMoney(products.map(x=>transactionAmount(x.price,x.supply))),1,Math.max(1,supply),"round"):
      products.reduce((s, x) => s + x.price * x.supply, 0) /
      Math.max(1, supply);
    const launches = launchCount.get(p.name) ?? 0;
    const base = yen&&p.yenMassProfile==="mass-v1"
      ? Math.max(1,weeklyConsumerUnits(p,g.yenPopulation!))
      : g.worldSize
      ? potentialDemand(g.worldSize, !!g.industrial, yen?p.price/10000:p.price, id)
      : 14 +
        ((id * 7) % 10) +
        Math.round(
          preferences(
            p.group
              ? groups[p.group as keyof typeof groups].split(" ")[0]
              : p.name,
            0,
          )[3] * 30,
        );
    const reference = previous?.average ?? p.price;
    const innovation = Math.min(
      1,
      launches * 0.4 + Math.max(0, tech - (previous?.tech ?? tech)) / 20,
    );
    const affordability = bound(1 - reference / (p.price * 1.25), -0.5, 0.5);
    const signal = yen&&g.yenMatureSeed?maturePotentialSignal(innovation,e.demand):innovation + affordability + (e.demand - 100) / 150;
    const trend = bound(
      (previous?.trend ?? 0) * 0.88 + signal * 0.006,
      -0.018,
      0.018,
    );
    const potential = bound(
      (previous?.potential ?? base) * (1 + trend),
      base * 0.55,
      base * 1.8,
    );
    const size = Math.round(potential);
    const driver =
      innovation > 0
        ? "新製品・性能向上"
        : Math.abs(affordability) > Math.abs((e.demand - 100) / 150)
          ? affordability < 0
            ? "成約単価の高止まり"
            : "手頃な成約単価"
          : e.demand >= 100
            ? "景況の強さ"
            : "景況の弱さ";
    const baselineDemand =
      size *
      season *
      Math.pow(
        bound((supply ? offered : average) / p.price, 0.65, 2),
        -elasticity,
      );
    // Keep legacy small worlds unchanged. Expanded worlds use the saved
    // capital seed as a stable key, including after save restoration.
    const variation =
      g.industrial && e.capitalSeed != null
        ? consumerDemand(baselineDemand, e.capitalSeed, week, p.name, field(p))
        : undefined;
    const demand = variation?.demand ?? Math.round(baselineDemand);
    const m: Market = {
      id,
      size,
      trend,
      potential,
      driver,
      growth: previous ? round(100 * (size / previous.size - 1)) : 0,
      demand,
      ...(variation ? { demandVariation: variation.factor } : {}),
      supply,
      average,
      elasticity,
      tech,
      season,
      preference,
      products: [],
      history: [],
    };
    if(yen && (assertMoney(p.price)<1||assertMoney(average)<1||assertMoney(demand)<0))
      throw Error("円市場の基準価格・需要が不正です");
    allocate(products, demand, m, p.price, !!g.industrial);
    let sold = 0,
      amount = 0;
    for (const { settle, ...x } of products) {
      if (resolveMoneyUnit(g.moneyUnit) === "JPY") {
        const totals = { sold, amount };
        settle(x.sold, totals);
        sold = totals.sold; amount = totals.amount;
      } else {
        settle(x.sold);
        sold += x.sold;
        amount += x.price * x.sold;
      }
      m.products.push(x);
    }
    m.deferred = Math.min(demand, supply) - sold;
    if (sold) m.average = yen?mulDivMoney(amount,1,sold,"round"):Math.round((100 * amount) / sold) / 100;
    if (previous) {
      const total = previous.products.reduce((v, x) => v + x.sold, 0);
      const sorted = previous.products.slice().sort((a, b) => b.sold - a.sold);
      const old = new Map(
        sorted.map((x) => [JSON.stringify([x.maker, x.name]), x.sold]),
      );
      const ranks = new Map<number, number>();
      sorted.forEach((x, i) => {
        if (!ranks.has(x.sold)) ranks.set(x.sold, i + 1);
      });
      for (const x of m.products) {
        const n = old.get(JSON.stringify([x.maker, x.name]));
        if (total && n != null) {
          x.previousShare = round((100 * n) / total);
          x.previousRank = ranks.get(n);
        }
      }
    }
    m.history = [...(previous?.history ?? []), m.average].slice(-MARKET_WEEKS);
    m.closes = previous?.closes ?? [];
    m.quantities = previous?.quantities;
    m.quarterVolumes = previous?.quarterVolumes;
    e.markets[id] = m;
  }
  for (const [u, amount] of revenues) u.status = "店頭売上 " + amount + (yen?"円":"万円");
  if(yen)for(const {state} of all)for(const u of state.units)
    if(u.task?.role===3 && u.fieldStaff?.count && revenues.has(u))finishStoreExperience(state,u,loadFor(state,u));
  g.items.forEach((p, id) => {
    const prev = e.markets[id];
    if (p.mat) {
      const deals = trades.filter((t) => t.item === id && t.amount);
      const qty = deals.reduce((s, t) => yen?addMoney(s,t.qty):s+t.qty, 0);
      const amount = deals.reduce((s, t) => yen?addMoney(s,t.amount!):s+t.amount!, 0);
      const average = qty ? (yen?mulDivMoney(amount,1,qty,"round"):round(amount / qty)) : (prev?.average ?? p.price);
      const snapshot = snapshots?.flows.get(id);
      let fulfilled = 0;
      for (const t of deals) {
        const left = snapshot?.buyers.get(t.to) ?? 0;
        const used = Math.min(left, t.qty);
        fulfilled += used;
        if (used) snapshot!.buyers.set(t.to, left - used);
      }
      const demand = snapshot?.demand ?? 0,
        contractSupply = snapshot?.contractSupply ?? 0,
        spotSupply = snapshot?.spotSupply ?? 0;
      e.markets[id] = {
        id,
        demand,
        supply: contractSupply + spotSupply,
        material: {
          contractDemand: snapshot?.contractDemand ?? 0,
          contractSupply,
          spotSupply,
          traded: qty,
          fulfilled,
          unmet: demand - fulfilled,
        },
        average,
        size: demand,
        growth: 0,
        elasticity: 1,
        season: 1,
        tech: 60,
        products: [],
        preference: [],
        history: [...(prev?.history ?? []), average].slice(-MARKET_WEEKS),
        closes: prev?.closes ?? [],
        quantities: prev?.quantities,
        quarterVolumes: prev?.quarterVolumes,
      };
    }
    const market = e.markets[category(g, id)];
    if (!p.own) {
      const recent = (market.quantities ??= []);
      recent.push([week, market.demand, market.supply]);
      if (recent.length > MARKET_WEEKS) recent.shift();
      if (week % 13 === 0) {
        market.closes!.push([week, market.average]);
        const rows = recent.slice(-13);
        if (rows.length === 13 && rows[0][0] === week - 12)
          (market.quarterVolumes ??= []).push([
            week,
            rows.reduce((sum, r) => sum + r[1], 0),
            rows.reduce((sum, r) => sum + r[2], 0),
          ]);
      }
    }
    e.prices[id] = yen?mulDivMoney(market.average,100,p.price,"round"):Math.round((100 * market.average) / p.price);
  });
  for (const c of all) {
    const a = c.state;
    if (a.book?.failed) continue;
    if (week > 0 && week % 4 === 0) {
      let sales = 0,
        score = 0;
      for (const x of a.items) {
        if (!x.own || !x.weekly?.sold) continue;
        const m = e.markets[indexFor(a, week).categories.get(x.category!)!];
        const n = x.weekly.sold;
        sales += n;
        score +=
          n * ((x.quality ?? x.q) - 60 - Math.max(0, m.tech - x.q) * 0.6);
      }
      const stable = a.items.some(
        (x) =>
          x.own &&
          x.life?.rows.slice(-3).filter((r) => r[2] > 0).length === 3 &&
          x.weekly?.sold,
      );
      const target = sales
        ? bound(
            45 +
              Math.min(7, Math.sqrt(sales)) +
              (stable ? 6 : 0) +
              score / sales,
            10,
            95,
          )
        : 0;
      a.brand = bound(a.brand + Math.sign(target - a.brand), 0, 100);
    }
    if(yen)continue; // Keep the audited yen carrying amount through the store close.
    for (const [id, p] of a.items.entries())
      if (p.qty) {
        const market = e.markets[category(a, id)];
        const decay = p.mat
          ? 0.002
          : 0.006 + Math.max(0, market.tech - p.q) / 1500;
        const before = carrying(p);
        p.value = Math.max(0, (p.value ?? p.cost ?? p.price) * (1 - decay));
        {
          p.book = Math.min(before, Math.round(p.value * p.qty));
          if (p.deferred && p.deferred > 0)
            p.deferred = Math.max(0, p.deferred - (before - p.book));
          playerPost(a, A.Loss, A.Inventory, before - p.book);
        }
      }
  }
}

// Display-only market history, using recorded quarter totals and closing prices.
export function marketHistory(
  m: Market | undefined,
  metric: number,
  span: HistorySpan,
  lastWeek: number,
) {
  if (!m) return [];
  if (span === 1) {
    if (metric)
      return (m.quantities ?? []).map((r) => ({
        week: r[0],
        value: r[metric as 1 | 2],
      }));
    const end = m.quantities?.at(-1)?.[0] ?? lastWeek;
    return m.history.map((value, i) => ({
      week: end - m.history.length + i + 1,
      value,
    }));
  }
  const rows = metric
    ? (m.quarterVolumes ?? []).map((r) => ({
        week: r[0],
        value: r[metric as 1 | 2],
      }))
    : (m.closes ?? []).map((r) => ({ week: r[0], value: r[1] }));
  if (span === 13) return rows;
  return historyGroups(rows, (r) => r.week, 52).map((group) => ({
    week: group.at(-1)!.week,
    value: metric
      ? group.reduce((sum, r) => sum + r.value, 0)
      : group.at(-1)!.value,
  }));
}
