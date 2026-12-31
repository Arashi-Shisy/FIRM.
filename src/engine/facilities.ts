import type { Game, Item, Task, Unit } from "./types";
import { field, skill, materials } from "./catalog";
import { throughput } from "./design";
import { A, playerPost, type Book } from "./accounting";

export type Facility = [
  value: number,
  remaining: number,
  spec?: {
    key: string;
    capacity: number;
    fee: number;
    cost: number;
    life: number;
    used: number;
  },
];
export const retail = "小売店舗";
export const FACILITY_CAPACITY_LIMIT = 999;
export function facility(p?: Item) {
  if (!p) return retail;
  if (p.mat) return p.name + (p.component ? "組立設備" : "生産設備");
  return field(p) + "製造設備";
}
export function operatingCost(p: Item) {
  if (p.component) return p.price >= 20 ? 2 : 1;
  if (p.mat) return Math.max(1, Math.min(4, Math.floor(p.price * 0.5)));
  return field(p) === "自動車" ? 4 : field(p) === "家電" ? 2 : 1;
}
export function packageFor(key: string, large = false) {
  const store = key === retail,
    heavy = key.startsWith("自動車");
  const base = store ? 52 : heavy ? 130 : key.endsWith("生産設備") ? 78 : 104;
  const cost = large ? base * 2 : base;
  return {
    key,
    capacity: large ? 30 : 10,
    cost,
    // Routine servicing and fixed overhead, even when idle or fully depreciated.
    // Use the standard facility package, not its carrying value.
    // Store overhead also covers rent and fixed premises costs.
    fee: store
      ? large
        ? 3
        : 1
      : Math.max(large ? 2 : 1, Math.round(cost / 70)),
    life: large ? 208 : 104,
    used: 0,
  };
}
// Align loaded equipment to the current maintenance schedule. No new asset,
// charge, depreciation or history is created during migration.
export function migrateFacilityFees(b?: Book) {
  for (const [, , s] of b?.equipment ?? [])
    if (s) s.fee = packageFor(s.key, s.capacity > 10).fee;
}
export function keyFor(g: Game, t?: Task | null) {
  return t?.role === 1
    ? facility(g.items[t.item])
    : t?.role === 3
      ? retail
      : undefined;
}
export function holdings(b?: Book) {
  const groups = new Map<
    string,
    {
      capacity: number;
      fee: number;
      used: number;
      value: number;
      depreciation: number;
      cost: number;
    }
  >();
  for (const [value, left, s] of b?.equipment ?? []) {
    if (!s) continue;
    const a = groups.get(s.key) ?? {
      capacity: 0,
      fee: 0,
      used: 0,
      value: 0,
      depreciation: 0,
      cost: 0,
    };
    a.capacity += s.capacity;
    a.fee += s.fee;
    a.used += s.used;
    a.value += value;
    a.cost += s.cost;
    a.depreciation += left ? value / left : 0;
    groups.set(s.key, a);
  }
  return groups;
}
export function upkeep(b?: Book) {
  return b?.equipment.reduce((n, lot) => n + (lot[2]?.fee ?? 0), 0) ?? 0;
}
export function loadFor(g: Game, u: Unit) {
  const t = u.task;
  if (!u.ids.length) return 0;
  if (t?.role === 3) return 3 + Math.floor(skill(g, u) / 12);
  if (t?.role !== 1 || t.stock === 0) return 0;
  return Math.min(
    t.target ?? Infinity,
    throughput(g.items[t.item], skill(g, u), 0),
  );
}
export function requirement(g: Game, key: string, except?: Unit) {
  return g.units.reduce(
    (n, u) =>
      n + (u !== except && keyFor(g, u.task) === key ? loadFor(g, u) : 0),
    0,
  );
}
export function install(g: Game, key: string, large = false) {
  const s = packageFor(key, large);
  if (key !== retail && !g.items.some((p) => facility(p) === key))
    throw Error("投資対象を確認してください");
  if (g.cash < s.cost) throw Error("設備の取得資金が不足しています");
  if (
    (holdings(g.book).get(key)?.capacity ?? 0) + s.capacity >
    FACILITY_CAPACITY_LIMIT
  )
    throw Error("設備能力の上限です");
  playerPost(g, A.Plant, A.Cash, s.cost);
  g.book!.equipment.push([s.cost, s.life, s]);
}
export function dispose(g: Game, key: string, large = false) {
  const b = g.book!;
  const i = b.equipment.findIndex(
    ([, , s]) => s?.key === key && s.capacity > 10 === large,
  );
  if (i < 0) throw Error("対象設備がありません");
  const [[value]] = b.equipment.splice(i, 1);
  const proceeds = Math.floor(value * 0.7);
  playerPost(g, A.Cash, A.Plant, proceeds);
  playerPost(g, A.Disposal, A.Plant, value - proceeds);
}
// Old lots keep their carrying amounts and remaining lives. Existing operations
// without a booked asset are treated as fully depreciated at conversion.
export function fitOpening(g: Game, seed = false) {
  const b = g.book!;
  const keys = new Map<string, number>();
  for (const u of g.units) {
    const key = keyFor(g, u.task ?? u.vacancy);
    if (key) keys.set(key, (keys.get(key) ?? 0) + Math.max(10, loadFor(g, u)));
  }
  if (!seed)
    for (const [, , s] of b.equipment)
      if (s && keys.has(s.key)) keys.set(s.key, keys.get(s.key)! - s.capacity);
  const specs = [...keys].flatMap(([key, n]) => {
    const result = [];
    while (n > 0) {
      const s = packageFor(key, n > 20);
      result.push(s);
      n -= s.capacity;
    }
    return result;
  });
  if (seed) {
    const cost = specs.reduce((n, s) => n + s.cost, 0);
    b.balance[A.Capital] -= cost - b.balance[A.Plant];
    b.balance[A.Plant] = cost;
    b.equipment = specs.map((s) => [s.cost, s.life, s]);
    return;
  }
  for (const lot of b.equipment) {
    if (lot[2]) continue;
    const s = specs.shift() ?? packageFor(facility(g.items[0]));
    lot[2] = {
      ...s,
      cost: Math.round((lot[0] * 260) / Math.max(1, lot[1])),
      life: 260,
    };
  }
  for (const s of specs) b.equipment.push([0, 0, { ...s, cost: 0 }]);
}
export function recordUse(b: Book, key: string, n: number) {
  for (const [, , s] of b.equipment) {
    if (s?.key !== key) continue;
    const used = Math.min(n, s.capacity - s.used);
    s.used += used;
    n -= used;
    if (!n) break;
  }
}
export function estimate(g: Game, id: number, volume: number) {
  if (!Number.isInteger(volume) || volume < 1)
    throw Error("週次数量を確認してください");
  const x = g.items[id],
    key = facility(x);
  const teams = g.units.filter(
    (u) => u.task?.role === 1 && u.task.item === id && u.ids.length,
  );
  const laborCapacity = teams.reduce(
    (sum, u) => sum + throughput(x, skill(g, u), 0),
    0,
  );
  const extraWorkers = Math.ceil(
    Math.max(0, volume - laborCapacity) / throughput(x, 60, 0),
  );
  const wages =
    teams.reduce(
      (sum, u) => sum + u.ids.reduce((a, i) => a + g.people[i].salary, 0),
      0,
    ) +
    extraWorkers * g.economy.wage;
  const pool = holdings(g.book).get(key);
  const extra = Math.ceil(Math.max(0, volume - (pool?.capacity ?? 0)) / 10);
  const s = packageFor(key);
  const direct = materials(x).reduce(
    (n, m) =>
      n +
      m.count *
        (g.items[m.id].cost ??
          g.economy.markets[m.id]?.average ??
          g.items[m.id].price),
    operatingCost(x),
  );
  const fixed =
    (pool ? pool.fee + pool.depreciation : 0) +
    extra * (s.fee + s.cost / s.life);
  return {
    direct,
    labor: wages / volume,
    fixed: fixed / volume,
    total: direct + (wages + fixed) / volume,
  };
}
