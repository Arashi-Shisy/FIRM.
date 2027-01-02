import { addMoney } from "./money";
import type { YenObservationPatch } from "./yenTradeObservations";
import type { Game, Unit } from "./types";
import { A, earnings } from "./accounting";
import { ownerOf } from "./portfolio";
import { productionPlan } from "./planning";
import { activitySpending } from "./activitySpending";

export interface ProductionGoal {
  item: number;
  quantity: number;
  stock?: number;
}
export interface OrgPlan {
  people?: number;
  budget?: number; // Weekly payroll + funded development, publicity and recruitment plan.
  revenue?: number;
  production?: ProductionGoal[];
}
export interface OrgActual {
  week: number;
  people: number;
  wages: number;
  activity: number;
  sales: number;
  cost: number;
  purchases: number;
  production: Record<number, number>;
  sold: Record<number, number>;
}
export interface OrgWeek {
  week: number;
  company: OrgActual;
  allocated: OrgActual;
  unallocated: OrgActual;
  operating: number;
}

export function orgUnits(g: Game, index: number): number[] {
  const group = g.economy.groups[index];
  if (!group) return [];
  return [
    ...new Set(
      group.division
        ? group.children.flatMap((i) =>
            g.economy.groups[i]?.division === false ? orgUnits(g, i) : [],
          )
        : group.children.filter((i) => !!g.units[i]),
    ),
  ];
}
function orgManagers(g: Game, index: number): number[] {
  const group = g.economy.groups[index];
  if (!group) return [];
  return [
    ...new Set([
      ...(group.manager == null ? [] : [group.manager]),
      ...(group.division
        ? group.children.flatMap((i) =>
            g.economy.groups[i]?.division === false ? orgManagers(g, i) : [],
          )
        : []),
    ]),
  ];
}
export function orgPeople(g: Game, index: number) {
  return [
    ...new Set([
      ...orgManagers(g, index),
      ...orgUnits(g, index).flatMap((i) => g.units[i].ids),
    ]),
  ];
}
export function orgProducts(g: Game, index: number) {
  return [
    ...new Set(
      orgUnits(g, index).flatMap((i) => {
        const t = g.units[i].task ?? g.units[i].vacancy;
        return t?.role === 1 ? [t.item] : [];
      }),
    ),
  ]
    .filter((i) => g.items[i] && g.items[i].life?.salesEnd == null)
    .sort((a, b) => g.items[a].name.localeCompare(g.items[b].name, "ja"));
}
export function orgForecast(g: Game, index: number) {
  const ids = orgUnits(g, index),
    people = orgPeople(g, index).filter((i) => g.people[i]?.hired);
  const wages = people.reduce((s, i) => s + g.people[i].salary, 0);
  const a = activitySpending(g, undefined, new Set(ids));
  return {
    people: people.length,
    wages,
    activity: a.research + a.advertising + a.recruiting,
  };
}
export const contribution = (a: OrgActual) =>
  a.sales - a.cost - a.wages - a.activity;
function blank(week: number): OrgActual {
  return {
    week,
    people: 0,
    wages: 0,
    activity: 0,
    sales: 0,
    cost: 0,
    purchases: 0,
    production: {},
    sold: {},
  };
}
function plus(a: OrgActual, b: OrgActual) {
  for (const k of ["activity", "sales", "cost", "purchases"] as const)
    a[k] += b[k];
  for (const k of ["production", "sold"] as const)
    for (const [id, n] of Object.entries(b[k]))
      a[k][+id] = (a[k][+id] ?? 0) + n;
}
// Transient observations; no additional random draws, ledger writes or simulated capacity.
// Only a company with an actual management hierarchy takes the snapshots.
const trackers = new WeakMap<
  Game,
  { week: number; staff: Set<number>; units: Map<Unit, OrgActual> }
