import type { Game } from "./types";
import { facilityDepreciation } from "./accounting";
import { tradePoints, loadPoints } from "./types";
import { materials } from "./catalog";
import { forecast, throughput, maxPerformance, type Effort } from "./design";
import {
  operatingCost,
  facility,
  packageFor,
  retail,
  FACILITY_CAPACITY_LIMIT,
} from "./facilities";
import { productionCoefficient } from "./productionCoefficients";
import { retailCapacity } from "./retailCoefficients";
import { byProduct } from "./lifecycle";
import { offers } from "./partners";
import {
  planningScope,
  samePlanningScope,
  type PlanningScope,
} from "./planningRoom";

/** Editable assumptions only. Not executable and never creates a SKU. */
export type ProductBrief = {
  version: 1;
  id: string;
  name: string;
  scope: PlanningScope;
  category: number;
  categoryName: string;
  baselineWeek: number;
  performance: number;
  segment: number;
  wholesalePrice: number;
  retailPrice: number;
  developmentMembers: number;
  developmentAbility: number;
  developmentWage: number;
  effort: Effort;
  focus: number;
  researchFee: number;
  factoryLines: number;
  factorySize: "small" | "large";
  factoryMembers: number;
  factoryAbility: number;
  procurementMembers: number;
  salesMembers: number;
  salesAbility: number;
  stores: number;
  storeSize: "small" | "large";
  storeMembers: number;
  storeAbility: number;
  operatingWage: number;
  weeklyProduction: number;
  wholesaleTarget: number;
  retailTarget: number;
  stockTarget: number;
  weeklyAds: number;
  notes: string;
};
export const productBriefLimits = { count: 20, storageChars: 1_000_000 };
export function newProductBrief(
  g: Game,
  id: string,
  category: number,
): ProductBrief {
  const p = g.items[category];
  if (!p || p.mat || p.own) throw Error("商品カテゴリを選択してください");
  const wage = Math.min(100, Math.max(1, Math.ceil(g.economy.wage)));
  return {
    version: 1,
    id,
    name: p.name + " 企画",
    scope: planningScope(g),
    category,
    categoryName: p.name,
    baselineWeek: g.week,
    performance: 80,
    segment: 0,
    wholesalePrice: p.price,
    retailPrice: Math.max(1, Math.round(p.price * 1.2)),
    developmentMembers: 2,
    developmentAbility: 60,
    developmentWage: wage,
    effort: 1,
    focus: 0,
    researchFee: 12,
    factoryLines: 1,
    factorySize: "small",
    factoryMembers: 2,
    factoryAbility: 60,
    procurementMembers: 1,
    salesMembers: 1,
    salesAbility: 60,
    stores: 1,
    storeSize: "small",
    storeMembers: 1,
    storeAbility: 60,
    operatingWage: wage,
    weeklyProduction: 10,
    wholesaleTarget: 5,
    retailTarget: 5,
    stockTarget: 10,
    weeklyAds: 3,
    notes: "",
  };
}
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const bounded = (x: unknown, min: number, max: number) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
const text = (x: unknown, max: number) =>
  typeof x === "string" && x.length > 0 && x.length <= max;
