import type { YenObservationPatch } from "./yenTradeObservations";
import type { Game, Item, Role, Unit } from "./types";
import { isTrade } from "./types";
import { lines } from "./portfolio";
import {
  productAffinity,
  productCategory,
  specializes,
  type SpecializedRole,
} from "./productAffinity";
import { learnFamiliarity, type Familiarity } from "./familiarity";
import { retailUnitTicks } from "./retailCoefficients";

/** Pre-entry experience is a background description, not an invented
 * employer ID, product achievement, or event in the simulated economy. */
export type PriorCareer = {
  from: number;
  to: number;
  role: Role;
  category?: string;
  effectiveWeeks: number;
};
export type ProductExperience = Partial<
  Record<SpecializedRole, Record<string, number>>
>;
type Placement = { role: Role; categories: string[] };
const roleNames = ["開発", "生産", "営業", "小売", "採用", "広報", "調達"];
function category(p?: Item) {
  return p ? productCategory(p) : undefined;
}
function placement(
  u: Unit,
  items: (id: number) => Item | undefined,
): Placement {
  const t = u.task ?? u.vacancy;
  const ids =
    t?.role === 3
      ? t.list
      : isTrade(t)
        ? lines(t).map((line) => line.item)
        : t?.role === 5 && t.mode !== 0
          ? []
          : t?.item != null
            ? [t.item]
            : u.inbound != null
              ? [u.inbound]
              : [];
  return {
    role: u.role,
    categories: specializes(u.role)
      ? [
          ...new Set(
            ids.flatMap((id) => {
              const key = category(items(id));
              return key ? [key] : [];
            }),
          ),
        ]
      : [],
  };
}
function salt(seed: number, id: number, lane: number) {
  let n =
    (seed ^ Math.imul(id + 1, 0x9e3779b9) ^ Math.imul(lane + 1, 0x85ebca6b)) >>>
    0;
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}
function candidates(g: Game, role: Role) {
  return g.items
    .filter((p) => !p.own && (![0, 3, 5].includes(role) || !p.mat))
    .map(productCategory);
}
function addHistorical(
  values: Familiarity,
  role: Role,
  key: string,
  weeks: number,
) {
  if (!specializes(role) || !key || weeks <= 0) return values;
  const before = values[role] ?? {};
  const old = before[key] ?? 0;
  return {
    ...values,
    [role]: { ...before, [key]: 100 - (100 - old) * 0.98 ** weeks },
  };
}

/** Called only for genuinely generated people. Uses a separate deterministic
 * salt; does not consume the game's RNG or alter baseline skills/age/pay. */
export function seedPriorCareer(g: Game, id: number, assigned?: Placement) {
  const p = g.economy.profiles[id];
  if (p.priorCareer != null || p.familiarity != null) return;
  p.priorCareer = [];
  p.familiarity = {};
  p.productExperience = {};
  if (p.graduation != null) return;
  const draw = (lane: number, max: number) =>
    salt(g.seed, id, lane) % Math.max(1, max);
  const startAge = 18 + draw(0, 5);
  const possibleYears = Math.max(0, p.age - startAge);
  // Most older workers have experience, but some have interruptions or are
  // career changers. Do not create overlapping history before working age.
  const years = Math.max(
    0,
    possibleYears - draw(1, Math.min(4, possibleYears + 1)),
  );
  if (!years) return;
  const role = (assigned?.role ??
    (draw(2, 4)
      ? p.preference
      : g.people[id].skills.indexOf(Math.max(...g.people[id].skills)))) as Role;
  const keys = candidates(g, role);
  const primary = specializes(role)
    ? (assigned?.categories[draw(3, assigned.categories.length)] ??
      keys[draw(4, keys.length)])
    : undefined;
  const related = primary
    ? keys.filter(
        (key) => key !== primary && productAffinity(role, primary, key) >= 30,
      )
    : [];
  // The oldest period may be another related product or another job;
  // the more recent period fits the current initial assignment where known.
  const total = years * 52;
  const previous =
    total >= 208 ? Math.floor((total * (20 + draw(5, 31))) / 100) : 0;
  let from = g.week - total;
  const rows: Array<{ role: Role; key?: string; length: number }> = [];
  if (previous) {
    const other = draw(6, 4) === 0 ? (p.preference as Role) : role;
    const otherKeys = candidates(g, other);
    const otherKey =
      other !== role
        ? otherKeys[draw(7, otherKeys.length)]
        : (related[draw(7, related.length)] ?? primary);
    rows.push({
      role: other,
      key: specializes(other) ? otherKey : undefined,
      length: previous,
    });
  }
  rows.push({ role, key: primary, length: total - previous });
  for (const [index, row] of rows.entries()) {
    const effectiveWeeks = Math.max(
      1,
      Math.floor((row.length * (60 + draw(8 + index, 36))) / 100),
    );
    p.priorCareer.push({
      from,
      to: from + row.length - 1,
      role: row.role,
      ...(row.key ? { category: row.key } : {}),
      effectiveWeeks,
    });
    if (row.key)
      p.familiarity = addHistorical(
        p.familiarity,
        row.role,
        row.key,
        effectiveWeeks,
      );
    from += row.length;
  }
}

/** Initial world: align generated pre-world histories with actual assigned
 * category/role; labor-market people get age-appropriate backgrounds. */
