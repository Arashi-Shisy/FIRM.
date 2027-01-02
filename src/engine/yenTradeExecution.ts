import { addMoney, assertMoney } from "./money";
import { ownerOf } from "./portfolio";
import { activity } from "./workforce";
import { recordProductWork } from "./careerExperience";
import { recordReviewTrade } from "./personnelReviewEvidence";
import { retail } from "./facilities";
import type { Company } from "./business";
import type { Unit, Item } from "./types";
import type { ProductSelection } from "./productSelection";
import type { YenSaleObservation, YenTradeParty } from "./yenTransactions";

export interface YenMarketTotals { sold: number; amount: number }
export type YenTradeExecution =
  | { channel: "wholesale"; seller: Company; buyer: Company; sellerUnit?: Unit; buyerUnit?: Unit; selection?: ProductSelection }
  | { channel: "retail"; seller: Company; unit: Unit; revenues: Map<Unit, number>; market: YenMarketTotals; usage: number; facilityIndices?: number[] };

const nonnegative = (n: number) => {
  if (assertMoney(n) < 0) throw Error("取引実績が不正です");
  return n;
};

/** IDs come from Company, not the current view or the product's manufacturer. */
export function assertYenCompany(c: Company) {
  const g = c.state, home = g.companies.length;
  if (!Number.isSafeInteger(c.id) || c.id < 0 || c.id > home ||
      g.moneyUnit !== "JPY" || g.book?.moneyUnit !== "JPY")
    throw Error("円会計の実取引法人が不正です");
  if (c.id < home ? g.economy.firms[c.id]?.book !== g.book
    : g.economy.firms.some((f) => f.book === g.book))
    throw Error("実取引法人と帳簿の所属が不一致です");
}

function checkUnit(c: Company, u: Unit | undefined) {
  if (!u) return;
  if (!c.state.units.includes(ownerOf(u)) || !Array.isArray(u.ids) ||
      u.ids.some((id) => !Number.isSafeInteger(id) || id < 0 || id >= c.state.economy.profiles.length))
    throw Error("実取引ユニットの所属が不一致です");
}

function prepareActivity(c: Company, item: number, field: "bought" | "retail", n: number) {
  if (c.controller !== "policy" || (field === "bought" && c.state.week < 1)) return () => {};
  const value = addMoney(nonnegative(c.activity?.get(item)?.[field] ?? 0), n);
  return () => { activity(c, item)[field] = value; };
}

function prepareFacilityUse(c: Company, usage: number, indices?: number[]) {
  if (!Number.isFinite(usage) || usage < 0) throw Error("店舗設備稼働量が不正です");
  let remaining = usage;
  const b = c.state.book!;
  const plan: { spec: NonNullable<(typeof b.equipment)[number][2]>; used: number }[] = [];
  const ids = indices ?? b.equipment.map((_, i) => i);
  const seen = new Set<number>();
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id < 0 || id >= b.equipment.length || seen.has(id))
      throw Error("店舗設備参照が不正です");
    seen.add(id);
    const spec = b.equipment[id]?.[2];
    if (spec?.key !== retail) continue;
    if (!Number.isFinite(spec.capacity) || !Number.isFinite(spec.used) ||
        spec.capacity < 0 || spec.used < 0 || spec.used > spec.capacity)
      throw Error("店舗設備残容量が不正です");
    const used = Math.min(remaining, spec.capacity - spec.used);
    plan.push({ spec, used: Math.min(spec.capacity, spec.used + used) });
    remaining -= used;
    if (!remaining) break;
  }
  if (remaining > 1e-9) throw Error("店舗設備能力が不足しています");
  return () => { for (const row of plan) row.spec.used = row.used; };
}

/** Extra live-trade observations, prepared before the book/stock draft is
 * committed. None of these functions changes monetary or physical state
 * until the returned assignment is called. */
export function prepareYenExecution(
  execution: YenTradeExecution,
  seller: YenTradeParty,
  buyer: YenTradeParty | undefined,
  event: YenSaleObservation,
  credit: boolean,
  target?: Item,
) {
  const c = execution.seller, g = c.state;
  assertYenCompany(c);
  if (c.id !== seller.companyId || g !== seller.state || event.channel !== execution.channel)
    throw Error("実取引売手が不一致です");
  if (execution.channel === "wholesale") {
    const d = execution.buyer, to = d.state;
    assertYenCompany(d);
    if (!buyer || !target || d.id !== buyer.companyId || to !== buyer.state ||
        g.companies !== to.companies || g.economy.firms !== to.economy.firms ||
        g.economy.trades !== to.economy.trades || g.week !== to.week)
      throw Error("実取引買手または同一世界の所属が不一致です");
    checkUnit(c, execution.sellerUnit);
    checkUnit(d, execution.buyerUnit);
    const bought = prepareActivity(d, event.category, "bought", event.quantity);
    const trade = {
      week: g.week, from: g.name, to: to.name,
      item: c.id === g.companies.length ? event.sku : event.category,
      qty: event.quantity, amount: event.amount, credit,
      ...(execution.selection && execution.selection.kind !== "category"
        ? { products: event.parts.flatMap((part) => part.ref ? [{ ref: { ...part.ref }, qty: part.quantity }] : []) }
        : {}),
    };
    if (!Array.isArray(g.economy.trades)) throw Error("実取引履歴が不正です");
    // target is the isolated receipt draft. Never write the shared catalogue.
    target.supplier = c.id;
    return () => {
      bought();
      g.economy.trades.push(trade);
      if (execution.sellerUnit)
        recordProductWork(g, execution.sellerUnit.ids, 2, seller.item);
      if (execution.buyerUnit)
        recordProductWork(to, execution.buyerUnit.ids, 6, target);
      recordReviewTrade(execution.sellerUnit, g.week, event.quantity);
      recordReviewTrade(execution.buyerUnit, to.week, event.quantity);
    };
  }
  if (buyer || credit) throw Error("店頭実売の買手はありません");
  const u = execution.unit;
  checkUnit(c, u);
  if (u.role !== 3 || u.retailSales?.week !== g.week || !u.retailSales.items[event.sku] ||
      !execution.revenues.has(u))
    throw Error("店頭の売上観測が未準備です");
  const row = u.retailSales.items[event.sku], m = execution.market;
  const qty = addMoney(nonnegative(row.qty), event.quantity);
  const amount = addMoney(nonnegative(row.amount), event.amount);
  const revenue = addMoney(nonnegative(execution.revenues.get(u)!), event.amount);
  const marketSold = addMoney(nonnegative(m.sold), event.quantity);
  const marketAmount = addMoney(nonnegative(m.amount), event.amount);
  const used = prepareFacilityUse(c, execution.usage, execution.facilityIndices);
  const sold = prepareActivity(c, event.category, "retail", event.quantity);
  return () => {
    row.qty = qty; row.amount = amount;
    execution.revenues.set(u, revenue);
    m.sold = marketSold; m.amount = marketAmount;
    used(); sold();
  };
}
