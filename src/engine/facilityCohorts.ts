import { A, type Book } from "./accounting";
import {addPoints,pointTicks,usedPoints,withUsage,type EquipmentUsage} from "./equipmentUsage";
import { economyScale } from "./fieldStaff";
import { facility, packageFor, retail } from "./facilities";
import type { Game, Item, Unit } from "./types";
import { resolveMoneyUnit, type MoneyUnit } from "./money";
import { yenFacilityDepreciation } from "./yenFacilityMath";

/** A physical batch, not a product or a labor capacity multiplier.
 * Financial fields use the owning book's native currency (legacy 万円 by default). */
export interface FacilityCohortSpec {
  key: string;
  kind: "production" | "retail";
  acquiredWeek: number;
  capacity: number;
  unitCost: number;
  unitFee: number;
  life: number;
}
export interface FacilityCohort extends FacilityCohortSpec {
  id: string;
  count: number;
  remaining: number;
  unitValue: number;
  usageWeek: number;
  allocations: (EquipmentUsage & { unitId: string; count: number })[];
}
export type FacilityCohorts = FacilityCohort[];
export interface FacilityAllocationTarget {
  id: string;
  role: Unit["role"];
  key: string;
}

const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
const positive = (n: number) => natural(n) && n > 0;
const label = (s: unknown): s is string =>
  typeof s === "string" && s.trim().length > 0;
function requireFacility(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) throw Error(message);
}
function sum(values: number[]) {
  let result = 0;
  for (const n of values) {
    requireFacility(
      natural(n) && natural(result + n),
      "設備集計値が範囲外です",
    );
    result += n;
  }
  return result;
}
function multiply(a: number, b: number) {
  requireFacility(
    natural(a) && natural(b) && natural(a * b),
    "設備集計値が範囲外です",
  );
  return a * b;
}
function assertSpec(s: FacilityCohortSpec) {
  requireFacility(
    label(s.key) &&
      ((s.kind === "retail" && s.key === retail) ||
        (s.kind === "production" && s.key !== retail)) &&
      Number.isSafeInteger(s.acquiredWeek) &&
      positive(s.capacity) &&
      natural(s.unitCost) &&
      natural(s.unitFee) &&
      positive(s.life),
    "設備コホートの仕様が不正です",
  );
}

/** Preserve the existing package sizes and prices; later balance calibration may supply a different spec. */
export function aggregateFacilityPackage(
  key: string,
  acquiredWeek: number,
  large = false,
  moneyUnit?: MoneyUnit,
): FacilityCohortSpec {
  const s = packageFor(key, large, moneyUnit);
  const spec: FacilityCohortSpec = {
    key,
    kind: key === retail ? "retail" : "production",
    acquiredWeek,
    capacity: s.capacity,
    unitCost: s.cost,
    unitFee: s.fee,
    life: s.life,
  };
  assertSpec(spec);
  return spec;
}
function assertCohort(c: FacilityCohort) {
  assertSpec(c);
  requireFacility(
    label(c.id) &&
      positive(c.count) &&
      natural(c.remaining) &&
      c.remaining <= c.life &&
      natural(c.unitValue) &&
      c.unitValue <= c.unitCost &&
      (c.remaining > 0 || c.unitValue === 0) &&
      Number.isSafeInteger(c.usageWeek) &&
      c.usageWeek >= c.acquiredWeek &&
      Array.isArray(c.allocations),
    "設備コホートの残高が不正です",
  );
  const seen = new Set<string>();
  for (const a of c.allocations) {
    requireFacility(
      label(a.unitId) &&
        !seen.has(a.unitId) &&
        positive(a.count) &&
        natural(a.used) &&
        usedPoints(a) <= multiply(a.count, c.capacity),
      "設備の重複割当または稼働上限超過です",
    );
    seen.add(a.unitId);
  }
  requireFacility(
    sum(c.allocations.map((a) => a.count)) <= c.count,
    "設備の予約数が保有数を超えています",
  );
}

