import { A, earnings } from "./accounting";

// Management accounting observation only. The existing journal remains the
// authority for every yen; these fields never post accounting entries.
export const profitFields = [
  "sales",
  "cost",
  "wages",
  "research",
  "ads",
  "maintenance",
  "depreciation",
  "otherAdmin",
  "loss",
] as const;
export type ProfitField = (typeof profitFields)[number];
export type ProfitAmounts = { [K in ProfitField]: number };
export type ProfitTarget =
  `item:${number}` | `project:${number}` | `archived:${number}`;
export type ProfitEntries = Partial<Record<ProfitTarget, ProfitAmounts>>;
export const itemTarget = (id: number): ProfitTarget => `item:${id}`;
export const projectTarget = (id: number): ProfitTarget => `project:${id}`;
export const emptyProfit = (): ProfitAmounts => ({
  sales: 0,
  cost: 0,
  wages: 0,
  research: 0,
  ads: 0,
  maintenance: 0,
  depreciation: 0,
  otherAdmin: 0,
  loss: 0,
});
function integer(v: number) {
  if (!Number.isSafeInteger(v)) throw Error("採算金額が不正です");
  return v;
}
export function addProfit(to: ProfitAmounts, from: Partial<ProfitAmounts>) {
  for (const k of profitFields) to[k] = integer(to[k] + integer(from[k] ?? 0));
  return to;
}
export function grossProfit(v: ProfitAmounts) {
  return v.sales - v.cost;
}
export function contributionProfit(v: ProfitAmounts) {
  return (
    grossProfit(v) -
    v.wages -
    v.research -
    v.ads -
    v.maintenance -
    v.depreciation -
    v.otherAdmin -
    v.loss
  );
}
export function recordProfit(
  entries: ProfitEntries,
  target: ProfitTarget,
  values: Partial<ProfitAmounts>,
) {
  const row = (entries[target] ??= emptyProfit());
  addProfit(row, values);
}

// Allocation weights are assigned workload/capacity, never sales revenue.
// Coalesce repeated targets, then distribute whole 万円 by largest remainder.
// A zero basis leaves the full amount unallocated (company common costs).
export function allocateProfitCost(
  amount: number,
  weights: readonly { target: ProfitTarget; weight: number }[],
  commonWeight = 0,
): { entries: Partial<Record<ProfitTarget, number>>; common: number } {
  integer(amount);
  if (!Number.isFinite(commonWeight) || commonWeight < 0)
    throw Error("共通費の配賦基準が不正です");
  const by = new Map<ProfitTarget | "common", number>();
  if (commonWeight) by.set("common", commonWeight);
  for (const { target, weight } of weights) {
    if (!Number.isFinite(weight) || weight < 0)
      throw Error("配賦基準が不正です");
    if (weight) by.set(target, (by.get(target) ?? 0) + weight);
  }
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) throw Error("配賦基準の合計が不正です");
  const entries: Partial<Record<ProfitTarget, number>> = {};
  if (!total || !amount) return { entries, common: amount };
  const abs = Math.abs(amount),
    sign = Math.sign(amount);
  const pieces = [...by]
    .map(([target, weight]) => {
      const exact = abs * (weight / total);
      const share = Math.floor(exact);
      return { target, share, rest: exact - share };
    })
    .sort(
      (a, b) =>
        b.rest - a.rest ||
        (a.target < b.target ? -1 : a.target > b.target ? 1 : 0),
    );
  let remaining = abs - pieces.reduce((sum, p) => sum + p.share, 0);
  if (remaining < 0 || remaining > pieces.length)
    throw Error("配賦端数を安全に処理できません");
  let common = 0;
  for (const p of pieces) {
    const v = sign * (p.share + (remaining > 0 ? 1 : 0));
    if (remaining > 0) remaining--;
    if (p.target === "common") common = v;
    else if (v) entries[p.target] = v;
  }
  return { entries, common };
}
export function allocateProfitField(
  entries: ProfitEntries,
  field: ProfitField,
  amount: number,
  weights: readonly { target: ProfitTarget; weight: number }[],
  commonWeight = 0,
) {
  const result = allocateProfitCost(amount, weights, commonWeight);
  for (const [target, value] of Object.entries(result.entries))
    recordProfit(entries, target as ProfitTarget, { [field]: value });
  return result.common;
}

