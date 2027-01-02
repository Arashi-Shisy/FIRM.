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
  freezeLegacyOriginQuality,
  recordProductionBatch,
  type StockSlice,
} from "./inventoryLots";
import type { Game, Item } from "./types";
import { activitySpending } from "./activitySpending";
import type { Manufacturer } from "./companySegments";
import {
  addMoney,
  assertMoney,
  mulDivMoney,
  resolveMoneyUnit,
  subtractMoney,
  type MoneyUnit,
} from "./money";
import { yenStatements, yenClosedStatements, yenAssets, yenEquity, yenLiabilities } from "./yenStatements";
import { yenEarnings } from "./yenClosing";
import { sumMoney } from "./money";
import { yenCashPlan, type YenCashPlanInput } from "./yenCashPlan";
import { closeYenBook, windDownYenBook } from "./yenClosing";
import { yenFacilityDepreciation } from "./yenFacilityMath";
import { operatingForecast } from "./operatingForecast";

// Signed trial balance in the book's native unit. Missing marker is legacy 万円.
// Explicit JPY books are isolated fixtures until full integration.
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
  moneyUnit?: MoneyUnit;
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
  capital?: number,
  moneyUnit?: MoneyUnit,
): Book {
  const unit = resolveMoneyUnit(moneyUnit);
  const balance = zeros();
  if (unit === "JPY") {
    cash = nonnegativeMoney(cash);
    debt = nonnegativeMoney(debt);
    inventory = nonnegativeMoney(inventory);
    plant = nonnegativeMoney(plant);
    const openingAssets = addMoney(addMoney(cash, inventory), plant);
    // An insolvent opening with no explicit paid-in capital has retained loss,
    // not negative paid-in capital. An explicit paid-in amount must be valid.
    const paidIn = nonnegativeMoney(
      capital === undefined ? Math.max(0, subtractMoney(openingAssets, debt)) : capital,
    );
    balance[A.Cash] = cash;
    balance[A.Inventory] = inventory;
    balance[A.Plant] = plant;
    balance[A.Loan] = -debt || 0;
    balance[A.Capital] = -paidIn || 0;
    balance[A.Retained] = subtractMoney(addMoney(paidIn, debt), openingAssets);
    if (!balanced(balance)) throw Error("貸借残高の不一致");
  } else {
    const paidIn = capital === undefined ? cash + inventory + plant - debt : capital;
    balance[A.Cash] = cash;
    balance[A.Inventory] = inventory;
    balance[A.Plant] = plant;
    balance[A.Loan] = -debt || 0;
    balance[A.Capital] = -paidIn || 0;
    balance[A.Retained] = paidIn + debt - cash - inventory - plant;
  }
  return {
    ...(unit === "JPY" ? { moneyUnit: unit } : {}),
    balance,
    equipmentCash: newEquipmentCash(),
    delta: zeros(),
    weeks: [],
    quarters: [],
    equipment: plant ? [[plant, 260]] : [],
    stock: {},
  };
}
function nonnegativeMoney(n: number) {
  if (assertMoney(n) < 0) throw Error("金額が負数です");
  return n === 0 ? 0 : n;
}
function quantity(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error("在庫数量が不正です");
  return n;
}
function quantityAdd(a: number, b: number) {
  return quantity(quantity(a) + quantity(b));
}