export function aggregateFacilityTotals(cohorts: FacilityCohorts) {
  requireFacility(Array.isArray(cohorts), "設備コホートが不正です");
  const seen = new Set<string>();
  const totals = {
    count: 0,
    capacity: 0,
    fee: 0,
    cost: 0,
    value: 0,
    allocated: 0,
    used: 0,
  };
  for (const c of cohorts) {
    assertCohort(c);
    requireFacility(!seen.has(c.id), "設備コホートIDが重複しています");
    seen.add(c.id);
    totals.count = sum([totals.count, c.count]);
    totals.capacity = sum([totals.capacity, multiply(c.count, c.capacity)]);
    totals.fee = sum([totals.fee, multiply(c.count, c.unitFee)]);
    totals.cost = sum([totals.cost, multiply(c.count, c.unitCost)]);
    totals.value = sum([totals.value, multiply(c.count, c.unitValue)]);
    totals.allocated = sum([
      totals.allocated,
      sum(c.allocations.map((a) => a.count)),
    ]);
    for (const a of c.allocations) totals.used=addPoints(totals.used,usedPoints(a));
  }
  return totals;
}
function sameLot(a: FacilityCohort, b: FacilityCohort) {
  return (
    a.key === b.key &&
    a.kind === b.kind &&
    a.acquiredWeek === b.acquiredWeek &&
    a.capacity === b.capacity &&
    a.unitCost === b.unitCost &&
    a.unitFee === b.unitFee &&
    a.life === b.life &&
    a.remaining === b.remaining &&
    a.unitValue === b.unitValue &&
    a.usageWeek === b.usageWeek
  );
}
function insert(cohorts: FacilityCohorts, incoming: FacilityCohort) {
  // Same terms are stored compactly. Existing allocation IDs survive consolidation.
  const byId = cohorts.find((c) => c.id === incoming.id);
  requireFacility(
    !byId || sameLot(byId, incoming),
    "設備コホートIDが衝突しています",
  );
  const match = byId ?? cohorts.find((c) => sameLot(c, incoming));
  const next = match
    ? cohorts.map((c) =>
        c === match ? { ...c, count: sum([c.count, incoming.count]) } : c,
      )
    : [...cohorts, incoming];
  aggregateFacilityTotals(next);
  return { cohorts: next, cohortId: match?.id ?? incoming.id };
}

export function purchaseFacilityCohort(
  cohorts: FacilityCohorts,
  id: string,
  spec: FacilityCohortSpec,
  count: number,
) {
  aggregateFacilityTotals(cohorts);
  assertSpec(spec);
  requireFacility(label(id) && positive(count), "設備取得数が不正です");
  const result = insert(cohorts, {
    ...spec,
    id,
    count,
    remaining: spec.life,
    unitValue: spec.unitCost,
    usageWeek: spec.acquiredWeek,
    allocations: [],
  });
  // C must commit this delta and A.Cash/Plant together; B2 does not post the ledger.
  return { ...result, plantDelta: multiply(count, spec.unitCost) };
}

function selected(cohorts: FacilityCohorts, id: string) {
  aggregateFacilityTotals(cohorts);
  const c = cohorts.find((c) => c.id === id);
  requireFacility(c, "設備コホートがありません");
  return c;
}
function free(c: FacilityCohort) {
  return c.count - sum(c.allocations.map((a) => a.count));
}
function replace(
  cohorts: FacilityCohorts,
  old: FacilityCohort,
  next: FacilityCohort,
) {
  const result = cohorts.flatMap((c) =>
    c === old ? (next.count ? [next] : []) : [c],
  );
  aggregateFacilityTotals(result);
  return result;
}
function compatible(c: FacilityCohort, target: FacilityAllocationTarget) {
  requireFacility(
    label(target.id) &&
      target.key === c.key &&
      ((target.role === 1 && c.kind === "production") ||
        (target.role === 3 && c.kind === "retail")),
    "設備種別とユニットが一致しません",
  );
}
export function allocateFacilityCohort(
  cohorts: FacilityCohorts,
  id: string,
  target: FacilityAllocationTarget,
  count: number,
) {
  const c = selected(cohorts, id);
  compatible(c, target);
  requireFacility(
    positive(count) && count <= free(c),
    "設備の空き数が不足しています",
  );
  const existing = c.allocations.find((a) => a.unitId === target.id);
  const allocations = existing
    ? c.allocations.map((a) =>
        a === existing ? { ...a, count: sum([a.count, count]) } : a,
      )
    : [...c.allocations, { unitId: target.id, count, used: 0 }];
  return replace(cohorts, c, { ...c, allocations });
}

