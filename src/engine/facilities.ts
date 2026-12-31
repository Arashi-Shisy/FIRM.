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
export type LineSize = NonNullable<Unit["facilityLine"]>;

// Existing units remain pooled until explicitly converted. A dedicated unit
// reserves one compatible lot; its size is persisted rather than fragile array IDs.
export function facilityAllocation(g: Game) {
  const assigned = new Map<Unit, number[]>();
  if (!g.units.some((u) => u.facilityLine && keyFor(g, u.task)))
    return { assigned, shared: undefined };
  const lots = g.book?.equipment ?? [];
  const free = new Map<string, number[]>();
  const type = (key: string, size: LineSize) => key + ":" + size;
  for (const [i, [, , s]] of lots.entries()) {
    if (!s) continue;
    const k = type(s.key, s.capacity > 10 ? "large" : "small");
    const list = free.get(k) ?? [];
    list.push(i);
    free.set(k, list);
  }
  const taken = new Set<number>();
  for (const u of g.units) {
    const key = keyFor(g, u.task);
    if (!key || !u.facilityLine) continue;
    const slot = free.get(type(key, u.facilityLine))?.shift();
    assigned.set(u, slot == null ? [] : [slot]);
    if (slot != null) taken.add(slot);
  }
  return {
    assigned,
    shared: lots.flatMap((_, i) => (taken.has(i) ? [] : [i])),
  };
}

export type FacilityAllocation = ReturnType<typeof facilityAllocation>;
export function facilityAccess(a: FacilityAllocation, u: Unit) {
  return a.assigned.get(u) ?? a.shared;
}
export function facilityRemaining(
  b: Book | undefined,
  key: string,
  indices?: number[],
) {
  const lots = b?.equipment ?? [];
  let n = 0;
  const count = indices?.length ?? lots.length;
  for (let j = 0; j < count; j++) {
    const s = lots[indices ? indices[j] : j]?.[2];
    if (s?.key === key) n += Math.max(0, s.capacity - s.used);
  }
  return n;
}
export function lineChoice(g: Game, u: Unit, size: LineSize) {
  const key = keyFor(g, u.task);
  if (!key) return undefined;
  const spec = packageFor(key, size === "large");
  const owned = (g.book?.equipment ?? []).filter(
    ([, , s]) => s?.key === key && s.capacity > 10 === (size === "large"),
  ).length;
  const reserved = g.units.filter(
    (v) => v !== u && v.facilityLine === size && keyFor(g, v.task) === key,
  ).length;
  const ahead = g.units
    .slice(0, g.units.indexOf(u))
    .filter((v) => v.facilityLine === size && keyFor(g, v.task) === key).length;
  return {
    ...spec,
    available: Math.max(0, owned - reserved),
    nextUnserved: ahead <= owned,
    canBuy:
      ahead <= owned &&
      g.cash >= spec.cost &&
      (holdings(g.book).get(key)?.capacity ?? 0) + spec.capacity <=
        FACILITY_CAPACITY_LIMIT,
  };
}

export function configureFacilityLine(
  g: Game,
  u: Unit,
  size: LineSize | null,
  buy = false,
) {
  if (!u || (u.role !== 1 && u.role !== 3))
    throw Error("生産または小売ユニットを指定してください");
  if (size === null) {
    delete u.facilityLine;
    return;
  }
  if (size !== "small" && size !== "large")
    throw Error("設備規模を確認してください");
  const choice = lineChoice(g, u, size);
  if (!choice) throw Error("先に生産品目または店舗を設定してください");
  if (!choice.available) {
    if (!buy) throw Error("割当可能な設備がありません");
    // Reserve in unit order. A single purchase may repair the first missing line,
    // but must not silently allocate its equipment to another unserved line.
    if (!choice.nextUnserved)
      throw Error("先に上位の専用ラインの設備不足を解消してください");
    install(g, choice.key, size === "large");
  }
  u.facilityLine = size;
}

export function loadFor(g: Game, u: Unit) {
  const t = u.task;
  if (!u.ids.length) return 0;
  const ceiling = u.facilityLine
    ? u.facilityLine === "large"
      ? 30
      : 10
    : Infinity;
  if (t?.role === 3) return Math.min(ceiling, 3 + Math.floor(skill(g, u) / 12));
  if (t?.role !== 1 || t.stock === 0) return 0;
  return Math.min(
    ceiling,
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
export function dispose(
  g: Game,
  key: string,
  large = false,
  selected?: number,
) {
  const b = g.book!;
  const i =
    selected ??
    b.equipment.findIndex(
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
export function recordUse(b: Book, key: string, n: number, indices?: number[]) {
  const count = indices?.length ?? b.equipment.length;
  for (let j = 0; j < count; j++) {
    const s = b.equipment[indices ? indices[j] : j]?.[2];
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