export function isProductBrief(value: unknown): value is ProductBrief {
  if (!obj(value)) return false;
  const p = value as unknown as ProductBrief;
  return (
    p.version === 1 &&
    text(p.id, 120) &&
    text(p.name, 120) &&
    obj(p.scope) &&
    text(p.scope.world, 120) &&
    text(p.scope.name, 120) &&
    (p.scope.company === "home" ||
      bounded(p.scope.company, 0, Number.MAX_SAFE_INTEGER)) &&
    bounded(p.category, 0, Number.MAX_SAFE_INTEGER) &&
    text(p.categoryName, 120) &&
    bounded(p.baselineWeek, 1, Number.MAX_SAFE_INTEGER) &&
    bounded(p.performance, 1, maxPerformance) &&
    bounded(p.segment, 0, 3) &&
    bounded(p.wholesalePrice, 1, 999999) &&
    bounded(p.retailPrice, 1, 999999) &&
    bounded(p.developmentMembers, 1, 100) &&
    bounded(p.developmentAbility, 0, 100) &&
    bounded(p.developmentWage, 1, 100) &&
    bounded(p.effort, 0, 2) &&
    bounded(p.focus, -10, 10) &&
    bounded(p.researchFee, 1, 999) &&
    bounded(p.factoryLines, 0, 99) &&
    (["small", "large"] as const).includes(p.factorySize) &&
    bounded(p.factoryMembers, 0, 100) &&
    bounded(p.factoryAbility, 0, 100) &&
    bounded(p.procurementMembers, 0, 100) &&
    bounded(p.salesMembers, 0, 100) &&
    bounded(p.salesAbility, 0, 100) &&
    bounded(p.stores, 0, 99) &&
    (["small", "large"] as const).includes(p.storeSize) &&
    bounded(p.storeMembers, 0, 100) &&
    bounded(p.storeAbility, 0, 100) &&
    bounded(p.operatingWage, 1, 100) &&
    bounded(p.weeklyProduction, 0, 999999) &&
    bounded(p.wholesaleTarget, 0, 999999) &&
    bounded(p.retailTarget, 0, 999999) &&
    bounded(p.stockTarget, 0, 999999) &&
    bounded(p.weeklyAds, 0, 999999) &&
    typeof p.notes === "string" &&
    p.notes.length <= 2000
  );
}
export function validBriefFor(g: Game, p: ProductBrief) {
  return (
    isProductBrief(p) &&
    samePlanningScope(p.scope, planningScope(g)) &&
    !!g.items[p.category] &&
    !g.items[p.category].own &&
    !g.items[p.category].mat &&
    g.items[p.category].name === p.categoryName
  );
}
const median = (values: number[]) => {
  const q = values.filter(Number.isFinite).sort((a, b) => a - b);
  return q.length
    ? (q[Math.floor(q.length / 2)] + q[Math.floor((q.length - 1) / 2)]) / 2
    : undefined;
};
/** Uses the same actual public listings and quote estimates as existing market
 * analysis. No unpublished design, future RNG, state writes or fake inventory. */
export function briefMarket(g: Game, category: number, salesAbility = 60) {
  const p = g.items[category];
  if (!p || p.mat || p.own) return undefined;
  const m = g.economy.markets[category],
    owner = g.controlledId ?? g.companies.length;
  const listed = (m?.products ?? []).filter(
    (x) => x.supply > 0 && Number.isFinite(x.performance),
  );
  const highest = listed.reduce<(typeof listed)[number] | undefined>(
    (best, x) => (!best || x.performance > best.performance ? x : best),
    undefined,
  );
  const rivals = byProduct(listed.filter((x) => x.ref?.company !== owner));
  // Category quotes are current indicative capacities; not signed buyers for
  // the unbuilt SKU and not guaranteed acceptance at proposed price.
  const quotes = offers(g, category, false, salesAbility).filter(
    (q) => q.capacity > 0 && q.staffing.candidates > 0,
  );
  const materialRows = materials(p).map((m) => {
    const x = g.items[m.id],
      observed = g.economy.markets[m.id]?.average;
    const basis =
      (x.qty ?? 0) > 0 && x.cost != null
        ? "現有在庫平均原価"
        : observed != null && observed > 0
          ? "前週市場参考"
          : "基準単価";
    return {
      id: m.id,
      name: m.name,
      count: m.count,
      unitCost:
        basis === "現有在庫平均原価"
          ? x.cost!
          : basis === "前週市場参考"
            ? observed!
            : x.price,
      basis,
    };
  });
  return {
    category,
    week: g.week - 1,
    highest: highest && {
      name: highest.name,
      performance: highest.performance,
      price: highest.price,
    },
    medianPerformance: median(rivals.map((x) => x.performance)),
    medianPrice: median(rivals.map((x) => x.price)),
    rivals: rivals.length,
    demand: m?.demand,
    supply: m?.supply,
    sold: m?.products.reduce((sum, x) => sum + x.sold, 0),
    average: m?.average,
    preference: m?.preference.slice(),
    quotes: quotes.map((q) => ({
      name: q.name,
      company: q.company,
      capacity: q.capacity,
      price: q.price,
    })),
    materialRows,
  };
}
export type BriefMarket = NonNullable<ReturnType<typeof briefMarket>>;
const team = (ability: number, members: number) =>
  members ? ability * Math.sqrt(members) : 0;
