import { A, playerPostBatchJPY, type Book, type Posting } from "./accounting";
import { aggregateFacilityPackage, aggregateFacilityTotals, auditFacilityCohortBook,
  disposeFacilityCohort, purchaseFacilityCohort, type FacilityCohorts } from "./facilityCohorts";
import { FACILITY_CAPACITY_LIMIT, facility, facilityAllocation, packageFor, retail, type Facility } from "./facilities";
import { addMoney, assertMoney, mulDivMoney, multiplyMoney, subtractMoney } from "./money";
import { yenFacilityDepreciation } from "./yenFacilityMath";
import { economyScale } from "./fieldStaff";
import type { Game } from "./types";

function natural(n: number) {
  if (assertMoney(n) < 0) throw Error("設備集計値が不正です");
  return n;
}

// The two representations share Plant, never two separate money balances.
export function yenEquipmentSummary(b: Book) {
  if (b.moneyUnit !== "JPY") throw Error("円会計帳簿がありません");
  let value = 0, fee = 0;
  const seen = new Set<Facility>();
  const specs = new Set<NonNullable<Facility[2]>>();
  for (const lot of b.equipment) {
    if (seen.has(lot)) throw Error("設備の重複保有です");
    seen.add(lot);
    const [v, left, s] = lot;
    natural(v);
    yenFacilityDepreciation(v, left, s?.cost, s?.life);
    if (s) {
      if (specs.has(s) || !s.key || !natural(s.capacity) || !Number.isFinite(s.used) || s.used < 0 || s.used > s.capacity)
        throw Error("設備仕様または使用数が不正です");
      specs.add(s);
      fee = addMoney(fee, natural(s.fee));
    }
    value = addMoney(value, v);
  }
  const totals = aggregateFacilityTotals(b.facilityCohorts ?? []);
  value = addMoney(value, totals.value);
  fee = addMoney(fee, totals.fee);
  if (value !== b.balance[A.Plant]) throw Error("設備の簿価と帳簿残高が一致しません");
  return { value, fee };
}
function bookFor(g: Game) {
  const b = g.book;
  if (g.moneyUnit !== "JPY" || b?.moneyUnit !== "JPY" || b.closed || b.failed !== undefined)
    throw Error("有効な円会計帳簿がありません");
  if (g.cash !== b.balance[A.Cash] || g.debt !== subtractMoney(-b.balance[A.Loan], natural(b.internalDebt ?? 0)))
    throw Error("現金または債務と帳簿残高が一致しません");
  yenEquipmentSummary(b);
  auditFacilityCohortBook(b, g.units, g.items);
  return b;
}
function validKey(g: Game, key: string) {
  if (key !== retail && !g.items.some((p) => facility(p) === key))
    throw Error("投資対象を確認してください");
}
function change(g: Game, b: Book, equipment: Facility[], cohorts: FacilityCohorts | undefined,
  plantDelta: number, entries: readonly Posting[]) {
  const balance = b.balance.slice();
  balance[A.Plant] = addMoney(balance[A.Plant], plantDelta);
  const draft = { ...b, balance, equipment, facilityCohorts: cohorts };
  yenEquipmentSummary(draft);
  auditFacilityCohortBook(draft, g.units, g.items);
  // All physical and cash/observation checks precede the first real mutation.
  playerPostBatchJPY(g, entries);
  b.equipment = equipment;
  if (cohorts !== undefined) b.facilityCohorts = cohorts;
}
function proceedsEntries(value: number, proceeds: number): Posting[] {
  return [[A.Cash, A.Plant, proceeds], [A.Disposal, A.Plant, subtractMoney(value, proceeds)]];
}

export function installYenFacility(g: Game, key: string, large = false) {
  const b = bookFor(g);
  validKey(g, key);
  const s = packageFor(key, large, "JPY");
  if (g.cash < s.cost) throw Error("設備の取得資金が不足しています");
  // Existing individual cap remains. Expanded cohorts use separate explicit API.
  let capacity = s.capacity;
  for (const [, , spec] of b.equipment)
    if (spec?.key === key) capacity = addMoney(capacity, spec.capacity);
  for (const c of b.facilityCohorts ?? [])
    if (c.key === key) capacity = addMoney(capacity, multiplyMoney(c.count, c.capacity));
  if (capacity > FACILITY_CAPACITY_LIMIT) throw Error("設備能力の上限です");
  change(g, b, [...b.equipment, [s.cost, s.life, s]], b.facilityCohorts,
    s.cost, [[A.Plant, A.Cash, s.cost]]);
}

export function disposeYenFacility(g: Game, key: string, large = false, selected?: number) {
  const b = bookFor(g);
  const allocation = facilityAllocation(g);
  const usable = (i: number) => {
    const s = b.equipment[i]?.[2];
    return !!s && s.key === key && (s.capacity > 10) === large && !s.used &&
      (allocation.shared === undefined || allocation.shared.includes(i));
  };
  const i = selected ?? b.equipment.findIndex((_, j) => usable(j));
  if (!Number.isSafeInteger(i) || i < 0 || !usable(i)) throw Error("対象設備がないか予約・使用済みです");
  const value = b.equipment[i][0];
  change(g, b, b.equipment.filter((_, j) => i !== j), b.facilityCohorts,
    -value, proceedsEntries(value, mulDivMoney(value, 7, 10, "floor")));
}

function expanded(g: Game) {
  if (economyScale(g) !== "expanded-v1") throw Error("設備コホートは拡張規模専用です");
}
export function installYenFacilityCohort(g: Game, key: string, id: string, count: number, large = false) {
  const b = bookFor(g);
  expanded(g);
  validKey(g, key);
  const result = purchaseFacilityCohort(b.facilityCohorts ?? [], id,
    aggregateFacilityPackage(key, g.week, large, "JPY"), count);
  if (g.cash < result.plantDelta) throw Error("設備の取得資金が不足しています");
  change(g, b, b.equipment, result.cohorts, result.plantDelta, [[A.Plant, A.Cash, result.plantDelta]]);
  return result.cohortId;
}
export function disposeYenFacilityCohort(g: Game, id: string, count: number) {
  const b = bookFor(g);
  expanded(g);
  const cohorts = b.facilityCohorts ?? [];
  const result = disposeFacilityCohort(cohorts, id, count);
  const c = cohorts.find((x) => x.id === id)!;
  const value = -result.plantDelta;
  // A sale of N identical assets is identical to N single asset sales.
  const proceeds = multiplyMoney(mulDivMoney(c.unitValue, 7, 10, "floor"), count);
  change(g, b, b.equipment, result.cohorts, result.plantDelta, proceedsEntries(value, proceeds));
}
