// Monetary values are signed safe integers in the world's native currency.
// This is a pure kernel only: no save, ledger, world or UI activates JPY here.
export type MoneyUnit = "legacy-man" | "JPY";
export type MoneyRounding = "floor" | "ceil" | "round";
export type MoneyDisplayUnit = "円" | "万円" | "億円" | "兆円";
export const MAX_MONEY = Number.MAX_SAFE_INTEGER;
const MAX_TEXT = String(MAX_MONEY);
const powers = { 円: 0, 万円: 4, 億円: 8, 兆円: 12 } as const;

// Only absence denotes the existing legacy format. An unknown marker must not
// silently reinterpret an amount or an existing save.
export function resolveMoneyUnit(marker?: unknown): MoneyUnit {
  if (marker === undefined || marker === "legacy-man") return "legacy-man";
  if (marker === "JPY") return marker;
  throw Error("金額単位が不明です");
}

export function assertMoney(value: number): number {
  if (!Number.isSafeInteger(value)) throw Error("金額が安全な整数範囲外です");
  return value === 0 ? 0 : value;
}

export function addMoney(a: number, b: number): number {
  return assertMoney(assertMoney(a) + assertMoney(b));
}

// Exact signed sum. Use BigInt only for an unsafe intermediate; the returned
// total still must be a representable integer, and no BigInt is persisted.
export function sumMoney(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    const next = total + assertMoney(v);
    if (!Number.isSafeInteger(next))
      return assertMoney(Number(values.reduce((n, value) => n + BigInt(assertMoney(value)), 0n)));
    total = next;
  }
  return assertMoney(total);
}

export function subtractMoney(a: number, b: number): number {
  return assertMoney(assertMoney(a) - assertMoney(b));
}

export function multiplyMoney(a: number, factor: number): number {
  return assertMoney(assertMoney(a) * assertMoney(factor));
}

// Quantity is a count, not a monetary value: never convert it between units.
export function transactionAmount(unitPrice: number, quantity: number): number {
  if (assertMoney(unitPrice) < 0 || !Number.isSafeInteger(quantity) || quantity < 0)
    throw Error("取引単価または数量が不正です");
  return multiplyMoney(unitPrice, quantity);
}

function roundingMode(mode: MoneyRounding) {
  if (mode !== "floor" && mode !== "ceil" && mode !== "round")
    throw Error("端数処理が不正です");
}

// All arguments here are nonnegative safe integers; divisor is positive.
// Remainder-before-division avoids rounding a nearly integral quotient upward.
// If the intermediate product is unsafe, BigInt is local and never returned
// or persisted. The final quotient and remainder still have to be safe numbers.
function positiveDivRem(a: number, b: number, divisor: number) {
  const product = a * b;
  if (Number.isSafeInteger(product)) {
    const remainder = product % divisor;
    return { quotient: (product - remainder) / divisor, remainder };
  }
  const exact = BigInt(a) * BigInt(b), d = BigInt(divisor);
  return {
    quotient: assertMoney(Number(exact / d)),
    remainder: assertMoney(Number(exact % d)),
  };
}

// Math.round semantics: exactly half is toward positive infinity, including
// negative operands. Floor/ceil are mathematical, not truncation toward zero.
export function mulDivMoney(
  a: number,
  b: number,
  divisor: number,
  mode: MoneyRounding,
): number {
  assertMoney(a);
  assertMoney(b);
  assertMoney(divisor);
  roundingMode(mode);
  if (!divisor) throw Error("金額の除数が0です");
  if (!a || !b) return 0;
  const negative = ((a < 0) !== (b < 0)) !== (divisor < 0);
  const d = Math.abs(divisor);
  const { quotient, remainder } = positiveDivRem(Math.abs(a), Math.abs(b), d);
  const increase =
    remainder !== 0 &&
    (mode === "floor"
      ? negative
      : mode === "ceil"
        ? !negative
        : negative
          ? remainder > d - remainder
          : remainder >= d - remainder);
  const absolute = addMoney(quotient, increase ? 1 : 0);
  return assertMoney(negative ? -absolute : absolute);
}

// Exact proportional division with deterministic largest remainder; ties use
// input order. Only integer nonnegative weights are accepted; callers with
// fractional workloads must explicitly choose a bounded weight precision.
export function allocateMoney(amount: number, weights: readonly number[]): number[] {
  assertMoney(amount);
  let divisor = 0;
  for (const weight of weights) {
    if (!Number.isSafeInteger(weight) || weight < 0) throw Error("配賦基準が不正です");
    divisor = addMoney(divisor, weight);
  }
  if (!amount) return weights.map(() => 0);
  if (!divisor) throw Error("配賦基準がありません");
  const absolute = Math.abs(amount);
  const pieces = weights.map((weight, index) => ({
    index,
    ...positiveDivRem(absolute, weight, divisor),
  }));
  let remaining = absolute;
  for (const part of pieces) remaining = subtractMoney(remaining, part.quotient);
  const ranked = [...pieces].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const part of ranked) {
    if (!remaining) break;
    if (!part.remainder) throw Error("配賦端数が不正です");
    part.quotient = addMoney(part.quotient, 1);
    remaining--;
  }
  if (remaining) throw Error("配賦金額が不一致です");
  return pieces.map((part) => assertMoney(amount < 0 ? -part.quotient : part.quotient));
}

