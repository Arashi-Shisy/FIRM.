import { prepareYenProductionMetric } from "./careerMetrics";
import { prepareYenCohortUse } from "./yenCohortUse";
import { prepareYenProductionWork } from "./careerExperience";
import { prepareYenProductionReview } from "./personnelReviewEvidence";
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
  /** Actual execution context; explicit fixture calls may omit personnel. */
  personnel?: { planned?: number };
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
  if(p.yenProcessing!==undefined){
    if(!price||!nonnegative(p.yenProcessing))throw Error("円品目の売価・操業費が不正です");
    return p.yenProcessing;
  }
  return fromLegacyMan(operatingCost({ ...p, price: price / 10000 }), "JPY");
}

/** Quantity-only feasibility for an actual plan. Repeated BOM demands use
 * the same remaining source quantity in the same order as the posting draft. */
export function planYenProductionQuantity(g: Company["state"], sku: number, cap: number) {
  nonnegative(cap);
  const output=g.items[sku];
  if (!output) throw Error("生産対象が不正です");
  const requirements=materials(output).map((row)=>{
    if (!Number.isSafeInteger(row.id) || row.id<0 || !g.items[row.id] || !nonnegative(row.count))
      throw Error("生産BOMが不正です");
    const sources=inputIds(g,row.id);
    if (sources.includes(sku)) throw Error("生産品目を同じ生産の材料にできません");
    return { ...row,sources };
  });
  const shortages=(quantity:number) => {
    const remainingBySku=new Map<number,number>(), missing=new Set<string>();
    for(const row of requirements) {
      let needed=nonnegative(quantity*row.count);
      for(const source of row.sources) {
        if(!needed)break;
        const available=remainingBySku.get(source) ?? nonnegative(g.items[source].qty ?? 0);
        const used=Math.min(available,needed);
        remainingBySku.set(source,available-used);
        needed-=used;
      }
      if(needed)missing.add(row.name);
    }
    return [...missing];
  };
  if (!shortages(cap).length) return {quantity:cap,missing:[] as string[]};
  let low=0,high=cap;
  while(high-low>1) {
    const middle=low+Math.floor((high-low)/2);
    if(shortages(middle).length)high=middle;
    else low=middle;
  }
  return {quantity:low,missing:low?[]:shortages(1)};
}

/** Produce one real lot from actual source SKUs. Every input/expense/device
 * and local observation is prepared on narrow drafts before any mutation. */
export function produceJPY({
  company, sku, quantity, operatingFeePerUnit, workmanship, unit, facilityIndices, personnel,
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
  if (personnel && (!unit || !Array.isArray(unit.ids) ||
      new Set(unit.ids).size !== unit.ids.length ||
      unit.ids.some((id) => !Number.isSafeInteger(id) || id < 0 ||
        !g.economy.profiles[id] || !company.employees.includes(id)) ||
      (personnel.planned !== undefined && !Number.isSafeInteger(personnel.planned)) ||
      (personnel.planned ?? 0) < 0))
    throw Error("生産人材実績の所属または計画が不正です");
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
      weightedQuality += q * used; // Same non-currency calculation order as legacy.
      if (!Number.isFinite(weightedQuality)) throw Error("生産品質の加重値が不正です");
      parts = addMoney(parts,used);
      consumed.push({sku:id,quantity:used,cost,deferred:moved});
      remaining -= used;
    }
    if (remaining) throw Error("生産材料が不足しています");
  }
  if (transferredMargin || result.deferred !== undefined)
    result.deferred = addMoney(result.deferred ?? 0,transferredMargin);
  const total = addMoney(materialCost,operating);
  const batchQuality = quality(Math.round(parts
    ? (weightedQuality / parts) * 0.45 + quality(output.q) * 0.35 + workmanship * 0.2
    : workmanship));
  const oldQty = result.qty ?? 0;
  receiveExactTotal(result,quantity,total,batchQuality,"JPY",manufacturerOf(company.id,g.companies.length));
  const weekly = result.weekly ?? { sold: 0, revenue: 0 };
  result.weekly = {...weekly,made:addMoney(nonnegative(weekly.made ?? 0),quantity)};
  result.batch = quality(Math.round((quality(result.batch ?? 0) * oldQty + workmanship * quantity) / result.qty!));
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
  const equipment = unit?.facilityAllocationId!=null
    ? prepareYenCohortUse(g,unit,facility(output),usage,facilityIndices)
    : prepareYenFacilityUse(book,facility(output),usage,facilityIndices);
  const patches = [
    prepareOrgYenProduction(g,unit,sku,quantity),
    prepareProfitYenProduction(g,sku,consumed),
    prepareSegmentYenProduction(g,sku,consumed.map((m)=>m.sku)),
    personnel && unit ? prepareYenProductionMetric(g,unit,output,quantity,batchQuality) : undefined,
    personnel && unit ? prepareYenProductionWork(g,unit.ids,output) : undefined,
    personnel && unit ? prepareYenProductionReview(unit,g.week,quantity,personnel.planned) : undefined,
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