>();
export function beginOrgWeek(g: Game, week: number, employees: number[]) {
  if (g.economy.groups.length)
    trackers.set(g, { week, staff: new Set(employees), units: new Map() });
}
function record(g: Game, u?: Unit) {
  const t = trackers.get(g);
  if (!t || !u) return;
  const unit = ownerOf(u);
  let a = t.units.get(unit);
  if (!a) {
    a = blank(t.week);
    t.units.set(unit, a);
  }
  return a;
}
export function recordOrgSale(
  g: Game,
  u: Unit | undefined,
  item: number,
  qty: number,
  amount: number,
  cost: number,
) {
  const a = record(g, u);
  if (!a || !qty) return;
  a.sales += amount;
  a.cost += cost;
  a.sold[item] = (a.sold[item] ?? 0) + qty;
}
export function recordOrgPurchase(
  g: Game,
  u: Unit | undefined,
  amount: number,
) {
  const a = record(g, u);
  if (a) a.purchases += amount;
}
// Do not call record() during preflight: it would insert a new tracker row.
export function prepareOrgYenTrade(
  g: Game,
  u: Unit | undefined,
  entry: { sku: number; quantity: number; amount: number; cost: number } | { purchase: number },
): YenObservationPatch | undefined {
  if (g.moneyUnit !== "JPY" || g.book?.moneyUnit !== "JPY") throw Error("円会計の組織観測ではありません");
  const t = trackers.get(g);
  if (!t || !u) return;
  if (t.week !== g.week) throw Error("組織の観測週が不一致です");
  const unit = ownerOf(u);
  if (!g.units.includes(unit)) throw Error("組織の取引ユニット所属が不一致です");
  const prior = t.units.get(unit);
  const row = prior ?? blank(t.week);
  const before = [row.sales, row.cost, row.purchases,
    "sku" in entry ? row.sold[entry.sku] : undefined];
  const sales = "sku" in entry ? addMoney(row.sales, entry.amount) : row.sales;
  const cost = "sku" in entry ? addMoney(row.cost, entry.cost) : row.cost;
  const purchases = "purchase" in entry ? addMoney(row.purchases, entry.purchase) : row.purchases;
  const n = "sku" in entry ? addMoney(row.sold[entry.sku] ?? 0, entry.quantity) : undefined;
  return {
    check() {
      if (trackers.get(g) !== t || t.units.get(unit) !== prior ||
          g.week !== t.week || !g.units.includes(unit) ||
          row.sales !== before[0] || row.cost !== before[1] || row.purchases !== before[2] ||
          ("sku" in entry && row.sold[entry.sku] !== before[3]))
        throw Error("組織の取引観測計画が古くなりました");
    },
    apply() {
      row.sales = sales; row.cost = cost; row.purchases = purchases;
      if ("sku" in entry) row.sold[entry.sku] = n!;
      if (!prior) t.units.set(unit, row);
    },
  };
}
// Production uses one work event; the later live execute path must not
// also count the same made delta via observeOrgOperation.
export function prepareOrgYenProduction(
  g: Game, u: Unit | undefined, sku: number, quantity: number,
): YenObservationPatch | undefined {
  if (g.moneyUnit !== "JPY" || g.book?.moneyUnit !== "JPY") throw Error("円会計の組織観測ではありません");
  const t = trackers.get(g);
  if (!t || !u) return;
  const unit = ownerOf(u);
  if (t.week !== g.week || !g.units.includes(unit)) throw Error("組織の生産観測所属が不一致です");
  const prior = t.units.get(unit), row = prior ?? blank(t.week);
  const before = row.production[sku], made = addMoney(before ?? 0, quantity);
  return {
    check() {
      if (trackers.get(g) !== t || t.units.get(unit) !== prior ||
          t.week !== g.week || !g.units.includes(unit) || row.production[sku] !== before)
        throw Error("組織の生産観測計画が古くなりました");
    },
    apply() {
      row.production[sku] = made;
      if (!prior) t.units.set(unit, row);
    },
  };
}
export function observeOrgOperation<T>(
  g: Game,
  u: Unit,
  operation: () => T,
): T {
  if (!trackers.has(g)) return operation();
  const t = u.task,
    b = g.book!,
    item = t?.role === 1 ? t.item : undefined;
  const made = item == null ? 0 : (g.items[item]?.weekly?.made ?? 0);
  const costs = () => b.delta[A.Research] + b.delta[A.Ads] + b.delta[A.Admin];
  const before = costs(),
    result = operation(),
    a = record(g, u)!;
  if (item != null) {
    const n = (g.items[item]?.weekly?.made ?? 0) - made;
    if (n > 0) a.production[item] = (a.production[item] ?? 0) + n;
  }
  a.activity += Math.max(0, costs() - before);
  return result;
}
export function finishOrgWeek(g: Game, row: number[], week: number) {
  const t = trackers.get(g);
  if (!t) return;
  const collect = (ids: number[], people: number[]) => {
    const a = blank(week),
      staff = [...new Set(people)].filter((i) => t.staff.has(i));
    a.people = staff.length;
    a.wages = staff.reduce((s, i) => s + g.people[i].salary, 0);
    for (const i of new Set(ids)) {
      const u = t.units.get(g.units[i]);
      if (u) plus(a, u);
    }
    return a;
  };
  const groups = g.economy.groups;
  for (const [i, a] of groups.entries())
    a.actual = collect(orgUnits(g, i), orgPeople(g, i));
  const all = collect(
    g.units.map((_, i) => i),
    [...t.staff],
  );
  // The ledger is authoritative; any unattributed revenue/cost belongs to HQ.
  all.sales = -row[A.Sales] || 0;
  all.cost = row[A.Cost];
  all.wages = row[A.Wages];
  const nested = new Set(
    groups.filter((a) => a.division).flatMap((a) => a.children),
  );
  const top = groups.flatMap((_, i) => (nested.has(i) ? [] : [i]));
  const assigned = collect(
    top.flatMap((i) => orgUnits(g, i)),
    top.flatMap((i) => orgPeople(g, i)),
  );
  const unallocated = blank(week);
  for (const k of [
    "people",
    "wages",
    "activity",
    "sales",
    "cost",
    "purchases",
  ] as const)
    unallocated[k] = all[k] - assigned[k];
  for (const k of ["production", "sold"] as const)
    for (const [id, n] of Object.entries(all[k]))
      unallocated[k][+id] = n - (assigned[k][+id] ?? 0);
  g.orgWeek = {
    week,
    company: all,
    allocated: assigned,
    unallocated,
    operating: earnings(row).operating,
  };
  trackers.delete(g);
}

