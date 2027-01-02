// Keep the original 1/120 serialized fraction exactly. Native-yen mass
// production needs finer physical point increments (e.g. 1/1,000 pt/item).
// Integer point arithmetic uses a common denominator; legacy snapshots with
// the original fraction are read without migration or rewriting their value.
const legacyScale = 120;
export const equipmentTicksPerPoint = 120_000;
const scale = equipmentTicksPerPoint;
const finePerLegacyTick = scale / legacyScale;
export interface EquipmentUsage {
  used: number;
  usedRemainder?: number;
  usedFineRemainder?: number;
}
export function pointTicks(points: number) {
  const raw = points * scale,
    ticks = Math.round(raw);
  if (
    !Number.isSafeInteger(ticks) ||
    points < 0 ||
    Math.abs(raw - ticks) > 1e-6 ||
    (points > 0 && !ticks)
  )
    throw Error("設備の稼働量が表現範囲外です");
  return ticks;
}
function fromTicks(ticks: number) {
  const value = ticks / scale;
  if (pointTicks(value) !== ticks) throw Error("設備稼働端数を復元できません");
  return value;
}
export function usedPoints(row: EquipmentUsage) {
  if (row.usedRemainder === undefined && row.usedFineRemainder === undefined)
    return row.used;
  let rest: number;
  if (row.usedFineRemainder !== undefined) {
    rest = row.usedFineRemainder;
    if (row.usedRemainder !== undefined || !Number.isSafeInteger(rest) ||
      rest <= 0 || rest >= scale || rest % finePerLegacyTick === 0)
      throw Error("設備稼働端数が不正です");
  } else {
    const original = row.usedRemainder!;
    if (!Number.isSafeInteger(original) || original <= 0 || original >= legacyScale)
      throw Error("設備稼働端数が不正です");
    rest = original * finePerLegacyTick;
  }
  if (!Number.isSafeInteger(row.used) || row.used < 0)
    throw Error("設備稼働端数が不正です");
  const ticks = pointTicks(row.used) + rest;
  if (!Number.isSafeInteger(ticks)) throw Error("設備の稼働量が範囲外です");
  return fromTicks(ticks);
}
export function addPoints(a: number, b: number) {
  if (Number.isInteger(a) && Number.isInteger(b) && Number.isSafeInteger(a + b))
    return a + b;
  const ticks = pointTicks(a) + pointTicks(b);
  if (!Number.isSafeInteger(ticks)) throw Error("設備稼働合計が範囲外です");
  return fromTicks(ticks);
}
export function withUsage<T extends EquipmentUsage>(row: T, points: number): T {
  const copy = { ...row, used: points };
  delete copy.usedRemainder;
  delete copy.usedFineRemainder;
  if (!Number.isSafeInteger(points) || points < 0) {
    const ticks = pointTicks(points);
    copy.used = Math.floor(ticks / scale);
    const rest = ticks % scale;
    if (rest % finePerLegacyTick) copy.usedFineRemainder = rest;
    else if (rest) copy.usedRemainder = rest / finePerLegacyTick;
  }
  return copy;
}
