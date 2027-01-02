import { A, post, settle, facilityDepreciation, type Book } from "./accounting";
import { addMoney, subtractMoney, assertMoney, mulDivMoney, sumMoney } from "./money";
import { depreciateFacilityCohorts } from "./facilityCohorts";
import { yenEquipmentSummary } from "./yenEquipment";
import { closeEquipmentCash } from "./equipmentCash";
import { closeSegments } from "./companySegments";

export function yenEarnings(v: number[]) {
  const sales = assertMoney(-v[A.Sales]), gross = subtractMoney(sales, v[A.Cost]);
  const operating = sumMoney([gross, ...[A.Wages, A.Research, A.Ads, A.Depreciation, A.Admin, A.Loss]
    .map((a) => -assertMoney(v[a]))]);
  const ordinary = sumMoney([operating, ...[A.Interest, A.Gain, A.Income, A.Disposal]
    .map((a) => -assertMoney(v[a]))]);
  return { sales, gross, operating, ordinary, net: subtractMoney(ordinary, v[A.Tax]) };
}
function validWeek(b: Book, week: number, limit: number) {
  if (b.moneyUnit !== "JPY" || b.closed || !Number.isSafeInteger(week) ||
      !Number.isSafeInteger(limit) || limit < 1)
    throw Error("円会計の決算週または帳簿が不正です");
  for (const rows of [b.weeks, b.quarters]) {
    const last = rows.at(-1);
    if (!last) continue;
    if (last.length !== A.Count + 2 || !Number.isSafeInteger(last[A.Count]) ||
        !Number.isSafeInteger(last[A.Count+1]) || last[A.Count] > last[A.Count+1] ||
        last[A.Count+1] >= week)
      throw Error("決算済みの週または履歴が不正です");
    checkRow(last.slice(0, A.Count));
  }
}
function checkRow(row: number[]) {
  if (row.length !== A.Count || row.reduce((n, v) => n + BigInt(assertMoney(v)), 0n) !== 0n)
    throw Error("貸借残高の不一致");
}
function draftOf(b: Book) {
  checkRow(b.balance);checkRow(b.delta);yenEquipmentSummary(b);
  // Only mutable financial rows, newest history row and bounded observers
  // are copied; stock, older closed rows and untouched specs are shared.
  const copyRows = (rows: number[][]) =>
    rows.length ? [...rows.slice(0, -1), rows.at(-1)!.slice()] : [];
  return {
    ...b, balance: b.balance.slice(), delta: b.delta.slice(),
    weeks: copyRows(b.weeks), quarters: copyRows(b.quarters),
    equipment: b.equipment.map(([v, remaining, spec]) =>
      spec === undefined ? [v, remaining] : [v, remaining, spec]) as Book["equipment"],
    equipmentCash: b.equipmentCash === undefined ? undefined : structuredClone(b.equipmentCash),
    segments: b.segments === undefined ? undefined : structuredClone(b.segments),
  };
}
function append(rows: number[][], d: number[], week: number, span: number, limit: number) {
  const last = rows.at(-1);
  if (!last || Math.floor((last[A.Count] - 1) / span) !== Math.floor((week - 1) / span)) {
    rows.push([...d, week, week]);
    if (rows.length > limit) rows.shift();
  } else {
    for (let i = 0; i < A.Count; i++) last[i] = addMoney(last[i], d[i]);
    last[A.Count + 1] = week;
    checkRow(last.slice(0, A.Count));
  }
}
function finish(b: Book, week: number, weeklyLimit: number) {
  if (b.balance[A.Cash] < 0) {
    post(b, A.Cash, A.Unpaid, -b.balance[A.Cash]);
    b.failed ??= week;
  }
  const result = yenEarnings(b.delta);
  append(b.weeks, b.delta, week, 1, weeklyLimit);
  append(b.quarters, b.delta, week, 13, Infinity);
  b.balance[A.Retained] = addMoney(b.balance[A.Retained], subtractMoney(b.delta[A.Dividend], result.net));
  b.balance.fill(0, A.Sales, A.Securities);
  b.balance[A.Gain] = b.balance[A.Income] = b.balance[A.Disposal] = 0;
  b.delta = Array(A.Count).fill(0);
  checkRow(b.balance);
  if (b.balance[A.Inventory] < 0) throw Error("在庫元帳が負数です");
  yenEquipmentSummary(b);
  return result;
}
function commit(b: Book, d: Book) {
  b.balance = d.balance; b.delta = d.delta;
  b.weeks = d.weeks; b.quarters = d.quarters;
  b.equipment = d.equipment;
  if (d.facilityCohorts !== undefined) b.facilityCohorts = d.facilityCohorts;
  if (d.equipmentCash !== undefined) b.equipmentCash = d.equipmentCash;
  if (d.segments !== undefined) b.segments = d.segments;
  if (d.failed !== undefined) b.failed = d.failed;
}

export function closeYenBook(b: Book, week: number, weeklyLimit = 104) {
  validWeek(b, week, weeklyLimit);
  if (b.failed != null) throw Error("倒産済みの決算は整理決算を使用してください");
  const d = draftOf(b);
  let depreciation = 0;
  for (const lot of d.equipment) {
    if (!lot[1]) continue;
    const charge = facilityDepreciation(lot, "JPY");
    depreciation = addMoney(depreciation, charge);
    lot[0] = subtractMoney(lot[0], charge);
    lot[1]--;
  }
  d.equipment = d.equipment.filter((x) => x[1] > 0 || !!x[2]);
  if (d.facilityCohorts !== undefined) {
    const result = depreciateFacilityCohorts(d.facilityCohorts, "JPY");
    depreciation = addMoney(depreciation, result.depreciation);
    d.facilityCohorts = result.cohorts;
  }
  post(d, A.Depreciation, A.Plant, depreciation);
  const ordinary = yenEarnings(d.delta).ordinary;
  post(d, A.Tax, A.Cash, ordinary > 0 ? mulDivMoney(ordinary, 1, 5, "floor") : 0);
  closeEquipmentCash(d, week);
  const result = finish(d, week, weeklyLimit);
  closeSegments(d, week, result.sales);
  commit(b, d);
  return result;
}

export function windDownYenBook(b: Book, week: number, weeklyLimit = 104) {
  // Same legal close boundary as legacy: no new operation, no further weekly
  // depreciation/tax; settle already incurred credit and later receipts only.
  if (b.failed == null || b.failed >= week ||
      !(b.balance[A.Receivable] || b.balance[A.Payable] || b.delta.some(Boolean))) return;
  validWeek(b, week, weeklyLimit);
  const d = draftOf(b);
  settle(d);
  finish(d, week, weeklyLimit);
  commit(b, d);
}