export function releaseFacilityCohort(
  cohorts: FacilityCohorts,
  id: string,
  unitId: string,
  count: number,
) {
  const c = selected(cohorts, id);
  const a = c.allocations.find((a) => a.unitId === unitId);
  requireFacility(
    a &&
      positive(count) &&
      count <= a.count &&
      usedPoints(a) <= multiply(a.count - count, c.capacity),
    "使用済み設備または割当数を超える設備は解放できません",
  );
  const allocations = c.allocations.flatMap((x) =>
    x === a
      ? a.count === count
        ? []
        : [{ ...a, count: a.count - count }]
      : [x],
  );
  return replace(cohorts, c, { ...c, allocations });
}

function removeFree(
  cohorts: FacilityCohorts,
  c: FacilityCohort,
  count: number,
) {
  requireFacility(positive(count) && count <= free(c), "未割当設備の不足です");
  return replace(cohorts, c, { ...c, count: c.count - count });
}
export function disposeFacilityCohort(
  cohorts: FacilityCohorts,
  id: string,
  count: number,
) {
  const c = selected(cohorts, id);
  return {
    cohorts: removeFree(cohorts, c, count),
    plantDelta: -multiply(count, c.unitValue),
  };
}
export function transferFacilityCohort(
  source: FacilityCohorts,
  destination: FacilityCohorts,
  id: string,
  destinationId: string,
  count: number,
) {
  requireFacility(
    source !== destination &&
      label(destinationId) &&
      !destination.some((c) => source.includes(c)),
    "移管先が不正です",
  );
  const c = selected(source, id);
  aggregateFacilityTotals(destination);
  const from = removeFree(source, c, count);
  const to = insert(destination, {
    ...c,
    id: destinationId,
    count,
    allocations: [],
  });
  const carrying = multiply(count, c.unitValue);
  return {
    source: from,
    destination: to.cohorts,
    destinationId: to.cohortId,
    sourcePlantDelta: -carrying,
    destinationPlantDelta: carrying,
  };
}
export function facilityUnitCapacity(
  cohorts: FacilityCohorts,
  target: FacilityAllocationTarget,
) {
  aggregateFacilityTotals(cohorts);
  let capacity = 0,
    used = 0,
    count = 0;
  for (const c of cohorts) {
    const a = c.allocations.find((a) => a.unitId === target.id);
    if (!a) continue;
    compatible(c, target);
    capacity = sum([capacity, multiply(a.count, c.capacity)]);
    used = addPoints(used,usedPoints(a));
    count = sum([count, a.count]);
  }
  return { count, capacity, used, remaining: capacity - used };
}
export function beginFacilityCohortWeek(
  cohorts: FacilityCohorts,
  week: number,
) {
  aggregateFacilityTotals(cohorts);
  requireFacility(
    Number.isSafeInteger(week) && cohorts.every((c) => week >= c.usageWeek),
    "設備稼働週が不正です",
  );
  return cohorts.map((c) =>
    week === c.usageWeek
      ? c
      : {
          ...c,
          usageWeek: week,
          allocations: c.allocations.map((a) => withUsage(a,0)),
        },
  );
}
export function recordFacilityCohortUse(
  cohorts: FacilityCohorts,
  id: string,
  target: FacilityAllocationTarget,
  week: number,
  points: number,
  moneyUnit?: "JPY",
) {
  const c = selected(cohorts, id);
  compatible(c, target);
  const a = c.allocations.find((a) => a.unitId === target.id);
  requireFacility(
    a &&
      week === c.usageWeek &&
      (natural(points)||(moneyUnit==="JPY" && pointTicks(points)>0)) &&
      addPoints(usedPoints(a),points) <= multiply(a.count, c.capacity),
    "設備の稼働週または稼働上限が不正です",
  );
  return replace(cohorts, c, {
    ...c,
    allocations: c.allocations.map((x) =>
      x === a ? withUsage(a,addPoints(usedPoints(a),points)) : x,
    ),
  });
}

