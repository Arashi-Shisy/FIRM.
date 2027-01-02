import { A, type Book, type Period, type Statement } from "./accounting";
import { yenEarnings } from "./yenClosing";
import { assertMoney, sumMoney, subtractMoney } from "./money";

export const yenAssets = (v: number[]) =>
  sumMoney([v[A.Cash], v[A.Receivable], v[A.Inventory], v[A.Plant], v[A.Securities]]);
export const yenEquity = (v: number[]) =>
  sumMoney([-v[A.Capital], -v[A.Retained], -v[A.Treasury]]);
export const yenLiabilities = (v: number[]) =>
  sumMoney([-v[A.Payable], -v[A.Loan], -v[A.Unpaid]]);
function checkBalance(row: number[]) {
  if (row.length !== A.Count || sumMoney(row) !== 0) throw Error("貸借残高の不一致");
}
function checkHistory(rows: number[][], span: 1 | 13) {
  let last: number | undefined, period: number | undefined;
  for (const r of rows) {
    const first = r[A.Count], end = r[A.Count+1];
    if (r.length !== A.Count + 2 || !Number.isSafeInteger(first) ||
        !Number.isSafeInteger(end) || first > end || (last !== undefined && first <= last) ||
        Math.floor((first-1)/span) !== Math.floor((end-1)/span) ||
        (period !== undefined && Math.floor((first-1)/span) <= period))
      throw Error("財務諸表の期間履歴が不正です");
    checkBalance(r.slice(0, A.Count));
    last = end;
    period = Math.floor((first-1)/span);
  }
}
function validate(b: Book, span: Period) {
  if (b.moneyUnit !== "JPY" || ![1,13,52].includes(span))
    throw Error("円財務諸表の条件が不正です");
  checkBalance(b.balance);checkBalance(b.delta);
  checkHistory(b.weeks, 1);checkHistory(b.quarters, 13);
  // Recent overlapping source rows must agree when the actual week sequence
  // covers every date in that quarter. Older partial archives remain unlabeled.
  const latestWeek = b.weeks.at(-1)?.[A.Count+1];
  const latestQuarter = b.quarters.at(-1)?.[A.Count+1];
  if (latestWeek !== latestQuarter && latestWeek !== undefined)
    throw Error("週次と四半期の最終週が一致しません");
  for (const q of b.quarters) {
    const first = q[A.Count], end = q[A.Count+1];
    const weeks = b.weeks.filter((w) => w[A.Count] >= first && w[A.Count] <= end);
    if (b.weeks.length && b.weeks[0][A.Count] <= first && latestWeek! >= end)
      for (let a=0;a<A.Count;a++)
        if (sumMoney(weeks.map((w)=>w[a])) !== q[a])
          throw Error("週次と四半期の実績が一致しません");
  }
}
function rowsOf(b: Book, span: Period, current?: number) {
  const groups = new Map<number, number[][]>();
  const base = span === 1 ? b.weeks : b.quarters;
  for (const r of base) {
    const key = Math.floor((r[A.Count]-1)/span);
    const rows = groups.get(key) ?? [];
    if (!groups.has(key)) groups.set(key, rows);
    rows.push(r);
  }
  if (current !== undefined && b.delta.some(Boolean)) {
    const key = Math.floor((current-1)/span), rows = groups.get(key) ?? [];
    if (!groups.has(key)) groups.set(key, rows);
    rows.push([...b.delta,current,current]);
  }
  return [...groups.values()].map(rows => [
    ...Array.from({length:A.Count},(_,a)=>sumMoney(rows.map(r=>r[a]))),
    rows[0][A.Count], rows.at(-1)![A.Count+1],
  ]);
}
function completeness(b: Book, first: number, last: number, span: Period, current?: number) {
  const firstKnown = b.weeks[0]?.[A.Count], lastKnown = b.weeks.at(-1)?.[A.Count];
  const provisional = current !== undefined && current >= first && current <= last && b.delta.some(Boolean);
  const observedWeeks = firstKnown !== undefined && lastKnown !== undefined &&
      first >= firstKnown && (last <= lastKnown || (provisional && last === current))
    ? b.weeks.filter(w=>w[A.Count]>=first && w[A.Count]<=last).length : undefined;
  const complete = !provisional && observedWeeks === span && last-first+1===span &&
    (first-1)%span === 0;
  return { complete, ...(observedWeeks === undefined ? {} : {observedWeeks}), ...(provisional ? { provisional: true } : {}) };
}

export function yenStatements(b: Book, span: Period, current?: number): Statement[] {
  validate(b,span);
  if (current !== undefined && (!Number.isSafeInteger(current) ||
      (b.quarters.length && current <= b.quarters.at(-1)![A.Count+1])))
    throw Error("未決算週の指定が不正です");
  if (current === undefined && b.delta.some(Boolean)) throw Error("未決算の週を指定してください");
  const rows = rowsOf(b,span,current);
  const balance = b.balance.slice();
  if (current !== undefined)
    balance[A.Retained] = sumMoney([balance[A.Retained],b.delta[A.Dividend],-yenEarnings(b.delta).net]);
  balance.fill(0,A.Sales,A.Securities);
  balance[A.Gain] = balance[A.Income] = balance[A.Disposal] = 0;
  checkBalance(balance);
  return rows.reverse().map(d=>{
    const first=d[A.Count],last=d[A.Count+1],end=balance.slice(),pl=yenEarnings(d);
    for(let i=0;i<A.Sales;i++)balance[i]=subtractMoney(balance[i],d[i]);
    balance[A.Securities]=subtractMoney(balance[A.Securities],d[A.Securities]);
    balance[A.Treasury]=subtractMoney(balance[A.Treasury],d[A.Treasury]);
    balance[A.Retained]=sumMoney([balance[A.Retained],pl.net,-d[A.Dividend]]);
    const start=balance.slice();
    checkBalance(start);checkBalance(end);
    const operatingCF=sumMoney([pl.net,d[A.Gain],d[A.Disposal],d[A.Income],d[A.Depreciation],
      -d[A.Receivable],-d[A.Inventory],-d[A.Payable],-d[A.Unpaid]]);
    const investingCF=sumMoney([-d[A.Plant],-d[A.Depreciation],-d[A.Securities],-d[A.Gain],-d[A.Disposal],-d[A.Income]]);
    const financingCF=sumMoney([-d[A.Loan],-d[A.Capital],-d[A.Dividend],-d[A.Treasury],-d[A.Retained]]);
    if(sumMoney([start[A.Cash],operatingCF,investingCF,financingCF])!==end[A.Cash])
      throw Error("現金残高の不一致");
    if(start[A.Inventory]<0||end[A.Inventory]<0||start[A.Plant]<0||end[A.Plant]<0)
      throw Error("財務諸表の資産残高が負数です");
    return {moneyUnit:"JPY" as const,first,last,start,end,d,...pl,operatingCF,investingCF,financingCF,
      ...completeness(b,first,last,span,current)};
  });
}
export function yenClosedStatements(b:Book, span:Period) {
  validate(b,span);
  if(!b.delta.some(Boolean)) return yenStatements(b,span);
  return yenStatements({...b,balance:b.balance.map((v,i)=>subtractMoney(v,b.delta[i])),delta:Array(A.Count).fill(0)},span);
}
