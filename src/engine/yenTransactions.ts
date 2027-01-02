import { prepareYenExecution, prepareYenGroupTrade, type YenTradeExecution } from "./yenTradeExecution";
import { prepareYenTradeObservations, type YenTradeObservationContext } from "./yenTradeObservations";
import { A, carrying, playerPost, receiveExactTotal, sell } from "./accounting";
import { sliceQuality, sliceRange, stockSlices, type StockSlice } from "./inventoryLots";
import type { Manufacturer } from "./companySegments";
import { addLots, saleable, type Origin } from "./lifecycle";
import { matchesProduct, type StockFilter } from "./productSelection";
import { addMoney, assertMoney, subtractMoney, transactionAmount } from "./money";
import type { Game, Item } from "./types";

export interface YenTradeParty {
  state: Game;
  item: Item;
  sku: number;
  /** Authoritative Company.id for actual caller; home keeps its normal ID. */
  companyId: number;
}
export interface YenTradeTotals {
  quantity: number;
  amount: number;
}
export interface YenObservationTotals extends YenTradeTotals {
  cost: number;
}
export interface YenSalePart {
  quantity: number;
  amount: number;
  manufacturer?: Manufacturer;
  ref?: { company: number; sku: number };
  /** Only explicit retail slices have individually observed carrying costs. */
  cost?: number;
}
export interface YenSaleObservation extends YenObservationTotals {
  sellerId: number;
  sku: number;
  category: number;
  channel: "wholesale" | "retail";
  parts: readonly YenSalePart[];
}
interface YenTradeOptions {
  seller: YenTradeParty;
  buyer?: YenTradeParty;
  quantity: number;
  unitPrice: number;
  credit?: boolean;
  filter?: StockFilter;
  /** Actual retail reservations; original pointers must still belong to seller. */
  exactSlices?: readonly StockSlice[];
  /** Common event-level observation, preflighted before any posting commits. */
  previousObservation?: YenObservationTotals;
  /** Explicit fixture only; production market observers are not connected. */
  observations?: YenTradeObservationContext;
  /** Actual transfer or store settlement; derives mandatory observation owners. */
  execution?: YenTradeExecution;
  /** Optional caller-owned aggregate; return a new value only on success. */
  previous?: YenTradeTotals;
}

function nonnegative(value: number) {
  if (assertMoney(value) < 0) throw Error("取引金額または数量が不正です");
  return value;
}

// Only mutable ledger and stock fields are staged. No world/history clone,
// no retained prepared transaction, no external callback between preflight and commit.
function stage({ state, item, sku, companyId }: YenTradeParty): YenTradeParty {
  const b = state.book;
  if (state.moneyUnit !== "JPY" || b?.moneyUnit !== "JPY" || b.failed != null || b.closed)
    throw Error("円会計の有効な帳簿がありません");
  if (
    state.cash !== b.balance[A.Cash] ||
    state.debt !== subtractMoney(-b.balance[A.Loan], nonnegative(b.internalDebt ?? 0))
  ) throw Error("取引当事者の帳簿残高が不一致です");
  if (carrying(item, "JPY") > b.balance[A.Inventory])
    throw Error("在庫簿価が元帳残高を超えています");
  return {
    sku,
    companyId,
    state: {
      ...state,
      book: { ...b, balance: b.balance.slice(), delta: b.delta.slice() },
    },
    item: {
      ...item,
      ...(item.batches ? { batches: item.batches.map((lot) => ({
        ...lot, revision: { ...lot.revision },
      })) } : {}),
      ...(item.origins ? { origins: item.origins.map((lot) => ({
        ...lot, ...(lot.revision ? { revision: { ...lot.revision } } : {}),
      })) } : {}),
      ...(item.weekly ? { weekly: { ...item.weekly } } : {}),
    },
  };
}

// Same canonical market slot as business.categoryOf, without building the
// world-wide cached index. The actual item must belong to this party.
function categorySlot({ state, item, sku }: YenTradeParty) {
  if (!Number.isSafeInteger(sku) || sku < 0 || state.items?.[sku] !== item)
    throw Error("取引品目の所属が不一致です");
  const category = item.own
    ? state.items.findIndex((row) => !row.own && row.name === item.category)
    : sku;
  const base = state.items[category];
  if (!base || base.own) throw Error("取引品目の正規カテゴリが不明です");
  return { category, name: base.name };
}

function commit(original: YenTradeParty, draft: YenTradeParty) {
  const b = original.state.book!, next = draft.state.book!;
  // These trade postings never touch Plant or its equipment-cash observer.
  for (let i = 0; i < A.Count; i++) {
    b.balance[i] = next.balance[i];
    b.delta[i] = next.delta[i];
  }
  original.state.cash = draft.state.cash;
  original.state.debt = draft.state.debt;
  Object.assign(original.item, draft.item);
}

