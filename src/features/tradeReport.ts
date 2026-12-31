import { lines } from "../engine/portfolio";
import type { Trade, Unit } from "../engine/types";

// The real unit owns all records. Never attribute the head's status or shared
// management points to another portfolio line.
export function tradeLineReport(u: Unit, task: Trade) {
  const head = u.task;
  const tasks = lines(head);
  const records = (u.trades ?? []).filter(
    (r) => (r.item ?? head?.item) === task.item,
  );
  const qty = records.reduce((n, r) => n + r.count, 0);
  const amount = records.reduce((n, r) => n + r.amount, 0);
  const points =
    u.usage?.[task.item] ?? (tasks.length === 1 ? (u.managed ?? 0) : 0);
  const contract = records
    .filter((r) => r.contract)
    .reduce((n, r) => n + r.count, 0);
  const spot = qty - contract;
  const reasons = [
    ...new Set(records.flatMap((r) => (r.reason ? [r.reason] : []))),
  ];
  const issue =
    records.some((r) => r.contract && r.reason) ||
    (qty < task.count && !!records.filter((r) => !r.contract).at(-1)?.reason);
  const status = records.length
    ? (task.buy ? "仕入 " : "法人向け卸売 ") + qty + "個 / " + amount + "万円"
    : task.item === head?.item
      ? (u.status ?? "前週取引記録なし")
      : "前週取引記録なし";
  return {
    records,
    qty,
    amount,
    points,
    contract,
    spot,
    reasons,
    issue,
    status,
  };
}

// A counterparty may appear in both contract and spot records, including several
// partial fills. Display each company once, keeping unexecuted plans distinct.
export function tradeCounterparties(u: Unit, task: Trade) {
  const rows = new Map<
    number,
    {
      company: number;
      label: string;
      recorded: boolean;
      qty: number;
      amount: number;
      contractQty: number;
      contractAmount: number;
      spotQty: number;
      spotAmount: number;
      reasons: string[];
    }
  >();
  const entry = (company: number, label = "前週のみ") => {
    let row = rows.get(company);
    if (!row) {
      row = {
        company,
        label,
        recorded: false,
        qty: 0,
        amount: 0,
        contractQty: 0,
        contractAmount: 0,
        spotQty: 0,
        spotAmount: 0,
        reasons: [],
      };
      rows.set(company, row);
    }
    return row;
  };
  entry(task.company, "主力");
  task.backups?.forEach((id, i) => entry(id, "補完" + (i + 1)));
  for (const record of tradeLineReport(u, task).records) {
    const row = entry(record.company);
    row.recorded = true;
    row.qty += record.count;
    row.amount += record.amount;
    if (record.contract) {
      row.contractQty += record.count;
      row.contractAmount += record.amount;
    } else {
      row.spotQty += record.count;
      row.spotAmount += record.amount;
    }
    if (record.reason && !row.reasons.includes(record.reason))
      row.reasons.push(record.reason);
  }
  return [...rows.values()];
}
