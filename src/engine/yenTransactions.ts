import { A, carrying, playerPost, receiveExactTotal, sell } from "./accounting";
import { sliceQuality, sliceRange, stockSlices } from "./inventoryLots";
import { addLots, saleable, type Origin } from "./lifecycle";
import { matchesProduct, type StockFilter } from "./productSelection";
import { addMoney, assertMoney, subtractMoney, transactionAmount } from "./money";
import type { Game, Item } from "./types";

export interface YenTradeParty {
  state: Game;
  item: Item;
  sku: number;
}
export interface YenTradeTotals {
  quantity: number;
  amount: number;
}
interface YenTradeOptions {
  seller: YenTradeParty;
  buyer?: YenTradeParty;
  quantity: number;
  unitPrice: number;
  credit?: boolean;
  filter?: StockFilter;
  /** Optional caller-owned aggregate; return a new value only on success. */
  previous?: YenTradeTotals;
}

function nonnegative(value: number) {
  if (assertMoney(value) < 0) throw Error("取引金額または数量が不正です");
  return value;
}

// Only mutable ledger and stock fields are staged. No world/history clone,
// no retained prepared transaction, no external callback between preflight and commit.
function stage({ state, item, sku }: YenTradeParty): YenTradeParty {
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

/**
 * Native integer-yen trade ledger + stock transaction for explicit fixtures.
 * Cash/credit B2B share the exact same amount on both sides; cash-only retail
 * has no fictitious buyer book. No market, group, or policy side effects yet.
 * The caller must not use this as a full market transfer until those observers
 * have joined the same preflight boundary.
 */
export function transactJPY({
  seller, buyer, quantity, unitPrice, credit = false, filter, previous,
}: YenTradeOptions) {
  if (nonnegative(quantity) < 1 || nonnegative(unitPrice) < 1)
    throw Error("取引単価または数量が不正です");
  const amount = transactionAmount(unitPrice, quantity);
  if (credit && !buyer) throw Error("小売の掛売りは未接続です");
  if (buyer && (
    seller.state === buyer.state || seller.state.book === buyer.state.book ||
    seller.item === buyer.item || buyer.item.own
  )) throw Error("取引当事者または仕入在庫が不正です");
  if (!saleable(seller.item)) throw Error("販売できない商品です");
  if (seller.state.group || buyer?.state.group || seller.item.deferred || buyer?.item.deferred)
    throw Error("円会計のグループ取引はまだ未接続です");
  const soldCategory = categorySlot(seller);
  if (buyer) {
    const boughtCategory = categorySlot(buyer);
    if (soldCategory.category !== boughtCategory.category || soldCategory.name !== boughtCategory.name)
      throw Error("売買の品目カテゴリが不一致です");
  }
  if (seller.item.own && filter?.ownRef?.sku !== seller.sku)
    throw Error("自社製品の実際の品目参照が必要です");
  const totals = {
    quantity: addMoney(nonnegative(previous?.quantity ?? 0), quantity),
    amount: addMoney(nonnegative(previous?.amount ?? 0), amount),
  };
  const from = stage(seller);
  const to = buyer ? stage(buyer) : undefined;
  if (to) {
    const b = to.state.book!;
    const available = credit
      ? addMoney(addMoney(to.state.cash, b.balance[A.Payable]), b.balance[A.Receivable])
      : to.state.cash;
    if (available < amount) throw Error("仕入資金が不足しています");
  }
  const parts = sliceRange(
    stockSlices(from.item, filter?.ownRef).filter((slice) =>
      matchesProduct(slice, filter?.selection)),
    quantity,
  );
  if (parts.reduce((n, part) => addMoney(n, part.qty), 0) !== quantity)
    throw Error("対象在庫が不足しています");
  const quality = sliceQuality(parts, from.item.quality ?? from.item.q);
  const priorCost = carrying(from.item, "JPY");
  const origins: Origin[] = [];
  sell(from.state, from.item, quantity, amount, credit, undefined, origins, undefined, filter);
  const cost = subtractMoney(priorCost, carrying(from.item, "JPY"));
  if (to) {
    playerPost(to.state, A.Inventory, credit ? A.Payable : A.Cash, amount);
    receiveExactTotal(to.item, quantity, amount, quality, "JPY");
    if (origins.length) addLots(to.item, origins);
    // Price and quantity cannot independently regenerate a previously rounded
    // book value. The exact total is the single monetary authority.
    carrying(to.item, "JPY");
  }
  commit(seller, from);
  if (buyer && to) commit(buyer, to);
  return { quantity, unitPrice, amount, cost, quality, origins, totals };
}