export function initializeCareerExperience(g: Game) {
  const placements = new Map<number, Placement>();
  for (const f of g.economy.firms)
    for (const u of f.business?.units ?? []) {
      const data = placement(
        u,
        (id) => f.business?.inventory[id] ?? g.items[id],
      );
      for (const id of u.ids) placements.set(id, data);
    }
  for (const u of g.units) {
    const data = placement(u, (id) => g.items[id]);
    for (const id of u.ids) placements.set(id, data);
  }
  for (const id of g.people.keys()) seedPriorCareer(g, id, placements.get(id));
}

/** Old saves: use only exact category/role labels and actual active weeks.
 * Unknown pre-world histories are never generated at load time. Absence is
 * distinguished from a known-new graduate's zero record for later ability migration.
 */
export function migrateCareerExperience(g: Game) {
  const names = new Set(g.items.filter((p) => !p.own).map(productCategory));
  for (const p of g.economy.profiles) {
    if (p.familiarity != null) continue;
    p.familiarity = {};
    p.productExperience = {};
    if (p.graduation != null) p.priorCareer = [];
    else p.legacyCareer = true;
    for (const row of p.assignments ?? []) {
      const [job, label] = row.job.split(" / ");
      const role = roleNames.indexOf(job) as Role;
      if (role < 0 || !specializes(role) || !label || !row.active) continue;
      const key = label.replace(/ (生産|仕入|卸売|開発|広告)$/, "");
      if (!names.has(key)) continue;
      const weeks = Math.max(0, Math.min(row.active, row.to - row.from + 1));
      if (!weeks) continue;
      p.familiarity = addHistorical(p.familiarity, role, key, weeks);
      const record = (p.productExperience[role] ??= {});
      record[key] = (record[key] ?? 0) + weeks;
    }
  }
}

// Transient actual-work accumulator for precisely one operate() call.
// All company scopes reference the same profiles array. No saved event buffer.
type Work = Map<number, Map<SpecializedRole, Map<string, number>>>;
const work = new WeakMap<Game["economy"]["profiles"], Work>();
export function beginCareerWork(g: Game) {
  work.set(g.economy.profiles, new Map());
}
export function recordProductWork(
  g: Game,
  ids: number[],
  role: Role,
  item: Item | undefined,
  weight = 1,
) {
  const ledger = work.get(g.economy.profiles);
  if (
    !ledger ||
    !item ||
    !specializes(role) ||
    !Number.isFinite(weight) ||
    weight <= 0
  )
    return;
  const key = productCategory(item);
  for (const id of ids) {
    const roles =
      ledger.get(id) ?? new Map<SpecializedRole, Map<string, number>>();
    ledger.set(id, roles);
    const row = roles.get(role) ?? new Map<string, number>();
    roles.set(role, row);
    row.set(key, (row.get(key) ?? 0) + weight);
  }
}
export function prepareYenProductionWork(
  g: Game, ids: readonly number[], item: Item,
): YenObservationPatch | undefined {
  const ledger=work.get(g.economy.profiles);
  if (!ledger) return;
  const key=productCategory(item), role=1 as const;
  const rows=[...new Set(ids)].map((id)=>{
    const previousRoles=ledger.get(id), roles=previousRoles ?? new Map<SpecializedRole,Map<string,number>>();
    const previousRow=roles.get(role), row=previousRow ?? new Map<string,number>();
    const before=row.get(key), value=(before ?? 0)+1;
    if (!Number.isSafeInteger(value) || value < 0) throw Error("生産経験量が不正です");
    return {id,previousRoles,roles,previousRow,row,before,value};
  });
  return {
    check() {
      if (work.get(g.economy.profiles)!==ledger || rows.some((r)=>
          ledger.get(r.id)!==r.previousRoles || r.roles.get(role)!==r.previousRow || r.row.get(key)!==r.before))
        throw Error("生産経験観測の計画が古くなりました");
    },
    apply() {
      for(const r of rows) {
        r.row.set(key,r.value);
        if (!r.previousRow) r.roles.set(role,r.row);
        if (!r.previousRoles) ledger.set(r.id,r.roles);
      }
    },
  };
}

/** Retail and advertising records are authoritative only for this work week. */
export function recordServiceWork(g: Game, week: number) {
  for (const u of g.units) {
    if (u.role === 3 && u.retailSales?.week === week)
      for (const [id, r] of Object.entries(u.retailSales.items))
        if (r.qty > 0)
          recordProductWork(
            g,
            u.ids,
            3,
            g.items[+id],
            r.qty * retailUnitTicks(g.items[+id]),
          );
    if (u.task?.role === 5 && u.task.mode === 0 && u.task.lastRun === week)
      recordProductWork(g, u.ids, 5, g.items[u.task.item]);
  }
}
export function finishCareerWork(g: Game) {
  const ledger = work.get(g.economy.profiles);
  if (!ledger) return;
  work.delete(g.economy.profiles);
  for (const [id, roles] of ledger) {
    const p = g.economy.profiles[id];
    if (!p) continue;
    const total = [...roles.values()].reduce(
      (sum, row) =>
        sum + [...row.values()].reduce((n, weight) => n + weight, 0),
      0,
    );
    if (!total) continue;
    // Diligence and individual learning pace affect development. No extra RNG.
    const multiplier = Math.max(
      0.5,
      Math.min(1.5, (p.diligence + p.growth) / 120),
    );
    for (const [role, row] of roles)
      for (const [key, weight] of row) {
        const exposure = weight / total;
        p.familiarity = learnFamiliarity(
          p.familiarity,
          role,
          key,
          exposure,
          multiplier,
        );
        const record = ((p.productExperience ??= {})[role] ??= {});
        record[key] = (record[key] ?? 0) + exposure;
      }
  }
}