export function carrying(p: Item, moneyUnit?: MoneyUnit) {
  if (resolveMoneyUnit(moneyUnit) === "JPY") {
    const qty = quantity(p.qty ?? 0);
    if (qty && p.book == null) throw Error("円会計の実在庫簿価がありません");
    const book = nonnegativeMoney(p.book ?? 0);
    if (!qty && book) throw Error("在庫数量と簿価の不一致");
    return book;
  }
  return p.qty
    ? (p.book ?? Math.round(p.qty * (p.value ?? p.cost ?? p.price)))
    : 0;
}
export function playerBook(g: Game) {
  if (gameMoneyUnit(g) === "JPY")
    throw Error("円会計の世界初期化はまだ未接続です");
  return openBook(
    g.cash,
    g.debt,
    g.items.reduce((v, p) => v + carrying(p), 0),
    0,
    1000 + g.economy.proceeds,
  );
}
export type Posting = readonly [dr: A, cr: A, amount: number];
function validAccount(a: A) {
  return Number.isSafeInteger(a) && a >= 0 && a < A.Count;
}
function balanced(row: number[]) {
  let sum = 0;
  for (const value of row) {
    assertMoney(value);
    const next = sum + value;
    if (!Number.isSafeInteger(next))
      return row.reduce((n, v) => n + BigInt(assertMoney(v)), 0n) === 0n;
    sum = next;
  }
  return sum === 0;
}

// Validate every consequence before committing even the first entry. The
// observer is a side effect too: never update its cash counts on a rejected
// posting. The arrays retain their identity when committed.
function preflightJPY(b: Book, entries: readonly Posting[]) {
  if (b.moneyUnit !== "JPY" || b.balance.length !== A.Count || b.delta.length !== A.Count)
    throw Error("円会計帳簿の形式が不正です");
  if (!balanced(b.balance) || !balanced(b.delta))
    throw Error("貸借残高の不一致");
  const balance = b.balance.slice(), delta = b.delta.slice();
  let acquired = b.equipmentCash ? nonnegativeMoney(b.equipmentCash.pending.acquired) : 0;
  let sold = b.equipmentCash ? nonnegativeMoney(b.equipmentCash.pending.sold) : 0;
  for (const [dr, cr, amount] of entries) {
    if (!validAccount(dr) || !validAccount(cr) || dr === cr)
      throw Error("仕訳勘定が不正です");
    const n = nonnegativeMoney(amount);
    balance[dr] = addMoney(balance[dr], n);
    balance[cr] = subtractMoney(balance[cr], n);
    delta[dr] = addMoney(delta[dr], n);
    delta[cr] = subtractMoney(delta[cr], n);
    if (dr === A.Plant && cr === A.Cash) acquired = addMoney(acquired, n);
    if (dr === A.Cash && cr === A.Plant) sold = addMoney(sold, n);
  }
  if (!balanced(balance) || !balanced(delta))
    throw Error("貸借残高の不一致");
  return { balance, delta };
}
function commitJPY(
  b: Book,
  entries: readonly Posting[],
  next: ReturnType<typeof preflightJPY>,
) {
  for (const [dr, cr, n] of entries) recordEquipmentCash(b, dr, cr, n);
  for (let i = 0; i < A.Count; i++) {
    b.balance[i] = next.balance[i];
    b.delta[i] = next.delta[i];
  }
}
function gameMoneyUnit(g: Game) {
  const unit = resolveMoneyUnit(g.moneyUnit);
  if (g.book && resolveMoneyUnit(g.book.moneyUnit) !== unit)
    throw Error("世界と帳簿の金額単位が不一致です");
  return unit;
}

