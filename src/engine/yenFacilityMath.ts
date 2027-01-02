import { assertMoney, mulDivMoney, subtractMoney } from "./money";

// One physical asset, independent of the representation (individual or cohort).
export function yenFacilityDepreciation(value: number, remaining: number, cost?: number, life?: number) {
  if (assertMoney(value) < 0 || !Number.isSafeInteger(remaining) || remaining < 0 ||
      (!remaining && value !== 0) || ((cost === undefined) !== (life === undefined)))
    throw Error("円設備の簿価または耐用週が不正です");
  if (cost !== undefined && (assertMoney(cost) < value || !Number.isSafeInteger(life) || life! <= 0 || remaining > life!))
    throw Error("円設備の取得額または耐用週が不正です");
  if (!remaining) return 0;
  const charge = cost !== undefined && life !== 260
    ? subtractMoney(value, mulDivMoney(cost, remaining - 1, life!, "round"))
    : mulDivMoney(value, 1, remaining, "round");
  if (charge < 0 || charge > value) throw Error("円設備の償却額が不正です");
  return charge;
}
