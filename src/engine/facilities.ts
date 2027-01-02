import {fieldSupport} from "./yenFieldCapacity";
import { productionCoefficient } from "./productionCoefficients";
import type { Game, Item, Task, Unit } from "./types";
import { field, skill, materials } from "./catalog";
import { throughput } from "./design";
import { A, playerPost, type Book } from "./accounting";
import { convertMoney, resolveMoneyUnit, type MoneyUnit } from "./money";
import { installYenFacility, disposeYenFacility, yenEquipmentSummary } from "./yenEquipment";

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
export function packageFor(key: string, large = false, moneyUnit?: MoneyUnit) {
  const yen = resolveMoneyUnit(moneyUnit) === "JPY";
  const native = (n: number) => yen ? convertMoney(n, "legacy-man", "JPY") : n;
  const store = key === retail,
    heavy = key.startsWith("自動車");
  const base = store ? 52 : heavy ? 130 : key.endsWith("生産設備") ? 78 : 104;
  const cost = large ? base * 2 : base;
  return {
    key,
    capacity: large ? 30 : 10,
    cost: native(cost),
    // Routine servicing and fixed overhead, even when idle or fully depreciated.
    // Use the standard facility package, not its carrying value.
    // Store overhead also covers rent and fixed premises costs.
    fee: native(store
      ? large
        ? 3
        : 1
      : Math.max(large ? 2 : 1, Math.round(cost / 70))),
    life: large ? 208 : 104,
    used: 0,
  };
}
// Align loaded equipment to the current maintenance schedule. No new asset,
// charge, depreciation or history is created during migration.
export function migrateFacilityFees(b?: Book) {
  if (resolveMoneyUnit(b?.moneyUnit) === "JPY") throw Error("円設備の旧維持費移行は未接続です");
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
  if (b && resolveMoneyUnit(b.moneyUnit) === "JPY") return yenEquipmentSummary(b).fee;
  return b?.equipment.reduce((n, lot) => n + (lot[2]?.fee ?? 0), 0) ?? 0;
}
export type LineSize = NonNullable<Unit["facilityLine"]>;