// Maintenance is a component of the real A.Admin account, not an additional
// expense. The caller supplies the exact funded amount, not a forecast.
export function profitFromLedger(
  row: readonly number[],
  maintenance = 0,
): ProfitAmounts {
  const admin = integer(row[A.Admin] ?? 0);
  integer(maintenance);
  if (maintenance < 0 || maintenance > Math.max(0, admin))
    throw Error("実績維持費が管理費と整合しません");
  const result: ProfitAmounts = {
    sales: -(row[A.Sales] ?? 0) || 0,
    cost: row[A.Cost] ?? 0,
    wages: row[A.Wages] ?? 0,
    research: row[A.Research] ?? 0,
    ads: row[A.Ads] ?? 0,
    maintenance,
    depreciation: row[A.Depreciation] ?? 0,
    otherAdmin: admin - maintenance,
    loss: row[A.Loss] ?? 0,
  };
  for (const k of profitFields) integer(result[k]);
  return result;
}
// Physical flows are supplemental actuals; no amount here is deducted from
// contribution profit. Materials are inventory movements, not internal sales.
export const flowFields = [
  "producedQty",
  "wholesaleQty",
  "wholesaleSales",
  "wholesaleCost",
  "retailQty",
  "retailSales",
  "retailCost",
  "otherSoldQty",
  "otherSales",
  "otherCost",
  "internalUsedQty",
  "internalUsedCost",
  "materialInputCost",
] as const;
export type ProductFlow = Partial<Record<(typeof flowFields)[number], number>>;
export type ProductFlows = Partial<Record<ProfitTarget, ProductFlow>>;
export function recordProfitFlow(
  rows: ProductFlows,
  key: ProfitTarget,
  flow: ProductFlow,
) {
  const row = (rows[key] ??= {});
  for (const field of flowFields)
    if (flow[field]) {
      const value = integer((row[field] ?? 0) + flow[field]!);
      if (value) row[field] = value;
      else delete row[field];
    }
  if (!Object.keys(row).length) delete rows[key];
}
function copyFlows(source: ProductFlows): ProductFlows {
  const dest: ProductFlows = {};
  for (const [key, value] of Object.entries(source))
    if (value) recordProfitFlow(dest, key as ProfitTarget, value);
  return dest;
}
export interface ProfitWeek {
  week: number;
  entries: ProfitEntries;
  common: ProfitAmounts;
  company: ProfitAmounts;
  // Nonempty means the observations attempted to attribute more than the
  // actual ledger. Never silently convert an over-allocation into a profit.
  discrepancies?: ProfitField[];
  // Omitted on earlier observations: unknown, never zero.
  flows?: ProductFlows;
}
export function reconcileProfit(
  row: readonly number[],
  entries: ProfitEntries,
  week: number,
  maintenance = 0,
): ProfitWeek {
  const company = profitFromLedger(row, maintenance);
  const allocated = emptyProfit(),
    clean: ProfitEntries = {};
  for (const [key, v] of Object.entries(entries)) {
    if (!v) continue;
    const copy = addProfit(emptyProfit(), v);
    if (!profitFields.some((k) => copy[k])) continue;
    clean[key as ProfitTarget] = copy;
    addProfit(allocated, copy);
  }
  const common = emptyProfit(),
    discrepancies: ProfitField[] = [];
  for (const k of profitFields) {
    common[k] = integer(company[k] - allocated[k]);
    if (
      company[k] >= 0
        ? allocated[k] < 0 || allocated[k] > company[k]
        : allocated[k] > 0 || allocated[k] < company[k]
    )
      discrepancies.push(k);
  }
  if (contributionProfit(company) !== earnings([...row]).operating)
    throw Error("製品別採算と営業利益の定義が不一致です");
  return {
    week,
    entries: clean,
    common,
    company,
    ...(discrepancies.length ? { discrepancies } : {}),
  };
}
export interface ProfitPeriod {
  first: number;
  last: number;
  coveredWeeks: number;
  entries: ProfitEntries;
  common: ProfitAmounts;
  company: ProfitAmounts;
  discrepancies?: ProfitField[];
  flows?: ProductFlows;
  flowWeeks?: number;
}
export interface ProductProfitBook {
  since: number;
  through: number;
  weeks: ProfitWeek[];
  quarters: ProfitPeriod[];
  total: ProfitPeriod;
}
function blankPeriod(week: number): ProfitPeriod {
  return {
    first: week,
    last: week,
    coveredWeeks: 0,
    entries: {},
    common: emptyProfit(),
    company: emptyProfit(),
  };
}
function appendPeriod(period: ProfitPeriod, week: ProfitWeek) {
  for (const [key, row] of Object.entries(week.entries))
    if (row) recordProfit(period.entries, key as ProfitTarget, row);
  addProfit(period.common, week.common);
  addProfit(period.company, week.company);
  period.last = week.week;
  period.coveredWeeks++;
  if (week.flows) {
    const flows = (period.flows ??= {});
    for (const [key, row] of Object.entries(week.flows))
      if (row) recordProfitFlow(flows, key as ProfitTarget, row);
    period.flowWeeks = (period.flowWeeks ?? 0) + 1;
  }
  if (week.discrepancies?.length)
    period.discrepancies = [
      ...new Set([...(period.discrepancies ?? []), ...week.discrepancies]),
    ];
}
export function newProductProfitBook(week: number): ProductProfitBook {
  return {
    since: week,
    through: week - 1,
    weeks: [],
    quarters: [],
    total: blankPeriod(week),
  };
}
export const PROFIT_WEEK_LIMIT = 104;
export function appendProfitWeek(
  book: ProductProfitBook,
  week: ProfitWeek,
  limit = PROFIT_WEEK_LIMIT,
) {
  if (!Number.isSafeInteger(week.week) || week.week <= book.through)
    throw Error("同じ週の採算は二重記録できません");
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw Error("採算履歴上限が不正です");
  const v: ProfitWeek = {
    week: week.week,
    entries: {},
    common: addProfit(emptyProfit(), week.common),
    company: addProfit(emptyProfit(), week.company),
    ...(week.discrepancies?.length
      ? { discrepancies: [...week.discrepancies] }
      : {}),
    ...(week.flows ? { flows: copyFlows(week.flows) } : {}),
  };
  for (const [k, row] of Object.entries(week.entries))
    if (row) recordProfit(v.entries, k as ProfitTarget, row);
  let q = book.quarters.at(-1);
  if (!q || Math.floor((q.first - 1) / 13) !== Math.floor((v.week - 1) / 13)) {
    q = blankPeriod(v.week);
    book.quarters.push(q);
  }
  appendPeriod(q, v);
  appendPeriod(book.total, v);
  book.weeks.push(v);
  if (book.weeks.length > limit)
    book.weeks.splice(0, book.weeks.length - limit);
  book.through = v.week;
}
// A finished new development becomes a real SKU. Move the historical
// management attribution (not the underlying general ledger) exactly once.
export function transferProfitTarget(
  book: ProductProfitBook,
  from: ProfitTarget,
  to: ProfitTarget,
) {
  if (from === to) return;
  for (const period of [...book.weeks, ...book.quarters, book.total]) {
    const old = period.entries[from];
    if (!old) continue;
    recordProfit(period.entries, to, old);
    delete period.entries[from];
  }
}
// Local SKU indices can compact after a subsidiary carve-out. Re-key each
// period simultaneously so an old SKU never inherits another item's history.
export function remapProfitTargets(
  book: ProductProfitBook,
  keys: ReadonlyMap<ProfitTarget, ProfitTarget>,
) {
  for (const period of [...book.weeks, ...book.quarters, book.total]) {
    const entries: ProfitEntries = {};
    for (const [key, row] of Object.entries(period.entries))
      if (row) {
        const from = key as ProfitTarget;
        recordProfit(entries, keys.get(from) ?? from, row);
      }
    period.entries = entries;
    if (period.flows) {
      const flows: ProductFlows = {};
      for (const [key, row] of Object.entries(period.flows))
        if (row) {
          const from = key as ProfitTarget;
          recordProfitFlow(flows, keys.get(from) ?? from, row);
        }
      period.flows = flows;
    }
  }
}
export function sumProfitWeeks(
  rows: readonly ProfitWeek[],
): ProfitPeriod | null {
  if (!rows.length) return null; // no recorded history, not zero profit
  const result = blankPeriod(rows[0].week);
  for (const row of rows) appendPeriod(result, row);
  return result;
}
