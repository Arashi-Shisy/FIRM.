import { A, type Book } from "./accounting";
import { addMoney, assertMoney } from "./money";
interface CashFlowWeek {
  acquired: number;
  sold: number;
  complete: boolean;
  noncash?: true;
}
interface CashFlowQuarter {
  quarterFirst: number;
  first: number;
  last: number;
  weeks: number;
  acquired: number;
  sold: number;
  incomplete?: true;
  noncash?: true;
}
export interface EquipmentCashBook {
  pending: CashFlowWeek;
  current?: CashFlowQuarter;
  sealed?: CashFlowQuarter;
}
export const newEquipmentCash = (): EquipmentCashBook => ({
  pending: { acquired: 0, sold: 0, complete: true },
});
function observe(b: Book) {
  // Old saves may include open-week movements before this observer existed.
  return (b.equipmentCash ??= {
    pending: { acquired: 0, sold: 0, complete: false },
  });
}
export function recordEquipmentCash(b: Book, dr: A, cr: A, n: number) {
  if (n <= 0 || (dr !== A.Plant && cr !== A.Plant)) return;
  const p = observe(b).pending;
  if (dr === A.Plant && cr === A.Cash) p.acquired += n;
  else if (dr === A.Cash && cr === A.Plant) p.sold += n;
  else if (dr !== A.Depreciation && dr !== A.Disposal) p.noncash = true;
}
export function markNoncashReorganization(b: Book) {
  observe(b).pending.noncash = true;
}
export function closeEquipmentCash(b: Book, week: number) {
  const yen = b.moneyUnit === "JPY";
  const s = observe(b),
    p = s.pending;
  if (yen && [p.acquired, p.sold].some((n) => assertMoney(n) < 0))
    throw Error("設備現金観測が不正です");
  s.pending = { acquired: 0, sold: 0, complete: true };
  if (week < 1) return;
  const first = Math.floor((week - 1) / 13) * 13 + 1;
  if (s.current?.quarterFirst !== first)
    s.current = {
      quarterFirst: first,
      first: week,
      last: week - 1,
      weeks: 0,
      acquired: 0,
      sold: 0,
    };
  const q = s.current;
  if (yen && [q.acquired, q.sold, q.weeks].some((n) => assertMoney(n) < 0))
    throw Error("設備現金観測が不正です");
  const matches = yen
    ? BigInt(assertMoney(b.delta[A.Plant])) === BigInt(p.acquired) - BigInt(p.sold) -
        BigInt(assertMoney(b.delta[A.Depreciation])) - BigInt(assertMoney(b.delta[A.Disposal]))
    : b.delta[A.Plant] === p.acquired - p.sold - b.delta[A.Depreciation] - b.delta[A.Disposal];
  if (
    q.last !== week - 1 ||
    !p.complete ||
    (!p.noncash && !matches)
  )
    q.incomplete = true;
  if (p.noncash) q.noncash = true;
  q.last = week;
  q.weeks = yen ? addMoney(q.weeks, 1) : q.weeks + 1;
  q.acquired = yen ? addMoney(q.acquired, p.acquired) : q.acquired + p.acquired;
  q.sold = yen ? addMoney(q.sold, p.sold) : q.sold + p.sold;
  if (week % 13 === 0) {
    s.sealed = q;
    delete s.current;
  }
}
export function equipmentCashQuarter(
  b: Book,
  first: number,
  last: number,
): { acquired?: number; sold?: number; unknown?: "未観測" | "非現金再編" } {
  const q = b.equipmentCash?.sealed;
  if (
    !q ||
    q.incomplete ||
    q.weeks !== 13 ||
    q.first !== first ||
    q.quarterFirst !== first ||
    q.last !== last ||
    last - first !== 12
  )
    return { unknown: "未観測" as const };
  // Cash plant movements are identifiable, but non-cash corporate changes can
  // distort CFO/working capital, so no free cash flow estimate for this period.
  return {
    acquired: q.acquired,
    sold: q.sold,
    ...(q.noncash ? { unknown: "非現金再編" as const } : {}),
  };
}
