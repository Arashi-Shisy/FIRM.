import { assertMoney, convertMoney, resolveMoneyUnit, type MoneyUnit } from "./money";
// User-entered budgets are already native; only default legacy schedule values convert.
export function nativeActivityFee(value: number | undefined, legacyDefault: number, mode?: MoneyUnit) {
  if (resolveMoneyUnit(mode) !== "JPY") return value ?? legacyDefault;
  const amount = value ?? convertMoney(legacyDefault, "legacy-man", "JPY");
  if (assertMoney(amount) < 0) throw Error("活動予算が不正です");
  return amount;
}
export function recruitmentFee(mode: number, unit?: MoneyUnit) {
  return nativeActivityFee(undefined, mode === 2 ? 4 : 2, unit);
}
export function advertisingFee(budget?: number, unit?: MoneyUnit) {
  return nativeActivityFee(budget, 5, unit);
}
