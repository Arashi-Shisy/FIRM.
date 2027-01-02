// Both catalogs use rational coefficients. 120 ticks represent one point,
// including fifths in production and eighths/thirds in store work.
export const equipmentTicksPerPoint = 120;
const scale = equipmentTicksPerPoint;
export interface EquipmentUsage {
  used: number;
  usedRemainder?: number;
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
  if (row.usedRemainder === undefined) return row.used;
  const rest = row.usedRemainder;
  if (!Number.isSafeInteger(rest) || rest <= 0 || rest >= scale)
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
  if (!Number.isSafeInteger(points) || points < 0) {
    const ticks = pointTicks(points);
    copy.used = Math.floor(ticks / scale);
    if (ticks % scale) copy.usedRemainder = ticks % scale;
  }
  return copy;
}
