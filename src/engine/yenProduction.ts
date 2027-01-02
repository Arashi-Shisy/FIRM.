import { A, carrying, playerPost, receiveExactTotal, withdraw } from "./accounting";
import { stockSlices, sliceRange, sliceQuality } from "./inventoryLots";
import { materials, inputIds } from "./catalog";
import { facility, operatingCost } from "./facilities";
import { productionCoefficient } from "./productionCoefficients";
import { addMoney, assertMoney, fromLegacyMan, subtractMoney, transactionAmount } from "./money";
import { cloneYenInventoryItem } from "./yenDraft";
import { assertYenCompany, prepareYenFacilityUse } from "./yenTradeExecution";
import { manufacturerOf, prepareSegmentYenProduction } from "./companySegments";
import { prepareOrgYenProduction } from "./orgManagement";
import { prepareProfitYenProduction } from "./productProfitCapture";
import { ownerOf } from "./portfolio";
import { available } from "./lifecycle";
import type { Company } from "./business";
import type { Item, Unit } from "./types";
import type { YenObservationPatch } from "./yenTradeObservations";

export interface YenProductionMaterial {
  sku: number;
  quantity: number;
  cost: number;
  deferred: number;
}
interface YenProductionRequest {
  company: Company;
  sku: number;
  quantity: number;
  /** Already in native integer yen. Do not convert counts or this total. */
  operatingFeePerUnit: number;
  workmanship: number;
  unit?: Unit;
  facilityIndices?: number[];
}

const nonnegative = (n: number) => {
  if (assertMoney(n) < 0) throw Error("生産数量または金額が不正です");
  return n;
};
function quality(n: number) {
  if (!Number.isFinite(n) || n < 0 || n > 100) throw Error("生産品質が不正です");
  return n;
}

/** Existing fee classification expects a 万円 price, not a native JPY price.
 * This preserves that classification. Real low-price economics are calibrated
 * separately when the new-world catalogue is enabled. */
export function yenOperatingCost(p: Item) {
  const price = nonnegative(p.price);
  return fromLegacyMan(operatingCost({ ...p, price: price / 10000 }), "JPY");
}

/** Produce one real lot from actual source SKUs. Every input/expense/device
 * and local observation is prepared on narrow drafts before any mutation. */
