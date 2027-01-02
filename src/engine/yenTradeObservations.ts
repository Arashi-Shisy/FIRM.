import { addMoney, assertMoney, transactionAmount } from "./money";
import { prepareOrgYenTrade } from "./orgManagement";
import { prepareProfitYenSale } from "./productProfitCapture";
import { manufacturerOf, prepareSegmentYenSale } from "./companySegments";
import type { Game, Unit } from "./types";
import type { YenSaleObservation, YenTradeParty } from "./yenTransactions";

/** Internal narrow patch: check all patches before applying any one of them. */
export interface YenObservationPatch {
  check(): void;
  apply(): void;
}
export interface YenTradeObservationContext {
  sellerUnit?: Unit;
  buyerUnit?: Unit;
}

function nonnegative(value: number) {
  if (assertMoney(value) < 0) throw Error("売上観測値が不正です");
  return value;
}
function assertParty(p: YenTradeParty) {
  if (p.state.moneyUnit !== "JPY" || p.state.book?.moneyUnit !== "JPY")
    throw Error("円会計の取引観測ではありません");
  if (p.state.items[p.sku] !== p.item ||
      nonnegative(p.companyId) > p.state.companies.length)
    throw Error("売上観測の当事者が不一致です");
}

// Defense in depth at the observer boundary: the same sale is represented
// once by its header; each real origin is only a decomposition of it.
function validateEvent(seller: YenTradeParty, buyer: YenTradeParty | undefined, event: YenSaleObservation) {
  assertParty(seller);
  if (buyer) assertParty(buyer);
  if (buyer && (seller.companyId === buyer.companyId ||
      seller.state === buyer.state || seller.state.book === buyer.state.book ||
      seller.state.week !== buyer.state.week ||
      seller.state.companies.length !== buyer.state.companies.length))
    throw Error("売上観測の当事者が不一致です");
  const category = seller.state.items[event.category];
  if (event.sellerId !== seller.companyId || event.sku !== seller.sku ||
      !category || category.own ||
      (seller.item.own ? seller.item.category !== category.name : seller.sku !== event.category) ||
      (buyer && buyer.sku !== event.category) ||
      event.channel !== (buyer ? "wholesale" : "retail"))
    throw Error("売上観測の品目または経路が不一致です");
  const quantity = nonnegative(event.quantity), amount = nonnegative(event.amount);
  nonnegative(event.cost);
  const price = amount / quantity;
  if (!quantity || !Number.isSafeInteger(price) || price < 1)
    throw Error("売上観測の単価または数量が不正です");
  let count = 0, sum = 0, cost = 0;
  const hasCost = event.parts.some((p) => p.cost !== undefined);
  for (const p of event.parts) {
    if (!nonnegative(p.quantity) || transactionAmount(price, p.quantity) !== nonnegative(p.amount) ||
        (hasCost && p.cost === undefined))
      throw Error("売上観測のロット内訳が不一致です");
    if (p.manufacturer !== undefined && p.manufacturer !== "home" &&
        (!/^firm:\d+$/.test(p.manufacturer) || !Number.isSafeInteger(Number(p.manufacturer.slice(5)))))
      throw Error("売上観測の製造者が不正です");
    if (p.ref) { nonnegative(p.ref.company); nonnegative(p.ref.sku); }
    count = addMoney(count, p.quantity);
    sum = addMoney(sum, p.amount);
    if (hasCost) cost = addMoney(cost, nonnegative(p.cost!));
  }
  if (count !== quantity || sum !== amount || (hasCost && cost !== event.cost))
    throw Error("売上観測の実績総額が不一致です");
}

const committed = new WeakSet<YenSaleObservation>();
/**
 * No observer is changed by preparing this plan. A failed check cannot
 * leave one of the three observer families partially updated. The eventual
 * trade entry point must prepare this synchronously before committing its
 * ledger/stock drafts, and invoke this plan only once.
 */
export function prepareYenTradeObservations(
  seller: YenTradeParty,
  buyer: YenTradeParty | undefined,
  event: YenSaleObservation,
  context: YenTradeObservationContext,
) {
  if (committed.has(event)) throw Error("売上観測を二重に確定できません");
  validateEvent(seller, buyer, event);
  if (!buyer && context.buyerUnit) throw Error("小売に買手ユニットはありません");
  const patches = [
    prepareOrgYenTrade(seller.state, context.sellerUnit,
      { sku: event.sku, quantity: event.quantity, amount: event.amount, cost: event.cost }),
    buyer ? prepareOrgYenTrade(buyer.state, context.buyerUnit, { purchase: event.amount }) : undefined,
    prepareProfitYenSale(seller.state, event),
    prepareSegmentYenSale(seller.state, event,
      manufacturerOf(seller.companyId, seller.state.companies.length)),
  ].filter((patch): patch is YenObservationPatch => patch !== undefined);
  let done = false;
  const snapshot = JSON.stringify(event);
  const check = () => {
    if (done || committed.has(event)) throw Error("売上観測を二重に確定できません");
    if (JSON.stringify(event) !== snapshot) throw Error("売上観測イベントが変更されました");
    for (const patch of patches) patch.check();
  };
  return {
    check,
    commit() {
      check();
      for (const patch of patches) patch.apply();
      done = true;
      committed.add(event);
    },
  };
}
