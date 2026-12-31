import { isTrade, type Unit, type Task, type Trade } from "./types";

// A legacy task is already a one-line portfolio. Only the head owns the tail.
export function lines(t?: Task | null): Trade[] {
  if (!isTrade(t)) return [];
  return [t, ...(t.more ?? [])];
}
export function pack(rows: Trade[]) {
  if (!rows.length) return null;
  const [head, ...tail] = rows.map(({ more: _, ...row }) => row);
  return tail.length ? { ...head, more: tail } : head;
}

// Transient item views. Keep real team indices stable for leadership and payroll.
const owners = new WeakMap<Unit, Unit>();
export const ownerOf = (u: Unit) => owners.get(u) ?? u;
export function tradeViews(units: Unit[]) {
  let result = units;
  for (const u of units) {
    const t = u.task ?? u.vacancy;
    if (!isTrade(t) || !t.more?.length) continue;
    if (result === units) result = units.slice();
    for (const row of t.more) {
      const view: Unit = {
        role: u.role,
        name: u.name,
        ids: u.ids,
        ...(u.task ? { task: row } : { vacancy: row }),
      };
      owners.set(view, u);
      result.push(view);
    }
  }
  return result;
}
