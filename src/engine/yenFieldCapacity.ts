import type { Game, Unit } from "./types";
import { fieldStaffManagement, observeFieldStaffWork } from "./fieldStaff";
import { productCategory } from "./productAffinity";
import { retailPointsForUnits } from "./retailCoefficients";
import { pointTicks } from "./equipmentUsage";

// Provisional calibration for the internal expanded simulation. Units are
// management span per specialist and physical equipment points per week.
export const fieldCalibration = {
  1: { spanAtFullAbility: 20, pointsPerWorker: 1 },
  3: { spanAtFullAbility: 20, pointsPerWorker: 1 },
} as const;
export const matureFieldCalibration = {
  1: { spanAtFullAbility: 30, pointsPerWorker: 10 },
  3: { spanAtFullAbility: 30, pointsPerWorker: 4 },
} as const;
export function fieldSupport(
  g: Game,
  u: Unit,
  params: {
    spanAtFullAbility: number;
    pointsPerWorker: number;
  } = (g.yenMatureSeed?matureFieldCalibration:fieldCalibration)[u.role as 1 | 3],
) {
  const staff = u.fieldStaff;
  if (
    !staff ||
    g.moneyUnit !== "JPY" ||
    g.economyScale !== "expanded-v1" ||
    !g.units.includes(u) ||
    (u.role !== 1 && u.role !== 3) ||
    u.task?.role !== u.role ||
    new Set(u.ids).size !== u.ids.length ||
    !Number.isFinite(params.pointsPerWorker) ||
    params.pointsPerWorker <= 0
  )
    throw Error("円現場の所属・能力条件が不正です");
  const count = u.ids.length;
  const scores = u.ids.reduce((sum, id) => {
    const score = g.economy.profiles[id]?.management;
    if (
      !Number.isSafeInteger(id) ||
      id < 0 ||
      !Number.isFinite(score) ||
      score < 0 ||
      score > 100
    )
      throw Error("現場管理能力が不正です");
    return sum + score;
  }, 0);
  // Same square-root team scaling as specialist throughput. Sharing
  // supervision within a single team reduces the independent spans.
  const management = fieldStaffManagement(u.role, staff, {
    count,
    managementScoreSum: scores / Math.sqrt(count || 1),
    spanAtFullAbility: params.spanAtFullAbility,
  });
  const points = Math.floor(management.supported * params.pointsPerWorker);
  if (!Number.isSafeInteger(points)) throw Error("現場処理量が範囲外です");
  return { ...management, points };
}

export function productionExperience(
  g: Game,
  u: Unit,
  quantity: number,
  capacity: number,
) {
  const staff = u.fieldStaff!;
  const { supported } = fieldSupport(g, u);
  if (u.task?.role !== 1 || !staff.count || !supported) return staff;
  return observeFieldStaffWork(
    1,
    staff,
    [
      {
        category: productCategory(g.items[u.task.item]),
        share: (quantity / capacity) * (supported / staff.count),
      },
    ],
    g.week,
  );
}

// Reconstruct the shared store budget from actual settled lines, never
// award another full week's labor when a second SKU is sold.
export function storeWork(g: Game, u: Unit) {
  if (u.task?.role !== 3 || u.retailSales?.week !== g.week)
    throw Error("店舗週が不正です");
  const categories = new Map<string, number>();
  let total = 0;
  for (const [key, row] of Object.entries(u.retailSales.items)) {
    const id = Number(key),
      p = g.items[id];
    if (
      !p ||
      String(id) !== key ||
      !u.task.list.includes(id) ||
      !Number.isSafeInteger(row.qty) ||
      row.qty < 0
    )
      throw Error("店舗実績が不正です");
    const ticks = pointTicks(
      retailPointsForUnits(p,row.qty),
    );
    total += ticks;
    if (!Number.isSafeInteger(total)) throw Error("店舗実績が範囲外です");
    const name = productCategory(p);
    categories.set(name, (categories.get(name) ?? 0) + ticks);
  }
  return { total, categories };
}
export function finishStoreExperience(g: Game, u: Unit, capacity: number) {
  const staff = u.fieldStaff!;
  const { supported } = fieldSupport(g, u);
  const { total, categories } = storeWork(g, u);
  if (total > pointTicks(capacity)) throw Error("店舗の処理能力を超えています");
  if (!total || !supported) return;
  u.fieldStaff = observeFieldStaffWork(
    3,
    staff,
    Array.from(categories, ([category, ticks]) => ({
      category,
      share: (ticks / pointTicks(capacity)) * (supported / staff.count),
    })),
    g.week,
  );
}