// Existing units remain pooled until explicitly converted. A dedicated unit
// reserves one compatible lot; its size is persisted rather than fragile array IDs.
export function facilityAllocation(g: Game) {
  const assigned = new Map<Unit, number[]>();
  if (!g.units.some((u) => u.facilityLine && keyFor(g, u.task ?? u.vacancy)))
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
    const key = keyFor(g, u.task ?? u.vacancy);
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
  const key = keyFor(g, u.task ?? u.vacancy);
  if (!key) return undefined;
  const spec = packageFor(key, size === "large");
  const owned = (g.book?.equipment ?? []).filter(
    ([, , s]) => s?.key === key && s.capacity > 10 === (size === "large"),
  ).length;
  const reserved = g.units.filter(
    (v) =>
      v !== u &&
      v.facilityLine === size &&
      keyFor(g, v.task ?? v.vacancy) === key,
  ).length;
  const ahead = g.units
    .slice(0, g.units.indexOf(u))
    .filter(
      (v) => v.facilityLine === size && keyFor(g, v.task ?? v.vacancy) === key,
    ).length;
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
  if (resolveMoneyUnit(g.moneyUnit) === "JPY" || resolveMoneyUnit(g.book?.moneyUnit) === "JPY")
    throw Error("円設備の専用ライン設定は未接続です");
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

export function spareLots(g: Game, key: string, except?: Unit) {
  const available = (g.book?.equipment ?? []).filter(
    ([, , s]) => s?.key === key,
  ).length;
  const committed = g.units.filter(
    (v) => v !== except && keyFor(g, v.task ?? v.vacancy) === key,
  ).length;
  return Math.max(0, available - committed);
}
export function automaticSize(
  g: Game,
  u: Unit,
  key = keyFor(g, u.task ?? u.vacancy),
): LineSize {
  const free = (size: LineSize) =>
    (g.book?.equipment ?? []).filter(
      ([, , s]) => s && s.key === key && s.capacity > 10 === (size === "large"),
    ).length -
    g.units.filter(
      (v) =>
        v !== u &&
        v.facilityLine === size &&
        keyFor(g, v.task ?? v.vacancy) === key,
    ).length;
  return free("small") <= 0 && free("large") > 0 ? "large" : "small";
}

export function lineSkill(g: Game, u: Unit, item?: Item) {
  const score = skill(g, u, item);
  return score * setupFactor(u, u.ids.length);
}
function setupFactor(u: Unit, n: number) {
  if (!u.facilityLine || u.role !== 1) return 1;
  // Single operators split their time between setup and running the line.
  return n === 1 ? 0.85 : Math.min(1.5, 1 + (n - 2) / 8);
}
// Estimate headcount at the team's current average proficiency and leadership.
export function staffingGuide(g: Game, u: Unit) {
  const avg = u.ids.length ? skill(g, u) / Math.sqrt(u.ids.length) : 60;
  const pt = u.facilityLine === "large" ? 30 : 10;
  const p = u.task?.role === 1 ? g.items[u.task.item] : undefined;
  for (let n = 1; n <= 99; n++) {
    const score = Math.round(avg * Math.sqrt(n)) * setupFactor(u, n);
    if (
      p
        ? throughput(p, score, 0) >= Math.floor(pt * productionCoefficient(p))
        : 3 + Math.floor(score / 12) >= pt
    )
      return n;
  }
  return "100以上";
}

export function laborOutput(g: Game, u: Unit, p: Item) {
  if(!u.ids.length)return 0;
  const base=throughput(p, lineSkill(g, u, p), 0);
  if(g.moneyUnit!=="JPY"||!u.fieldStaff?.count)return base;
  const output=base+Math.floor(fieldSupport(g,u).points*productionCoefficient(p));
  if(!Number.isSafeInteger(output))throw Error("生産能力が範囲外です");
  return output;
}
export function loadFor(g: Game, u: Unit) {
  const t = u.task;
  if (!u.ids.length) return 0;
  const ceiling = u.facilityLine
    ? u.facilityLine === "large"
      ? 30
      : 10
    : Infinity;
  if (t?.role === 3)
    return Math.min(ceiling, 3 + Math.floor(lineSkill(g, u) / 12) +
      (g.moneyUnit==="JPY" && u.fieldStaff?.count ? fieldSupport(g,u).points : 0));
  if (t?.role !== 1 || t.stock === 0) return 0;
  return Math.min(
    ceiling,
    Math.ceil(
      Math.min(t.target ?? Infinity, laborOutput(g, u, g.items[t.item])) /
        productionCoefficient(g.items[t.item]),
    ),
  );
}
export function requirement(g: Game, key: string, except?: Unit) {
  return g.units.reduce(
    (n, u) =>
      n +
      (u !== except && keyFor(g, u.task ?? u.vacancy) === key
        ? loadFor(g, u)
        : 0),
    0,
  );
}
export function install(g: Game, key: string, large = false) {
  if (resolveMoneyUnit(g.moneyUnit) === "JPY" || resolveMoneyUnit(g.book?.moneyUnit) === "JPY")
    return installYenFacility(g, key, large);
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
  if (resolveMoneyUnit(g.moneyUnit) === "JPY" || resolveMoneyUnit(g.book?.moneyUnit) === "JPY")
    return disposeYenFacility(g, key, large, selected);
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
  if (resolveMoneyUnit(g.moneyUnit) === "JPY" || resolveMoneyUnit(g.book?.moneyUnit) === "JPY")
    throw Error("円設備の初期移行は未接続です");
  const b = g.book!;
  if (seed) {
    const specs = g.units.flatMap((u) => {
      const key = keyFor(g, u.task ?? u.vacancy);
      if (!key) return [];
      u.facilityLine = loadFor(g, u) > 10 ? "large" : "small";
      return [packageFor(key, u.facilityLine === "large")];
    });
    const cost = specs.reduce((n, s) => n + s.cost, 0);
    b.balance[A.Capital] -= cost - b.balance[A.Plant];
    b.balance[A.Plant] = cost;
    b.equipment = specs.map((s) => [s.cost, s.life, s]);
    return;
  }
  const keys = new Map<string, number>();
  for (const u of g.units) {
    const key = keyFor(g, u.task ?? u.vacancy);
    if (key) keys.set(key, (keys.get(key) ?? 0) + Math.max(10, loadFor(g, u)));
  }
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
    s.used = Math.min(s.capacity, s.used + used);
    n -= used;
    if (!n) break;
  }
}
export function estimate(g: Game, id: number, volume: number) {
  if (!Number.isInteger(volume) || volume < 1)
    throw Error("週次数量を確認してください");
  const x = g.items[id],
    key = facility(x);
  const factor = productionCoefficient(x);
  const direct = materials(x).reduce(
    (n, m) =>
      n +
      m.count *
        (g.items[m.id].cost ??
          g.economy.markets[m.id]?.average ??
          g.items[m.id].price),
    operatingCost(x),
  );
  const assigned = g.units.filter(
    (u) => u.ids.length && u.task?.role === 1 && u.task.item === id,
  );
  const pay = (u: Unit) => u.ids.reduce((n, i) => n + g.people[i].salary, 0);
  const newCapacity = Math.floor(10 * factor);
  let capacity = assigned.reduce(
    (n, u) =>
      n +
      Math.min(
        laborOutput(g, u, x),
        u.facilityLine
          ? Math.floor((u.facilityLine === "large" ? 30 : 10) * factor)
          : Infinity,
      ),
    0,
  );
  let idleTeams = 0;
  let existingWages = assigned.reduce((n, u) => n + pay(u), 0);
  for (const u of g.units) {
    if (capacity >= volume) break;
    if (
      u.role !== 1 ||
      !u.ids.length ||
      u.task ||
      u.vacancy ||
      u.inbound != null
    )
      continue;
    idleTeams++;
    capacity += Math.min(
      newCapacity,
      laborOutput(g, { ...u, facilityLine: "small" }, x),
    );
    existingWages += pay(u);
  }
  const newWorkers = Math.ceil(
    Math.max(0, volume - capacity) /
      Math.max(1, Math.min(newCapacity, throughput(x, 51, 0))),
  );
  const newWages = newWorkers * g.economy.wage;
  const otherLoad = g.units.reduce(
    (n, u) =>
      n +
      (keyFor(g, u.task ?? u.vacancy) === key &&
      !(u.task?.role === 1 && u.task.item === id)
        ? u.facilityLine
          ? u.facilityLine === "large"
            ? 30
            : 10
          : loadFor(g, u)
        : 0),
    0,
  );
  const pool = holdings(g.book).get(key);
  const owned = pool?.capacity ?? 0;
  const available = Math.max(0, owned - otherLoad);
  const required = Math.ceil(volume / factor);
  const used = Math.min(required, available);
  // Allocate shared existing overhead by planned use; no double charge across products.
  const existingFixed =
    pool && used
      ? ((pool.fee + pool.depreciation) * used) / (used + otherLoad)
      : 0;
  const s = packageFor(key);
  const extra = Math.max(
    0,
    idleTeams + newWorkers - spareLots(g, key),
    Math.ceil((required - available) / s.capacity),
  );
  const investment = extra * s.cost;
  const newFixed = extra * (s.fee + s.cost / s.life);
  const labor = (existingWages + newWages) / volume;
  const fixed = (existingFixed + newFixed) / volume;
  return {
    direct,
    labor,
    fixed,
    total: direct + labor + fixed,
    additional: direct + (newWages + newFixed) / volume,
    newWorkers,
    investment,
    feasible: owned + extra * s.capacity <= 999,
  };
}