// Allocate scarce output proportional to the two sales channels, never sell
// the same finished unit twice. A tie follows declared wholesale/retail order.
function share(sale: [number, number], available: number): [number, number] {
  const total = sale[0] + sale[1];
  if (!total) return [0, 0];
  if (total <= available) return sale;
  const ideal = (sale[0] * available) / total;
  const first = Math.round(ideal);
  return [first, available - first];
}
export function estimateProductBrief(
  g: Game,
  p: ProductBrief,
  market: BriefMarket | undefined = briefMarket(g, p.category, p.salesAbility),
) {
  if (
    !validBriefFor(g, p) ||
    !market ||
    market.category !== p.category ||
    market.week !== g.week - 1
  )
    return undefined;
  const base = g.items[p.category];
  const spec = forecast(
    g,
    {
      role: 0,
      item: p.category,
      label: p.name,
      name: p.name,
      goal: p.performance,
      effort: p.effort,
      focus: p.focus,
      investment: p.researchFee,
    },
    team(p.developmentAbility, p.developmentMembers),
    p.developmentMembers,
  );
  // A hypothetical item value is local to this calculation. It is never placed
  // in inventory, catalogue, Game or planningScenario, nor passed to execute.
  const idea = { ...base, q: spec.q, efficiency: spec.efficiency };
  const factory = packageFor(facility(base), p.factorySize === "large"),
    store = packageFor(retail, p.storeSize === "large");
  const factoryLots = Math.min(
    p.factoryLines,
    Math.floor(FACILITY_CAPACITY_LIMIT / factory.capacity),
  );
  const storeLots = Math.min(
    p.stores,
    Math.floor(FACILITY_CAPACITY_LIMIT / store.capacity),
  );
  const factoryCap = p.factoryMembers
    ? Math.min(
        throughput(idea, team(p.factoryAbility, p.factoryMembers), 0),
        Math.floor(factory.capacity * productionCoefficient(idea)),
      ) * factoryLots
    : 0;
  const storePoints = p.storeMembers
    ? Math.min(
        store.capacity,
        3 + Math.floor(team(p.storeAbility, p.storeMembers) / 12),
      )
    : 0;
  const retailCap = retailCapacity(storePoints, idea) * storeLots;
  const quoteSlots = p.salesMembers
    ? Math.min(
        3,
        Math.floor(
          tradePoints(team(p.salesAbility, p.salesMembers)) / loadPoints.spot,
        ),
      )
    : 0;
  const quotes = [...market.quotes]
    .sort((a, b) => b.capacity - a.capacity || a.company - b.company)
    .slice(0, quoteSlots);
  const wholesaleCap = quotes.reduce((sum, q) => sum + q.capacity, 0);
  const preference = market.preference?.[p.segment];
  const segmentDemand =
    market.demand != null && preference != null
      ? p.segment === 3
        ? market.demand -
          (market.preference ?? [])
            .slice(0, 3)
            .reduce((n, share) => n + Math.floor(market.demand! * share), 0)
        : Math.floor(market.demand * preference)
      : undefined;
  const materialCost = market.materialRows.reduce(
    (sum, row) => sum + row.count * row.unitCost,
    0,
  );
  const variableCost = materialCost + operatingCost(base);
  const production =
    market.materialRows.length && !p.procurementMembers
      ? 0
      : Math.min(p.weeklyProduction, factoryCap);
  const operatingStaff =
    p.factoryLines * p.factoryMembers +
    p.stores * p.storeMembers +
    p.procurementMembers +
    p.salesMembers;
  const wages = operatingStaff * p.operatingWage;
  const maintenance = factory.fee * p.factoryLines + store.fee * p.stores;
  const depreciation =
    p.factoryLines *
      facilityDepreciation([factory.cost, factory.life, factory]) +
    p.stores * facilityDepreciation([store.cost, store.life, store]);
  const fixedCash = wages + maintenance + p.weeklyAds,
    fixed = fixedCash + depreciation;
  const research = spec.weeks * spec.fee,
    developmentWages = spec.weeks * p.developmentMembers * p.developmentWage;
  const purchase = factory.cost * p.factoryLines + store.cost * p.stores,
    openingStock = Math.round(p.stockTarget * variableCost);
  const productionSpend = Math.round(production * variableCost);
  const target = p.wholesaleTarget + p.retailTarget;
  const weightedPrice = target
    ? (p.wholesalePrice * p.wholesaleTarget + p.retailPrice * p.retailTarget) /
      target
    : undefined;
  const unitMargin =
    weightedPrice == null ? undefined : weightedPrice - variableCost;
  const breakEven =
    unitMargin != null && unitMargin > 0
      ? Math.ceil(fixed / unitMargin)
      : undefined;
  const scenarios = (
    [
      ["悲観", 0.6],
      ["標準", 0.8],
      ["楽観", 1],
    ] as const
  ).map(([label, factor]) => {
    const rawWholesale = Math.min(
      Math.floor(p.wholesaleTarget * factor),
      wholesaleCap,
    );
    // If no observed segment demand, sales remain an editable target assumption
    // and the UI explicitly marks the market cap as unknown.
    const rawRetail = Math.min(
      Math.floor(p.retailTarget * factor),
      retailCap,
      segmentDemand ?? Infinity,
    );
    const [wholesale, retail] = share([rawWholesale, rawRetail], production);
    const sold = wholesale + retail,
      revenue = wholesale * p.wholesalePrice + retail * p.retailPrice,
      cost = production ? Math.round((productionSpend * sold) / production) : 0;
    return {
      label,
      factor,
      wholesale,
      retail,
      sold,
      revenue,
      cost,
      contribution: revenue - cost - fixed,
      unsold: production - sold,
      inventoryTieUp: productionSpend - cost,
      // Immediate receipt and payment, before tax and receivable timing.
      cash: revenue - productionSpend - fixedCash,
    };
  });
  return {
    spec,
    factoryCap,
    retailCap,
    wholesaleCap,
    quoteSlots,
    quotes,
    segmentDemand,
    materialCost,
    variableCost,
    production,
    productionSpend,
    operatingStaff,
    wages,
    maintenance,
    depreciation,
    fixedCash,
    fixed,
    research,
    developmentWages,
    purchase,
    openingStock,
    initial: research + developmentWages + purchase + openingStock,
    weightedPrice,
    unitMargin,
    breakEven,
    scenarios,
    warnings: [
      ...(factoryLots < p.factoryLines || storeLots < p.stores
        ? [
            "入力した設備数は保有上限を超えます。能力は上限内、設備取得費は入力数の参考額です。",
          ]
        : []),
      ...(p.stockTarget > production
        ? ["初期在庫目標の確保には複数週の準備が必要です。"]
        : []),
      ...(p.performance > spec.q ? ["目標性能に開発見込みが届きません。"] : []),
      ...(p.weeklyProduction > production
        ? ["予定生産数に設備・人員または素材調達担当の制約があります。"]
        : []),
      ...(p.wholesaleTarget > wholesaleCap
        ? ["現在の卸売候補の推定余力が計画目標を下回ります。"]
        : []),
      ...(p.retailTarget > retailCap
        ? ["店舗・担当者の販売枠が目標を下回ります。"]
        : []),
      ...(segmentDemand == null
        ? ["対象セグメントの需要は未観測です。"]
        : p.retailTarget > segmentDemand
          ? ["対象セグメントの現需要が目標を下回ります。"]
          : []),
      ...(breakEven != null && breakEven > production
        ? ["損益分岐数量が予定生産数を超えます。"]
        : []),
    ],
  };
}
