import {
  closeEquipmentCash,
  newEquipmentCash,
  recordEquipmentCash,
  type EquipmentCashBook,
} from "./equipmentCash";
import { closeSegments, type SegmentBook } from "./companySegments";
import type { StockFilter } from "./productSelection";
import { facility, packageFor, upkeep, type Facility } from "./facilities";
import type { Ref, Origin } from "./lifecycle";
import {
  takeStock,
  transferredOrigins,
  type StockSlice,
} from "./inventoryLots";
import type { Game, Item } from "./types";
import { activitySpending } from "./activitySpending";
import { operatingForecast } from "./operatingForecast";

// Signed trial balance, in whole 万円. Debits are positive, credits negative.
// Indices are persisted. Changing their order or Count requires a save migration.
export enum A {
  Cash,
  Receivable,
  Inventory,
  Plant,
  Payable,
  Unpaid,
  Loan,
  Capital,
  Retained,
  Sales,
  Cost,
  Wages,
  Research,
  Ads,
  Depreciation,
  Admin,
  Interest,
  Tax,
  Dividend,
  Loss,
  Securities,
  Treasury,
  Gain,
  Income,
  Disposal,
  Count,
}
export interface Book {
  equipmentCash?: EquipmentCashBook;
  segments?: SegmentBook;
  internalDebt?: number;
  balance: number[];
  delta: number[];
  // Rows contain movements followed by the first and last included week.
  weeks: number[][];
  quarters: number[][];
  equipment: Facility[];
  /** Disjoint physical cohorts, reconciled with the same Plant balance. */
  facilityCohorts?: import("./facilityCohorts").FacilityCohorts;
  running?: number;
  stock: Record<number, [number, number]>;
  failed?: number;
  closed?: boolean;
}
const zeros = (): number[] => Array(A.Count).fill(0);
export function openBook(
  cash: number,
  debt: number,
  inventory = 0,
  plant = 0,
  capital = cash + inventory + plant - debt,
): Book {
  const balance = zeros();
  balance[A.Cash] = cash;
  balance[A.Inventory] = inventory;
  balance[A.Plant] = plant;
  balance[A.Loan] = -debt || 0;
  balance[A.Capital] = -capital || 0;
  balance[A.Retained] = capital + debt - cash - inventory - plant;
  return {
    balance,
    equipmentCash: newEquipmentCash(),
    delta: zeros(),
    weeks: [],
    quarters: [],
    equipment: plant ? [[plant, 260]] : [],
    stock: {},
  };
}
export function carrying(p: Item) {
  return p.qty
    ? (p.book ?? Math.round(p.qty * (p.value ?? p.cost ?? p.price)))
    : 0;
}
export function playerBook(g: Game) {
  return openBook(
    g.cash,
    g.debt,
    g.items.reduce((v, p) => v + carrying(p), 0),
    0,
    1000 + g.economy.proceeds,
  );
}
export function post(b: Book, dr: A, cr: A, n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error("仕訳金額が不正です");
  recordEquipmentCash(b, dr, cr, n);
  b.balance[dr] += n;
  b.balance[cr] -= n;
  b.delta[dr] += n;
  b.delta[cr] -= n;
}
export function playerPost(g: Game, dr: A, cr: A, n: number) {
  const b = (g.book ??= playerBook(g));
  post(b, dr, cr, n);
  g.cash = b.balance[A.Cash];
  g.debt = -b.balance[A.Loan] - (b.internalDebt ?? 0) || 0;
}
export const liabilities = (v: number[]) =>
  0 - v[A.Payable] - v[A.Loan] - v[A.Unpaid];
