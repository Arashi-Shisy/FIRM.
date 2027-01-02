import type { Game, Unit } from "./types";
import {
  auditFacilityCohortBook,
  facilityUnitCapacity,
  recordFacilityCohortUse,
} from "./facilityCohorts";
import { economyScale } from "./fieldStaff";
import {
  equipmentTicksPerPoint,
  pointTicks,
  usedPoints,
} from "./equipmentUsage";

function allocation(g: Game, u: Unit, key: string) {
  if (
    economyScale(g) !== "expanded-v1" ||
    !u.facilityAllocationId ||
    !g.book?.facilityCohorts ||
    !g.units.includes(u) ||
    u.task?.role !== u.role ||
    g.book.moneyUnit !== "JPY" ||
    u.facilityLine
  )
    throw Error("円集計設備の実所属または割当が不正です");
  const cohorts = g.book.facilityCohorts;
  auditFacilityCohortBook(g.book, g.units, g.items);
  const target = { id: u.facilityAllocationId, role: u.role, key };
  const capacity = facilityUnitCapacity(cohorts, target);
  if (
    !capacity.count ||
    cohorts.some(
      (c) =>
        c.usageWeek !== g.week &&
        c.allocations.some((a) => a.unitId === target.id),
    )
  )
    throw Error("円集計設備の予約数または稼働週が不正です");
  return { target, cohorts, capacity };
}
export function remainingYenCohort(g: Game, u: Unit, key: string) {
  return allocation(g, u, key).capacity.remaining;
}
export function prepareYenCohortUse(
  g: Game,
  u: Unit,
  key: string,
  points: number,
  indices?: number[],
) {
  if (indices?.length) throw Error("集計設備と個別設備の二重使用はできません");
  const { target, cohorts } = allocation(g, u, key);
  let left = pointTicks(points),
    next = cohorts;
  for (const c of cohorts) {
    const a = c.allocations.find((r) => r.unitId === target.id);
    if (!a) continue;
    const ticks = Math.min(
      left,
      pointTicks(c.capacity * a.count) - pointTicks(usedPoints(a)),
    );
    if (ticks > 0)
      next = recordFacilityCohortUse(
        next,
        c.id,
        target,
        g.week,
        ticks / equipmentTicksPerPoint,
        "JPY",
      );
    left -= ticks;
    if (!left) break;
  }
  if (left) throw Error("円集計設備の残容量が不足しています");
  return () => {
    g.book!.facilityCohorts = next;
  };
}
