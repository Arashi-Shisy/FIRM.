import { ItemOptions } from "../components/ItemSelect";
import { money } from "../components/ui";
import { roles, type Game, type Role, type Task } from "../engine";
import { isTrade } from "../engine/types";
import { lines } from "../engine/portfolio";
import type { PlanningScenario, PlanningUnit } from "../engine/planningRoom";

export const uuid = () => crypto.randomUUID();
export const nfmt = (n: number | undefined) =>
  n == null ? "—" : Math.round(n).toLocaleString("ja-JP");
export const cash = (n: number | undefined) =>
  n == null ? "—" : money(Math.round(n));
export const roleOptions = roles.map((name, role) => (
  <option key={role} value={role}>
    {name}
  </option>
));
export const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, Math.floor(n)));
export type Mutate = (edit: (p: PlanningScenario) => void) => void;

export function NumberField({
  label,
  value,
  min = 0,
  max = 999,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(clamp(+e.target.value, min, max))}
      />
    </label>
  );
}
export function ItemField({
  g,
  label,
  value,
  allow = () => true,
  onChange,
}: {
  g: Game;
  label: string;
  value: number;
  allow?: (id: number) => boolean;
  onChange: (id: number) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      >
        {value < 0 && <option value={-1}>選択してください</option>}
        <ItemOptions
          items={g.items}
          options={g.items.map((p, id) =>
            p && (allow(id) || id === value) ? p.name : null,
          )}
        />
      </select>
    </label>
  );
}
export function unitTask(g: Game, role: Role, item?: number): Task | null {
  const valid = (id: number) => {
    const p = g.items[id];
    return !!p && (role === 1 ? p.mat || p.own : !p.mat);
  };
  const id =
    item != null && valid(item) ? item : g.items.findIndex((_, i) => valid(i));
  if (role === 0 && id >= 0)
    return {
      role,
      item: id,
      label: g.items[id].name,
      name: "新製品案",
      effort: 1,
      focus: 0,
    };
  if (role === 1 && id >= 0)
    return { role, item: id, label: g.items[id].name, target: 10, stock: 20 };
  if (role === 3 && id >= 0)
    return { role, name: "店舗案", label: "店舗案", list: [id], rate: 105 };
  if (role === 4) return { role, label: "採用構想" };
  if (role === 5)
    return { role, mode: 1, label: "企業広告案", budget: 3, duration: 6 };
  return null;
}
export function newUnit(
  g: Game,
  p: PlanningScenario,
  role: Role,
  item?: number,
): PlanningUnit {
  const u: PlanningUnit = {
    key: uuid(),
    name:
      roles[role] + "案 " + (p.units.filter((x) => x.role === role).length + 1),
    role,
    staff: [],
    task: unitTask(g, role, item),
    facilityLine: role === 1 || role === 3 ? "small" : undefined,
  };
  if (role === 2 || role === 6) {
    const id =
      item != null && (role !== 6 || !g.items[item].own)
        ? item
        : g.items.findIndex((x) => x && !x.own);
    if (id >= 0) u.unconfirmedTrade = [{ item: id, count: 10 }];
  }
  return u;
}
export function references(u: PlanningUnit, item: number) {
  return (
    (u.task &&
      (isTrade(u.task)
        ? lines(u.task).some((t) => t.item === item)
        : u.task.role === 3
          ? u.task.list.includes(item)
          : u.task.item === item)) ||
    (u.unconfirmedTrade ?? []).some((t) => t.item === item)
  );
}