export function cashPlan(g: Game, excludeUnit?: number) {
  const wages = g.people.reduce((n, p) => n + (p.hired ? p.salary : 0), 0);
  const interest = Math.ceil(
    (g.debt * (g.economy.rate - 3 * g.economy.bank)) / 10000,
  );
  const maintenance = upkeep(g.book);
  const receivable = g.book?.balance[A.Receivable] ?? 0;
  const payable = 0 - (g.book?.balance[A.Payable] ?? 0);
  const { research, advertising, recruiting } = activitySpending(
    g,
    excludeUnit,
  );
  const company = g.controlledId ?? g.companies.length;
  let contractIn = 0,
    contractOut = 0,
    creditIn = 0,
    creditOut = 0;
  for (const d of g.economy.contracts ?? []) {
    if (d.status !== "pending" && d.status !== "active") continue;
    const amount = (d.price ?? 0) * d.count;
    if (d.seller === company) {
      if (d.credit) creditIn += amount;
      else contractIn += amount;
    }
    if (d.buyer === company) {
      if (d.credit) creditOut += amount;
      else contractOut += amount;
    }
  }
  const activities = research + advertising + recruiting;
  const fixedForecast =
    g.cash + receivable - payable - wages - interest - maintenance;
  const variable = operatingForecast(g, excludeUnit);
  const contractForecast =
    fixedForecast - activities + contractIn - contractOut;
  return {
    wages,
    interest,
    receivable,
    payable,
    maintenance,
    research,
    advertising,
    recruiting,
    activities,
    fixedForecast,
    contractIn,
    contractOut,
    creditIn,
    creditOut,
    ...variable,
    contractForecast,
    forecast: contractForecast - variable.operating - variable.spotOut,
  };
}
export function settle(b: Book) {
  post(b, A.Cash, A.Receivable, b.balance[A.Receivable]);
  post(b, A.Payable, A.Cash, -b.balance[A.Payable]);
}
export function buyEquipment(g: Game) {
  const b = g.book!;
  if (g.cash < 260 || b.equipment.length >= 5)
    throw Error("資金不足または設備上限です");
  invest(b, 260);
  b.equipment.at(-1)![2] = {
    key: facility(g.items[0]),
    capacity: 30,
    cost: 260,
    life: 260,
    fee: packageFor(facility(g.items[0]), true).fee,
    used: 0,
  };
  g.cash = b.balance[A.Cash];
}
export function invest(b: Book, amount: number) {
  post(b, A.Plant, A.Cash, amount);
  b.equipment.push([amount, 260]);
}
export function withdraw(
  p: Item,
  n: number,
  source?: Ref | null,
  taken?: Origin[],
  exact?: StockSlice,
  filter?: StockFilter,
) {
  if (!Number.isSafeInteger(n) || n < 0 || n > (p.qty ?? 0))
    throw Error("対象在庫が不足しています");
  if (!n) return 0;
  const slices = takeStock(p, n, source, exact, filter);
  if (taken) taken.push(...transferredOrigins(slices));
  if (p.deferred) p.deferred -= Math.round((p.deferred * n) / p.qty!);
  const total = carrying(p);
  const cost = Math.round((total * n) / p.qty!);
  p.book = total - cost;
  p.qty = p.qty! - n;
  return cost;
}
export function sell(
  g: Game,
  p: Item,
  n: number,
  amount: number,
  credit = false,
  source?: Ref | null,
  taken?: Origin[],
  exact?: StockSlice,
  filter?: StockFilter,
) {
  if (!n) return;
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw Error("売上金額が不正です");
  const cost = withdraw(p, n, source, taken, exact, filter);
  const summary = (p.weekly ??= { sold: 0, revenue: 0 });
  summary.sold += n;
  summary.revenue += amount;
  playerPost(g, credit ? A.Receivable : A.Cash, A.Sales, amount);
  summary.cost = (summary.cost ?? 0) + cost;
  playerPost(g, A.Cost, A.Inventory, cost);
}
export const assets = (v: number[]) =>
  v[A.Cash] + v[A.Receivable] + v[A.Inventory] + v[A.Plant] + v[A.Securities];
export const equity = (v: number[]) =>
  -v[A.Capital] - v[A.Retained] - v[A.Treasury];