function valid(n: number | undefined, max: number) {
  return n === undefined || (Number.isSafeInteger(n) && n >= 0 && n <= max);
}
export function validateOrgPlan(g: Game, index: number, plan: OrgPlan) {
  const group = g.economy.groups[index];
  if (
    !group ||
    !Number.isInteger(index) ||
    !valid(plan.people, 100000) ||
    !valid(plan.budget, 1e9) ||
    !valid(plan.revenue, 1e9)
  )
    throw Error("組織目標を確認してください");
  const goals = plan.production ?? [],
    items = new Set(orgProducts(g, index));
  if (group.division && goals.length)
    throw Error("生産目標は部署で設定してください");
  if (
    new Set(goals.map((x) => x.item)).size !== goals.length ||
    goals.some(
      (x) =>
        !items.has(x.item) ||
        !valid(x.quantity, 99999) ||
        x.quantity == null ||
        !valid(x.stock, 999),
    )
  )
    throw Error("部署の生産品目と数量を確認してください");
}
export function previewOrgAllocation(
  g: Game,
  index: number,
  goals: ProductionGoal[],
) {
  const eligible = new Set(orgUnits(g, index)),
    wanted = new Set(goals.map((x) => x.item));
  const units = g.units.map((u, i) =>
    eligible.has(i) &&
    u.ids.length &&
    u.task?.role === 1 &&
    wanted.has(u.task.item)
      ? { ...u, task: { ...u.task, target: undefined, stock: undefined } }
      : u,
  );
  const p = productionPlan({ ...g, units });
  return goals.map((goal) => {
    const rows = units.flatMap((u, i) =>
      eligible.has(i) &&
      u.ids.length &&
      u.task?.role === 1 &&
      u.task.item === goal.item
        ? [
            {
              index: i,
              capacity: Math.min(999, p.output.get(u) ?? 0),
              quantity: 0,
            },
          ]
        : [],
    );
    const cap = rows.reduce((s, r) => s + r.capacity, 0),
      total = Math.min(cap, goal.quantity);
    let left = total;
    for (const r of rows) {
      r.quantity = cap ? Math.floor((total * r.capacity) / cap) : 0;
      left -= r.quantity;
    }
    for (const r of rows)
      if (left > 0 && r.quantity < r.capacity) {
        r.quantity++;
        left--;
      }
    return {
      ...goal,
      capacity: cap,
      allocated: total,
      shortage: goal.quantity - total,
      rows,
    };
  });
}
export function setOrgPlan(
  g: Game,
  index: number,
  plan: OrgPlan,
  allocate = false,
) {
  validateOrgPlan(g, index, plan);
  const group = g.economy.groups[index];
  const preview = allocate
    ? previewOrgAllocation(g, index, plan.production ?? [])
    : [];
  g.economy.groups = g.economy.groups.slice();
  g.economy.groups[index] = { ...group, plan: structuredClone(plan) };
  for (const row of preview) {
    for (const r of row.rows) {
      const u = g.units[r.index];
      if (u.task?.role === 1) {
        u.task = { ...u.task, target: r.quantity };
        u.status = "次週から変更";
      }
    }
    // Stock is a company-wide pool. Explicitly applying the plan updates all lines
    // for the SKU rather than adding one inventory target per department.
    if (row.stock !== undefined)
      for (const u of g.units) {
        if (u.task?.role === 1 && u.task.item === row.item)
          u.task = { ...u.task, stock: row.stock };
        if (u.vacancy?.role === 1 && u.vacancy.item === row.item)
          u.vacancy = { ...u.vacancy, stock: row.stock };
      }
  }
}