export function post(b: Book, dr: A, cr: A, n: number) {
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") {
    const entries: Posting[] = [[dr, cr, n]];
    commitJPY(b, entries, preflightJPY(b, entries));
    return;
  }
  if (!Number.isSafeInteger(n) || n < 0) throw Error("仕訳金額が不正です");
  recordEquipmentCash(b, dr, cr, n);
  b.balance[dr] += n;
  b.balance[cr] -= n;
  b.delta[dr] += n;
  b.delta[cr] -= n;
}
export function playerPostBatchJPY(g: Game, entries: readonly Posting[]) {
  if (gameMoneyUnit(g) !== "JPY" || !g.book)
    throw Error("円会計帳簿がありません");
  const b = g.book;
  const next = preflightJPY(b, entries);
  const debt = nonnegativeMoney(
    subtractMoney(-next.balance[A.Loan], nonnegativeMoney(b.internalDebt ?? 0)),
  );
  commitJPY(b, entries, next);
  g.cash = next.balance[A.Cash];
  g.debt = debt;
}
export function playerPost(g: Game, dr: A, cr: A, n: number) {
  const unit = gameMoneyUnit(g);
  if (unit === "JPY") {
    playerPostBatchJPY(g, [[dr, cr, n]]);
    return;
  }
  const b = (g.book ??= playerBook(g));
  post(b, dr, cr, n);
  g.cash = b.balance[A.Cash];
  g.debt = -b.balance[A.Loan] - (b.internalDebt ?? 0) || 0;
}
export const liabilities = (v: number[], unit?: MoneyUnit) =>
  resolveMoneyUnit(unit) === "JPY" ? yenLiabilities(v) : 0 - v[A.Payable] - v[A.Loan] - v[A.Unpaid];