export function earnings(v: number[]) {
  const sales = -v[A.Sales] || 0,
    gross = sales - v[A.Cost];
  const operating =
    gross -
    v[A.Wages] -
    v[A.Research] -
    v[A.Ads] -
    v[A.Depreciation] -
    v[A.Admin] -
    v[A.Loss];
  const ordinary =
    operating - v[A.Interest] - v[A.Gain] - v[A.Income] - v[A.Disposal];
  return { sales, gross, operating, ordinary, net: ordinary - v[A.Tax] };
}

function append(
  rows: number[][],
  d: number[],
  week: number,
  span: number,
  limit: number,
) {
  const last = rows.at(-1);
  if (
    !last ||
    Math.floor((last[A.Count] - 1) / span) !== Math.floor((week - 1) / span)
  ) {
    rows.push([...d.slice(0, A.Count), week, week]);
    if (rows.length > limit) rows.shift();
  } else {
    for (let i = 0; i < A.Count; i++) last[i] += d[i];
    last[A.Count + 1] = week;
  }
}
export function facilityDepreciation(lot: Facility) {
  if (!lot[1]) return 0;
  const s = lot[2];
  return s && s.life !== 260
    ? lot[0] - Math.round((s.cost * (lot[1] - 1)) / s.life)
    : Math.round(lot[0] / lot[1]);
}
export function closeBook(b: Book, week: number, weeklyLimit = 104) {
  for (const lot of b.equipment) {
    if (!lot[1]) continue;
    const charge = facilityDepreciation(lot);
    post(b, A.Depreciation, A.Plant, charge);
    lot[0] -= charge;
    lot[1]--;
  }
  b.equipment = b.equipment.filter((x) => x[1] > 0 || !!x[2]);
  const tax = Math.max(0, Math.floor(earnings(b.delta).ordinary * 0.2));
  post(b, A.Tax, A.Cash, tax);
  closeEquipmentCash(b, week);
  const result = finish(b, week, weeklyLimit);
  closeSegments(b, week, result.sales);
  return result;
}
// Settle final credit trades and later receipts (e.g. dividends) without restarting operations.
export function windDown(b: Book, week: number, weeklyLimit = 104) {
  if (
    b.failed == null ||
    b.failed >= week ||
    !(b.balance[A.Receivable] || b.balance[A.Payable] || b.delta.some(Boolean))
  )
    return;
  settle(b);
  finish(b, week, weeklyLimit);
}
function finish(b: Book, week: number, weeklyLimit: number) {
  const short = -b.balance[A.Cash];
  if (short > 0) {
    post(b, A.Cash, A.Unpaid, short);
    b.failed ??= week;
  }
  const result = earnings(b.delta);
  append(b.weeks, b.delta, week, 1, weeklyLimit);
  append(b.quarters, b.delta, week, 13, Infinity);
  b.balance[A.Retained] += b.delta[A.Dividend] - result.net;
  b.balance.fill(0, A.Sales, A.Securities);
  b.balance[A.Gain] = b.balance[A.Income] = b.balance[A.Disposal] = 0;
  b.delta = zeros();
  if (b.balance.reduce((a, v) => a + v, 0) !== 0 || b.balance[A.Inventory] < 0)
    throw Error("貸借残高の不一致");
  return result;
}
export type Period = 1 | 13 | 52;
export function statements(b: Book, span: Period, current?: number) {
  const rows: number[][] = [];
  for (const d of span === 1 ? b.weeks : b.quarters) {
    append(rows, d, d[A.Count], span, Infinity);
    rows.at(-1)![A.Count + 1] = d[A.Count + 1];
  }
  if (current != null && (b.delta.some(Boolean) || !rows.length))
    append(rows, b.delta, current, span, Infinity);
  else if (current == null && b.delta.some(Boolean))
    throw Error("未決算の週を指定してください");
  const balance = b.balance.slice();
  if (current != null)
    balance[A.Retained] += b.delta[A.Dividend] - earnings(b.delta).net;
  balance.fill(0, A.Sales, A.Securities);
  balance[A.Gain] = balance[A.Income] = balance[A.Disposal] = 0;
  const reports = rows.reverse().map((d) => {
    const first = d[A.Count],
      last = d[A.Count + 1];
    const end = balance.slice();
    const pl = earnings(d);
    for (let i = 0; i < A.Sales; i++) balance[i] -= d[i];
    balance[A.Securities] -= d[A.Securities];
    balance[A.Treasury] -= d[A.Treasury];
    balance[A.Retained] += pl.net - d[A.Dividend];
    const start = balance.slice();
    const operatingCF =
      pl.net +
      d[A.Gain] +
      d[A.Disposal] +
      d[A.Income] +
      d[A.Depreciation] -
      d[A.Receivable] -
      d[A.Inventory] -
      d[A.Payable] -
      d[A.Unpaid];
    const investingCF =
      0 -
      d[A.Plant] -
      d[A.Depreciation] -
      d[A.Securities] -
      d[A.Gain] -
      d[A.Disposal] -
      d[A.Income];
    const financingCF =
      0 -
      d[A.Loan] -
      d[A.Capital] -
      d[A.Dividend] -
      d[A.Treasury] -
      d[A.Retained];
    if (start[A.Cash] + operatingCF + investingCF + financingCF !== end[A.Cash])
      throw Error("現金残高の不一致");
    return {
      first,
      last,
      start,
      end,
      d,
      ...pl,
      operatingCF,
      investingCF,
      financingCF,
    };
  });
  return reports;
}
// Read historical charts from finalized entries only, without altering the
// current open week's ledger or discarding earlier closed weeks in its quarter.
export function closedStatements(b: Book, span: Period) {
  if (!b.delta.some(Boolean)) return statements(b, span);
  return statements(
    {
      ...b,
      balance: b.balance.map((v, i) => v - (b.delta[i] ?? 0)),
      delta: zeros(),
    },
    span,
  );
}
export type Statement = ReturnType<typeof statements>[number];
const ratio = (a: number, b: number, k = 100) => (b > 0 ? (a * k) / b : null);
export function metrics(r: Statement, prior?: Statement) {
  const { sales, gross, operating, net, start, end, d } = r;
  const capital = (x: number[]) => equity(x) - x[A.Loan] - x[A.Cash];
  const avg = (fn: (x: number[]) => number) => (fn(start) + fn(end)) / 2;
  return {
    "売上成長率 (%)":
      prior && r.last - r.first === prior.last - prior.first
        ? ratio(sales - prior.sales, prior.sales)
        : null,
    "売上総利益率 (%)": ratio(gross, sales),
    "営業利益率 (%)": ratio(operating, sales),
    "純利益率 (%)": ratio(net, sales),
    "ROE (%)": ratio(net, avg(equity)),
    "ROA (%)": ratio(net, avg(assets)),
    "ROIC (%)": ratio(operating * 0.8, avg(capital)),
    "自己資本比率 (%)": ratio(equity(end), assets(end)),
    "流動比率 (%)": ratio(
      assets(end) - end[A.Plant],
      -end[A.Payable] - end[A.Unpaid],
    ),
    "D/Eレシオ (倍)": ratio(-end[A.Loan], equity(end), 1),
    "在庫回転率 (回)": ratio(
      d[A.Cost],
      avg((x) => x[A.Inventory]),
      1,
    ),
    "総資産回転率 (回)": ratio(sales, avg(assets), 1),
    "フリーCF (万円)": r.operatingCF + r.investingCF,
    "EBITDA (万円)": operating + d[A.Depreciation],
  };
}
export function upgradeBook(b: Book) {
  const length = b.balance.length;
  if (length >= A.Count) return;
  const extra = Array(A.Count - length).fill(0);
  for (const row of [b.balance, b.delta, ...b.weeks, ...b.quarters])
    row.splice(length, 0, ...extra);
}