// Original references in a reserved retail slice refer to live inventory;
// translate by identity, not by SKU name or an untrusted revision/quality.
function translateOriginal(original: Item, draft: Item) {
  const map = new Map<NonNullable<StockSlice["original"]>, NonNullable<StockSlice["original"]>>();
  for (const key of ["batches", "origins"] as const)
    for (const [i, lot] of (original[key] ?? []).entries())
      map.set(lot, draft[key]![i]);
  return map;
}

function exactRetailParts(
  seller: YenTradeParty,
  from: YenTradeParty,
  reservations: readonly StockSlice[],
  quantity: number,
  unitPrice: number,
  filter: StockFilter | undefined,
  origins: Origin[],
) {
  const originalMap = translateOriginal(seller.item, from.item);
  const actual: StockSlice[] = [], rows: YenSalePart[] = [];
  let total = 0;
  for (const reservation of reservations) {
    const n = nonnegative(reservation.qty);
    if (!n) throw Error("予約ロット数量が不正です");
    total = addMoney(total, n);
    if (total > quantity) throw Error("予約ロット数量が取引数量と不一致です");
    const target = reservation.original && originalMap.get(reservation.original);
    if (reservation.original && !target) throw Error("予約ロットの所属が不一致です");
    const part = stockSlices(from.item, filter?.ownRef).find((slice) =>
      slice.kind === reservation.kind &&
      (target ? slice.original === target : slice.kind === "unknown" && !reservation.original) &&
      matchesProduct(slice, filter?.selection));
    if (!part || n > part.qty) throw Error("予約ロットの実在庫が不足しています");
    const selected = { ...part, qty: n };
    actual.push(selected);
    const prior = carrying(from.item, "JPY"), amount = transactionAmount(unitPrice, n);
    sell(from.state, from.item, n, amount, false, undefined, origins, selected, filter);
    rows.push(salePart(selected, unitPrice, subtractMoney(prior, carrying(from.item, "JPY"))));
  }
  if (total !== quantity) throw Error("予約ロット数量が取引数量と不一致です");
  return { actual, rows };
}

function salePart(part: StockSlice, price: number, cost?: number): YenSalePart {
  return {
    quantity: part.qty,
    amount: transactionAmount(price, part.qty),
    ...(part.manufacturer ? { manufacturer: part.manufacturer } : {}),
    ...(part.ref ? { ref: { ...part.ref } } : {}),
    ...(cost === undefined ? {} : { cost }),
  };
}

// All observers consume one event, not both its header and parts. The parts
// only break down the same quantity/revenue by actual provenance.
function observation(
  event: YenSaleObservation,
  previous?: YenObservationTotals,
) {
  let quantity = 0, amount = 0, cost = 0;
  const exactCosts = event.parts.every((row) => row.cost !== undefined);
  for (const row of event.parts) {
    quantity = addMoney(quantity, row.quantity);
    amount = addMoney(amount, row.amount);
    if (exactCosts) cost = addMoney(cost, row.cost!);
  }
  if (quantity !== event.quantity || amount !== event.amount || (exactCosts && cost !== event.cost))
    throw Error("取引観測の実績総額が不一致です");
  return {
    quantity: addMoney(nonnegative(previous?.quantity ?? 0), event.quantity),
    amount: addMoney(nonnegative(previous?.amount ?? 0), event.amount),
    cost: addMoney(nonnegative(previous?.cost ?? 0), event.cost),
  };
}

/**
 * Native integer-yen trade ledger + stock transaction for explicit fixtures.
 * No actual market/group/policy observer is connected yet. The single returned
 * event is the authority for subsequently preparing those observers.
 */