/** Explicit cohort ownership. Legacy lots and new cohorts are disjoint physical assets
 * sharing the same Plant balance; the cohort value is not a second ledger. */
export function auditFacilityCohortBook(
  book: Book | undefined,
  units: Unit[],
  items: Item[],
) {
  const targets = new Map<string, FacilityAllocationTarget>();
  for (const u of units) {
    if (u.facilityAllocationId === undefined) continue;
    const id = u.facilityAllocationId;
    requireFacility(
      label(id) &&
        !targets.has(id) &&
        (u.role === 1 || u.role === 3) &&
        !u.facilityLine,
      "設備集計ユニットの所属または旧専用ラインと重複しています",
    );
    const t = u.task ?? u.vacancy;
    const key =
      t?.role === 1 && items[t.item]
        ? facility(items[t.item])
        : t?.role === 3
          ? retail
          : "";
    requireFacility(
      !t || (t.role === u.role && label(key)),
      "設備集計ユニットの割当が不正です",
    );
    targets.set(id, { id, role: u.role, key });
  }
  if (book?.facilityCohorts === undefined) return;
  const cohorts = book.facilityCohorts;
  const totals = aggregateFacilityTotals(cohorts);
  for (const c of cohorts)
    for (const a of c.allocations) {
      requireFacility((a.usedRemainder===undefined && a.usedFineRemainder===undefined)||book.moneyUnit==="JPY","稼働端数は円設備専用です");
      const target = targets.get(a.unitId);
      requireFacility(target, "設備の割当先が法人内にありません");
      compatible(c, target);
    }
  const legacyValue = sum(book.equipment.map((lot) => lot[0]));
  requireFacility(
    sum([legacyValue, totals.value]) === book.balance[A.Plant],
    "設備の簿価と帳簿残高が一致しません",
  );
  return totals;
}
export function auditFacilityCohortWorld(g: Game) {
  if (economyScale(g) === "legacy") return;
  const firms = g.economy.firms;
  requireFacility(
    !g.homeView &&
      (g.controlledId == null || g.controlledId === g.companies.length) &&
      !firms.some((f) => f.business?.units === g.units || f.book === g.book),
    "設備監査には元の世界データが必要です",
  );
  const books = new Set<Book>();
  const batches = new Set<FacilityCohort>();
  const base = g.items.filter((p) => !p.own);
  const audit = (book: Book | undefined, units: Unit[], items: Item[]) => {
    if (book) {
      requireFacility(!books.has(book), "設備帳簿が重複しています");
      books.add(book);
      for (const c of book.facilityCohorts ?? []) {
        requireFacility(
          !batches.has(c),
          "設備コホートの法人間所属が重複しています",
        );
        batches.add(c);
      }
    }
    auditFacilityCohortBook(book, units, items);
  };
  audit(g.book, g.units, g.items);
  for (const f of firms) {
    const items = base.slice();
    for (const [id, p] of Object.entries(f.business?.inventory ?? {}))
      items[+id] = p;
    audit(f.book, f.business?.units ?? [], items);
  }
}

/** Proposed accounting delta for one elapsed operating week. This is intentionally
 * not connected to closeBook. The integration caller must enforce one close per week. */
export function depreciateFacilityCohorts(cohorts: FacilityCohorts, moneyUnit?: MoneyUnit) {
  const yen = resolveMoneyUnit(moneyUnit) === "JPY";
  aggregateFacilityTotals(cohorts);
  let charge = 0;
  const next = cohorts.map((c) => {
    if (!c.remaining) return c;
    // Each identical physical asset depreciates with the same whole-万円 rounding.
    // Consume the final residual rather than leaving an unusable balance.
    const perAsset = yen
      ? yenFacilityDepreciation(c.unitValue, c.remaining, c.unitCost, c.life)
      : Math.round(c.unitValue / c.remaining);
    charge = sum([charge, multiply(c.count, perAsset)]);
    return {
      ...c,
      remaining: c.remaining - 1,
      unitValue: c.unitValue - perAsset,
    };
  });
  aggregateFacilityTotals(next);
  return { cohorts: next, plantDelta: -charge, depreciation: charge };
}