export function yenPerMoneyUnit(unit?: MoneyUnit): 1 | 10000 {
  return resolveMoneyUnit(unit) === "JPY" ? 1 : 10000;
}

// A storage-unit conversion is exact by default. Rounding back to legacy must
// be a deliberate policy choice, never an implicit parser or migration action.
export function convertMoney(
  value: number,
  from: MoneyUnit | undefined,
  to: MoneyUnit | undefined,
  mode?: MoneyRounding,
): number {
  assertMoney(value);
  const origin = resolveMoneyUnit(from), destination = resolveMoneyUnit(to);
  if (mode !== undefined) roundingMode(mode);
  if (origin === destination) return value === 0 ? 0 : value;
  if (origin === "legacy-man") return multiplyMoney(value, 10000);
  if (value % 10000 === 0) return assertMoney(value / 10000);
  if (mode === undefined) throw Error("万円単位で正確に表せない金額です");
  return mulDivMoney(value, 1, 10000, mode);
}

export const fromLegacyMan = (value: number, unit?: MoneyUnit) =>
  convertMoney(value, "legacy-man", unit);
export const toYen = (value: number, unit?: MoneyUnit) =>
  convertMoney(value, unit, "JPY");

function displayPower(unit: MoneyDisplayUnit) {
  if (!Object.hasOwn(powers, unit)) throw Error("表示単位が不正です");
  return powers[unit];
}

function nativeDisplay(unit?: MoneyUnit): MoneyDisplayUnit {
  return resolveMoneyUnit(unit) === "JPY" ? "円" : "万円";
}

// Decimal input is parsed as digits, not floating-point multiplication. A
// valid grouped number is accepted; invalid grouping, exponents, fractional
// native units and values outside safe range are rejected. Fullwidth ASCII
// digits/signs/punctuation normalize; no external currency symbols accepted.
export function parseMoney(
  input: string,
  unit?: MoneyUnit,
  display: MoneyDisplayUnit = nativeDisplay(unit),
): number {
  const native = displayPower(nativeDisplay(unit)), source = displayPower(display);
  if (input.length > 128) throw Error("金額の形式が不正です");
  const raw = input
    .replace(/[０-９＋－，．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .trim();
  const match = /^([+-]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw Error("金額の形式が不正です");
  const sign = match[1] === "-" ? -1 : 1, fraction = match[3] ?? "";
  let digits = (match[2].replaceAll(",", "") + fraction).replace(/^0+/, "");
  if (!digits) return 0;
  const shift = source - native - fraction.length;
  if (shift < 0) {
    const end = digits.length + shift;
    if (end <= 0 || /[^0]/.test(digits.slice(end)))
      throw Error("最小金額単位未満です");
    digits = digits.slice(0, end);
  } else {
    if (digits.length + shift > MAX_TEXT.length)
      throw Error("金額が安全な整数範囲外です");
    digits += "0".repeat(shift);
  }
  if (
    digits.length > MAX_TEXT.length ||
    (digits.length === MAX_TEXT.length && digits > MAX_TEXT)
  )
    throw Error("金額が安全な整数範囲外です");
  return assertMoney(sign * Number(digits));
}

function exactDecimal(number: number, digits: number): string {
  const divisor = 10 ** digits;
  const remainder = number % divisor;
  const whole = (number - remainder) / divisor;
  return (
    whole.toLocaleString("ja-JP") +
    (remainder
      ? "." + String(remainder).padStart(digits, "0").replace(/0+$/, "")
      : "")
  );
}

// Format without changing the stored amount. No rounding of exact yen: e.g.
// 1 yen = 0.0001万円, even when the chosen display is 万円. Legacy saves keep
// their native display by default; a huge legacy amount can still be rendered
// exactly in yen using a temporary BigInt, even when a JPY migration would fail.
export function formatMoneyAmount(
  value: number,
  unit?: MoneyUnit,
  display: MoneyDisplayUnit | "auto" = nativeDisplay(unit),
): string {
  assertMoney(value);
  const source = displayPower(nativeDisplay(unit)), absolute = Math.abs(value);
  const requested =
    display === "auto"
      ? (["兆円", "億円", "万円", "円"] as const).find(
          (item) => absolute >= 10 ** (displayPower(item) - source),
        ) ?? nativeDisplay(unit)
      : display;
  const target = displayPower(requested), shift = source - target;
  let formatted: string;
  if (shift <= 0) formatted = exactDecimal(absolute, -shift);
  else {
    const scale = 10 ** shift, scaled = absolute * scale;
    formatted = Number.isSafeInteger(scaled)
      ? scaled.toLocaleString("ja-JP")
      : (BigInt(absolute) * BigInt(scale)).toLocaleString("ja-JP");
  }
  return (value < 0 ? "-" : "") + formatted + " " + requested;
}

// Until every native-yen subsystem is connected, reject before any world mutation.
export function requirePlayableMoneyWorld(world: { moneyUnit?: unknown; book?: { moneyUnit?: unknown } }) {
  const unit = resolveMoneyUnit(world.moneyUnit);
  if (world.book && resolveMoneyUnit(world.book.moneyUnit) !== unit)
    throw Error("世界と帳簿の金額単位が不一致です");
  if (unit === "JPY") throw Error("円会計のゲーム実行はまだ未接続です");
}