export function cashPlan(g: Game, excludeUnit?: number, yen?: YenCashPlanInput) {
  if (gameMoneyUnit(g) === "JPY") {
    if (!yen || yen.company.state !== g) throw Error("明示円の資金計画入力がありません");
    return yenCashPlan(yen.company, yen.plan, excludeUnit);
  }
  if (yen !== undefined) throw Error("万円世界に円資金計画は適用できません");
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
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") {
    const entries: Posting[] = [
      [A.Cash, A.Receivable, b.balance[A.Receivable]],
      [A.Payable, A.Cash, -b.balance[A.Payable]],
    ];
    commitJPY(b, entries, preflightJPY(b, entries));
    return;
  }
  post(b, A.Cash, A.Receivable, b.balance[A.Receivable]);
  post(b, A.Payable, A.Cash, -b.balance[A.Payable]);
}
export function buyEquipment(g: Game) {
  if (gameMoneyUnit(g) === "JPY") throw Error("円会計の設備投資はまだ未接続です");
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
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") throw Error("円会計の設備投資はまだ未接続です");
  post(b, A.Plant, A.Cash, amount);
  b.equipment.push([amount, 260]);
}
function checkInventoryLots(p: Item, qty: number) {
  for (const lots of [p.batches, p.origins]) {
    let total = 0;
    for (const lot of lots ?? []) {
      if (!quantity(lot.qty)) throw Error("在庫ロット数量が不正です");
      total = quantityAdd(total, lot.qty);
    }
    if (total > qty) throw Error("在庫ロット数量が実在庫を超えています");
  }
}
function withdrawalJPY(p: Item, n: number) {
  const qty = quantity(p.qty ?? 0);
  if (quantity(n) > qty) throw Error("対象在庫が不足しています");
  const total = carrying(p, "JPY");
  checkInventoryLots(p, qty);
  const cost = n ? (n === qty ? total : mulDivMoney(total, n, qty, "round")) : 0;
  const deferred = p.deferred == null
    ? undefined
    : subtractMoney(p.deferred, n
      ? (n === qty ? p.deferred : mulDivMoney(p.deferred, n, qty, "round"))
      : 0);
  return { cost, book: subtractMoney(total, cost), qty: qty - n, deferred };
}
export function withdraw(
  p: Item,
  n: number,
  source?: Ref | null,
  taken?: Origin[],
  exact?: StockSlice,
  filter?: StockFilter,
  moneyUnit?: MoneyUnit,
) {
  if (resolveMoneyUnit(moneyUnit) === "JPY") {
    const next = withdrawalJPY(p, n);
    if (!n) return 0;
    const slices = takeStock(p, n, source, exact, filter);
    if (taken) taken.push(...transferredOrigins(slices));
    if (next.deferred !== undefined) p.deferred = next.deferred;
    p.book = next.book;
    p.qty = next.qty;
    return next.cost;
  }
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

// Exact-total receipt for future JPY call sites. This changes only physical
// inventory; callers must preflight the paired ledger posting before invoking
// it. Average cost is information/estimation, never the ledger authority.
// Existing exchange.receive remains untouched.
export function receiveExactTotal(
  p: Item,
  n: number,
  total: number,
  quality: number,
  moneyUnit: MoneyUnit,
  manufacturer?: Manufacturer,
) {
  if (resolveMoneyUnit(moneyUnit) !== "JPY") throw Error("円会計専用の入庫です");
  quantity(n);
  nonnegativeMoney(total);
  if (nonnegativeMoney(p.price) < 1) throw Error("円会計の単価が不正です");
  if (!Number.isFinite(quality) || !Number.isFinite(p.q) || !Number.isFinite(p.quality ?? p.q))
    throw Error("在庫品質が不正です");
  if (!n) {
    if (total) throw Error("数量0の入庫金額が不正です");
    return;
  }
  const old = quantity(p.qty ?? 0);
  checkInventoryLots(p, old);
  const qty = quantityAdd(old, n);
  const book = addMoney(carrying(p, "JPY"), total);
  const priorQuality = p.quality ?? p.q;
  const blendedQuality = Math.round(
    100 * ((old / qty) * priorQuality + (n / qty) * quality),
  ) / 100;
  if (!Number.isFinite(blendedQuality)) throw Error("在庫品質が不正です");
  freezeLegacyOriginQuality(p);
  recordProductionBatch(p, n, quality, manufacturer);
  p.book = book;
  p.qty = qty;
  p.value = p.cost = book / qty;
  p.quality = blendedQuality;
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
  if (gameMoneyUnit(g) === "JPY") {
    const b = g.book;
    if (!b) throw Error("円会計帳簿がありません");
    nonnegativeMoney(amount);
    const nextInventory = withdrawalJPY(p, n);
    if (!n) {
      if (amount) throw Error("数量0の売上金額が不正です");
      return;
    }
    if (b.balance[A.Inventory] < nextInventory.cost)
      throw Error("在庫簿価が不足しています");
    const prior = p.weekly ?? { sold: 0, revenue: 0 };
    const weekly = {
      ...prior,
      sold: quantityAdd(prior.sold, n),
      revenue: addMoney(nonnegativeMoney(prior.revenue), amount),
      cost: addMoney(nonnegativeMoney(prior.cost ?? 0), nextInventory.cost),
    };
    const entries: Posting[] = [
      [credit ? A.Receivable : A.Cash, A.Sales, amount],
      [A.Cost, A.Inventory, nextInventory.cost],
    ];
    const nextBook = preflightJPY(b, entries);
    const debt = nonnegativeMoney(
      subtractMoney(-nextBook.balance[A.Loan], nonnegativeMoney(b.internalDebt ?? 0)),
    );
    // Every numeric update has already been validated. Source/selection
    // insufficiency is checked by takeStock before it mutates physical lots.
    withdraw(p, n, source, taken, exact, filter, "JPY");
    p.weekly = weekly;
    commitJPY(b, entries, nextBook);
    g.cash = nextBook.balance[A.Cash];
    g.debt = debt;
    return;
  }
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
export const assets = (v: number[], unit?: MoneyUnit) =>
  resolveMoneyUnit(unit) === "JPY" ? yenAssets(v) : v[A.Cash] + v[A.Receivable] + v[A.Inventory] + v[A.Plant] + v[A.Securities];
export const equity = (v: number[], unit?: MoneyUnit) =>
  resolveMoneyUnit(unit) === "JPY" ? yenEquity(v) : -v[A.Capital] - v[A.Retained] - v[A.Treasury];
export function earnings(v: number[], unit?: MoneyUnit) {
  if (resolveMoneyUnit(unit) === "JPY") return yenEarnings(v);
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
export function facilityDepreciation(lot: Facility, moneyUnit?: MoneyUnit) {
  if (resolveMoneyUnit(moneyUnit) === "JPY")
    return yenFacilityDepreciation(lot[0], lot[1], lot[2]?.cost, lot[2]?.life);
  if (!lot[1]) return 0;
  const s = lot[2];
  return s && s.life !== 260
    ? lot[0] - Math.round((s.cost * (lot[1] - 1)) / s.life)
    : Math.round(lot[0] / lot[1]);
}
export function closeBook(b: Book, week: number, weeklyLimit = 104) {
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") return closeYenBook(b, week, weeklyLimit);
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
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") return windDownYenBook(b, week, weeklyLimit);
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
export interface Statement {
  moneyUnit?: "JPY"; complete?: boolean; observedWeeks?: number; provisional?: true;
  first: number; last: number; start: number[]; end: number[]; d: number[];
  sales: number; gross: number; operating: number; ordinary: number; net: number;
  operatingCF: number; investingCF: number; financingCF: number;
}
export function statements(b: Book, span: Period, current?: number): Statement[] {
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") return yenStatements(b, span, current);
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
  if (resolveMoneyUnit(b.moneyUnit) === "JPY") return yenClosedStatements(b,span);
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
const ratio = (a: number, b: number, k = 100) => (b > 0 ? (a * k) / b : null);
export function metrics(r: Statement, prior?: Statement): Record<string,number|null> {
  const { sales, gross, operating, net, start, end, d } = r;
  const yen = r.moneyUnit === "JPY";
  const asset = (x: number[]) => assets(x,r.moneyUnit);
  const eq = (x: number[]) => equity(x,r.moneyUnit);
  const capital = (x: number[]) => yen ? sumMoney([eq(x),-x[A.Loan],-x[A.Cash]]) : eq(x) - x[A.Loan] - x[A.Cash];
  const avg = (fn: (x: number[]) => number) => yen ? fn(start)/2 + fn(end)/2 : (fn(start) + fn(end)) / 2;
  return {
    "売上成長率 (%)":
      prior && (!yen || (prior.moneyUnit === "JPY" && r.complete && prior.complete)) && r.last - r.first === prior.last - prior.first
        ? ratio(sales - prior.sales, prior.sales)
        : null,
    "売上総利益率 (%)": ratio(gross, sales),
    "営業利益率 (%)": ratio(operating, sales),
    "純利益率 (%)": ratio(net, sales),
    "ROE (%)": ratio(net, avg(eq)),
    "ROA (%)": ratio(net, avg(asset)),
    "ROIC (%)": ratio(operating * 0.8, avg(capital)),
    "自己資本比率 (%)": ratio(eq(end), asset(end)),
    "流動比率 (%)": ratio(
      yen ? subtractMoney(asset(end), end[A.Plant]) : asset(end) - end[A.Plant],
      yen ? sumMoney([-end[A.Payable],-end[A.Unpaid]]) : -end[A.Payable] - end[A.Unpaid],
    ),
    "D/Eレシオ (倍)": ratio(-end[A.Loan], eq(end), 1),
    "在庫回転率 (回)": ratio(
      d[A.Cost],
      avg((x) => x[A.Inventory]),
      1,
    ),
    "総資産回転率 (回)": ratio(sales, avg(asset), 1),
    ...(yen ? {
      "フリーCF (円)": addMoney(r.operatingCF,r.investingCF),
      "EBITDA (円)": addMoney(operating,d[A.Depreciation]),
    } : {
      "フリーCF (万円)": r.operatingCF + r.investingCF,
      "EBITDA (万円)": operating + d[A.Depreciation],
    }),
  };
}
export function upgradeBook(b: Book) {
  const length = b.balance.length;
  if (length >= A.Count) return;
  const extra = Array(A.Count - length).fill(0);
  for (const row of [b.balance, b.delta, ...b.weeks, ...b.quarters])
    row.splice(length, 0, ...extra);
}