export function produceJPY({
  company, sku, quantity, operatingFeePerUnit, workmanship, unit, facilityIndices,
}: YenProductionRequest) {
  assertYenCompany(company);
  const g = company.state, book = g.book!, output = g.items[sku];
  if (!Number.isSafeInteger(sku) || sku < 0 || !output ||
      !available(output, { role: 1, item: sku, label: "生産" }) ||
      book.failed != null || book.closed || !nonnegative(quantity))
    throw Error("生産対象または数量が不正です");
  quality(workmanship);
  if (unit && (!g.units.includes(ownerOf(unit)) || unit.role !== 1 ||
      unit.task?.role !== 1 || unit.task.item !== sku))
    throw Error("生産ユニットの所属が不一致です");
  if (g.cash !== book.balance[A.Cash] ||
      g.debt !== subtractMoney(-book.balance[A.Loan],nonnegative(book.internalDebt ?? 0)))
    throw Error("生産法人の帳簿残高が不一致です");
  const operating = transactionAmount(nonnegative(operatingFeePerUnit), quantity);
  if (g.cash < operating) throw Error("操業資金不足");
  // Only the affected item slots and the trial balance movements are staged.
  const drafts = new Map<number,Item>(), physicalItems = new Set<Item>();
  const member = g.group && (company.id === g.companies.length || !!g.group.basis?.[company.id]);
  const touch = (id: number) => {
    let item = drafts.get(id);
    if (!item) {
      const original = g.items[id];
      if (!original) throw Error("生産材料の品目が不明です");
      if (physicalItems.has(original)) throw Error("生産在庫の品目参照が重複しています");
      physicalItems.add(original);
      carrying(original,"JPY");
      const margin = assertMoney(original.deferred ?? 0);
      if (margin && (!member || !original.qty))
        throw Error("生産在庫の内部未実現利益が不正です");
      item = cloneYenInventoryItem(original);
      drafts.set(id,item);
    }
    return item;
  };
  const result = touch(sku);
  const consumed: YenProductionMaterial[] = [];
  let materialCost = 0, transferredMargin = 0, weightedQuality = 0, parts = 0;
  for (const demand of materials(output)) {
    if (!Number.isSafeInteger(demand.id) || demand.id < 0 || !g.items[demand.id] ||
        !nonnegative(demand.count))
      throw Error("生産BOMが不正です");
    let remaining = nonnegative(quantity * demand.count);
    for (const id of inputIds(g,demand.id)) {
      if (!remaining) break;
      if (id === sku) throw Error("生産品目を同じ生産の材料にできません");
      const available = drafts.get(id) ?? g.items[id];
      const used = Math.min(remaining,nonnegative(available.qty ?? 0));
      if (!used) continue;
      const source = touch(id);
      const q = quality(sliceQuality(sliceRange(stockSlices(source),used),source.quality ?? source.q));
      const margin = assertMoney(source.deferred ?? 0);
      const cost = withdraw(source,used,undefined,undefined,undefined,undefined,"JPY");
      const moved = subtractMoney(margin,source.deferred ?? 0);
      materialCost = addMoney(materialCost,cost);
      transferredMargin = addMoney(transferredMargin,moved);
      const nextParts = addMoney(parts,used);
      // Quality weights are not currency. Stable weighted average avoids a
      // huge intermediate quality×quantity sum.
      weightedQuality = weightedQuality * (parts / nextParts) + q * (used / nextParts);
      parts = nextParts;
      consumed.push({sku:id,quantity:used,cost,deferred:moved});
      remaining -= used;
    }
    if (remaining) throw Error("生産材料が不足しています");
  }
  if (transferredMargin || result.deferred !== undefined)
    result.deferred = addMoney(result.deferred ?? 0,transferredMargin);
  const total = addMoney(materialCost,operating);
  const batchQuality = quality(Math.round(parts
    ? weightedQuality * 0.45 + quality(output.q) * 0.35 + workmanship * 0.2
    : workmanship));
  const oldQty = result.qty ?? 0;
  receiveExactTotal(result,quantity,total,batchQuality,"JPY",manufacturerOf(company.id,g.companies.length));
  const weekly = result.weekly ?? { sold: 0, revenue: 0 };
  result.weekly = {...weekly,made:addMoney(nonnegative(weekly.made ?? 0),quantity)};
  result.batch = Math.round(quality(result.batch ?? 0) * (oldQty / result.qty!) +
    workmanship * (quantity / result.qty!));
  // Material use is a reclassification within Inventory; only the actual
  // operating payment increases the ledger's Inventory balance.
  let before = 0, after = 0;
  for (const [id,item] of drafts) {
    before = addMoney(before,carrying(g.items[id],"JPY"));
    after = addMoney(after,carrying(item,"JPY"));
  }
  if (before > book.balance[A.Inventory] || after !== addMoney(before,operating))
    throw Error("生産在庫と元帳原価が不一致です");
  const draftState = {
    ...g, book:{...book,balance:book.balance.slice(),delta:book.delta.slice()},
  };
  playerPost(draftState,A.Inventory,A.Cash,operating);
  const running = addMoney(nonnegative(book.running ?? 0),operating);
  const usage = quantity / productionCoefficient(output);
  const equipment = prepareYenFacilityUse(book,facility(output),usage,facilityIndices);
  const patches = [
    prepareOrgYenProduction(g,unit,sku,quantity),
    prepareProfitYenProduction(g,sku,consumed),
    prepareSegmentYenProduction(g,sku,consumed.map((m)=>m.sku)),
  ].filter((p):p is YenObservationPatch => p !== undefined);
  for (const patch of patches) patch.check();
  for (const patch of patches) patch.apply();
  equipment();
  for (let i=0;i<A.Count;i++) {
    book.balance[i]=draftState.book.balance[i];
    book.delta[i]=draftState.book.delta[i];
  }
  book.running=running;g.cash=draftState.cash;g.debt=draftState.debt;
  // Private replacements are used only after successful preflight; unowned
  // catalogue placeholders shared with other firms never receive stock.
  for (const [id,item] of drafts) g.items[id]=item;
  return { sku, quantity, operating, materialCost, total, quality:batchQuality, consumed, deferred:transferredMargin };
}