export function transactJPY({
  seller, buyer, quantity, unitPrice, credit = false, filter, previous,
  exactSlices, previousObservation, observations, execution,
}: YenTradeOptions) {
  if (nonnegative(quantity) < 1 || nonnegative(unitPrice) < 1)
    throw Error("取引単価または数量が不正です");
  const amount = transactionAmount(unitPrice, quantity);
  nonnegative(seller.companyId);
  if (buyer) nonnegative(buyer.companyId);
  if (credit && !buyer) throw Error("小売の掛売りは未接続です");
  if (exactSlices && buyer) throw Error("卸売は集約払出を使用します");
  if (buyer && (
    seller.companyId === buyer.companyId ||
    seller.state === buyer.state || seller.state.book === buyer.state.book ||
    seller.item === buyer.item || buyer.item.own
  )) throw Error("取引当事者または仕入在庫が不正です");
  if (!saleable(seller.item)) throw Error("販売できない商品です");
  if (!execution && (seller.state.group || buyer?.state.group || seller.item.deferred || buyer?.item.deferred))
    throw Error("円会計のグループ取引は実取引境界が必要です");
  const soldCategory = categorySlot(seller);
  if (buyer) {
    const boughtCategory = categorySlot(buyer);
    if (soldCategory.category !== boughtCategory.category || soldCategory.name !== boughtCategory.name)
      throw Error("売買の品目カテゴリが不一致です");
  }
  if (seller.item.own && (filter?.ownRef?.sku !== seller.sku || filter?.ownRef?.company !== seller.companyId))
    throw Error("自社製品の実際の品目参照が必要です");
  const totals = {
    quantity: addMoney(nonnegative(previous?.quantity ?? 0), quantity),
    amount: addMoney(nonnegative(previous?.amount ?? 0), amount),
  };
  const from = stage(seller);
  // Market reservations already point at the seller's live lots. Preserve
  // their identity on successful actual sales, including partial withdrawals.
  const sellerLots = execution ? translateOriginal(seller.item, from.item) : undefined;
  const to = buyer ? stage(buyer) : undefined;
  if (to) {
    const b = to.state.book!;
    const available = credit
      ? addMoney(addMoney(to.state.cash, b.balance[A.Payable]), b.balance[A.Receivable])
      : to.state.cash;
    if (available < amount) throw Error("仕入資金が不足しています");
  }
  const priorCost = carrying(from.item, "JPY");
  const origins: Origin[] = [];
  let parts: StockSlice[], rows: YenSalePart[];
  if (exactSlices) {
    const result = exactRetailParts(seller, from, exactSlices, quantity, unitPrice, filter, origins);
    parts = result.actual;
    rows = result.rows;
  } else {
    parts = sliceRange(
      stockSlices(from.item, filter?.ownRef).filter((slice) =>
        matchesProduct(slice, filter?.selection)),
      quantity,
    );
    if (parts.reduce((n, part) => addMoney(n, part.qty), 0) !== quantity)
      throw Error("対象在庫が不足しています");
    sell(from.state, from.item, quantity, amount, credit, undefined, origins, undefined, filter);
    rows = parts.map((part) => salePart(part, unitPrice));
  }
  const quality = sliceQuality(parts, seller.item.quality ?? seller.item.q);
  const cost = subtractMoney(priorCost, carrying(from.item, "JPY"));
  const event: YenSaleObservation = {
    sellerId: seller.companyId, sku: seller.sku, category: soldCategory.category,
    channel: buyer ? "wholesale" : "retail", quantity, amount, cost, parts: rows,
  };
  const observed = observation(event, previousObservation);
  if (to) {
    playerPost(to.state, A.Inventory, credit ? A.Payable : A.Cash, amount);
    receiveExactTotal(to.item, quantity, amount, quality, "JPY");
    if (origins.length) addLots(to.item, origins);
    carrying(to.item, "JPY");
  }
  // All observer plans are prepared against live original owners before any
  // ledger/physical draft is applied. No external callback participates.
  const context = execution
    ? execution.channel === "wholesale"
      ? { sellerUnit: execution.sellerUnit, buyerUnit: execution.buyerUnit }
      : { sellerUnit: execution.unit }
    : observations;
  const plan = context ? prepareYenTradeObservations(seller, buyer, event, context) : undefined;
  const extra = execution ? prepareYenExecution(execution, seller, buyer, event, credit, to?.item) : undefined;
  const groupCommit = execution ? prepareYenGroupTrade(seller, buyer, from.item, to?.item, event, credit) : undefined;
  // All execution and observation arithmetic has passed. Market/organization/
  // ledger records are committed only within this synchronous boundary.
  plan?.commit();
  if (sellerLots) {
    const reverse = new Map([...sellerLots].map(([original, draft]) => [draft, original]));
    for (const [original, draft] of sellerLots) original.qty = draft.qty;
    if (from.item.batches) from.item.batches = from.item.batches.map((lot) => (reverse.get(lot) ?? lot) as typeof lot);
    if (from.item.origins) from.item.origins = from.item.origins.map((lot) => (reverse.get(lot) ?? lot) as typeof lot);
  }
  commit(seller, from);
  if (buyer && to) {
    if (execution) {
      // NPC catalogue slots can share their initial Item object with every
      // other firm. Private receipt replacement must occur only on success.
      const b = buyer.state.book!, next = to.state.book!;
      for (let i = 0; i < A.Count; i++) { b.balance[i] = next.balance[i]; b.delta[i] = next.delta[i]; }
      buyer.state.cash = to.state.cash;
      buyer.state.debt = to.state.debt;
      buyer.state.items[buyer.sku] = to.item;
      buyer.item = to.item;
    } else commit(buyer, to);
  }
  extra?.();
  groupCommit?.();
  return { quantity, unitPrice, amount, cost, quality, origins, totals, event, observed };
}
