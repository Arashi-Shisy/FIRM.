import type { Game, Role, Unit } from "./types";
import {
  effectiveFamiliarity,
  learnFamiliarity,
  type Familiarity,
} from "./familiarity";

/** B1 foundation only. No new-world generator or weekly execution opts in yet. */
export type EconomyScale = "legacy" | "expanded-v1";
export type FieldStaffRole = 1 | 3;
export const fieldStaffRoles = [1, 3] as const;

export interface FieldStaffCohort {
  count: number;
  /** Mean effective weeks of work per cohort member. */
  experience: number;
  /** Mean effective weeks by canonical item category. Unobserved categories are absent. */
  itemExperience: Record<string, number>;
  /** Mean directly acquired mastery by canonical category, on the existing 0–100 scale. */
  mastery: Record<string, number>;
}
export interface FieldStaffEvents {
  week: number;
  hired: number;
  left: number;
  received: number;
  sent: number;
}
export interface FieldStaff extends FieldStaffCohort {
  target: number;
  /** Whole 万円 per worker per week, matching the existing ledger. */
  weeklyWage: number;
  last?: FieldStaffEvents;
  lastObservedWeek?: number;
}
export interface FieldLaborBucket {
  population: number;
  available: FieldStaffCohort;
}
/** One world-wide pool. No separate copies per legal entity or projection. */
export type FieldLaborPool = Record<FieldStaffRole, FieldLaborBucket>;

function requireField(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
const finiteNonnegative = (n: number) => Number.isFinite(n) && n >= 0;
const own = (record: Record<string, number>, key: string) =>
  Object.hasOwn(record, key) ? record[key] : 0;
export const isFieldStaffRole = (role: Role): role is FieldStaffRole =>
  role === 1 || role === 3;
function assertRole(role: Role): asserts role is FieldStaffRole {
  requireField(isFieldStaffRole(role), "現場スタッフは生産・小売のみです");
}

export function emptyFieldCohort(): FieldStaffCohort {
  return { count: 0, experience: 0, itemExperience: {}, mastery: {} };
}
function assertCohort(c: FieldStaffCohort) {
  requireField(
    c &&
      natural(c.count) &&
      finiteNonnegative(c.experience) &&
      c.mastery &&
      typeof c.mastery === "object" &&
      !Array.isArray(c.mastery) &&
      c.itemExperience &&
      typeof c.itemExperience === "object" &&
      !Array.isArray(c.itemExperience),
    "現場スタッフの集計が不正です",
  );
  for (const [key, score] of Object.entries(c.mastery)) {
    requireField(
      key.trim() !== "" && Number.isFinite(score) && score > 0 && score <= 100,
      "現場スタッフの品目習熟度が不正です",
    );
    requireField(
      own(c.itemExperience, key) > 0,
      "直接習熟度に対応する品目経験がありません",
    );
  }
  let observed = 0;
  for (const [key, weeks] of Object.entries(c.itemExperience)) {
    requireField(
      key.trim() !== "" && Number.isFinite(weeks) && weeks > 0,
      "現場スタッフの品目経験が不正です",
    );
    observed += weeks;
  }
  requireField(
    observed <= c.experience + 1e-9 * Math.max(1, c.experience),
    "現場スタッフの品目経験が実働経験を超過しています",
  );
  requireField(
    c.count > 0 ||
      (c.experience === 0 &&
        !Object.keys(c.mastery).length &&
        !Object.keys(c.itemExperience).length),
    "空の現場スタッフ集計に経験が残っています",
  );
}
function assertPlan(role: Role, s: FieldStaff) {
  assertRole(role);
  assertCohort(s);
  requireField(
    natural(s.target) && natural(s.weeklyWage) && s.weeklyWage > 0,
    "募集人数または週給が不正です",
  );
  if (s.last) {
    requireField(
      Number.isSafeInteger(s.last.week) &&
        natural(s.last.hired) &&
        natural(s.last.left) &&
        natural(s.last.received) &&
        natural(s.last.sent),
      "現場スタッフの移動記録が不正です",
    );
  }
  requireField(
    s.lastObservedWeek == null || Number.isSafeInteger(s.lastObservedWeek),
    "現場スタッフの観測週が不正です",
  );
  requireField(
    Number.isSafeInteger(s.count * s.weeklyWage),
    "現場スタッフの給与が範囲外です",
  );
}
function assertBucket(b: FieldLaborBucket) {
  requireField(b && natural(b.population), "現場労働人口が不正です");
  assertCohort(b.available);
  requireField(
    b.available.count <= b.population,
    "現場労働人口を超過しています",
  );
}

/** Explicit creation, used only when a later stage supplies a real starting population. */
export function createFieldLaborPool(
  initial: Readonly<Record<FieldStaffRole, FieldStaffCohort>>,
): FieldLaborPool {
  const bucket = (role: FieldStaffRole): FieldLaborBucket => {
    const c = initial[role];
    assertCohort(c);
    return { population: c.count, available: share(c, c.count) };
  };
  return { 1: bucket(1), 3: bucket(3) };
}

export function planFieldStaff(
  role: Role,
  previous: FieldStaff | undefined,
  target: number,
  weeklyWage: number,
): FieldStaff {
  if (previous) assertPlan(role, previous);
  const next = { ...(previous ?? emptyFieldCohort()), target, weeklyWage };
  assertPlan(role, next);
  return next;
}

/** Exact headcount, weighted-average experience. No person records or per-worker loops. */
function mix(a: FieldStaffCohort, b: FieldStaffCohort): FieldStaffCohort {
  const count = a.count + b.count;
  requireField(natural(count), "現場スタッフ人数が範囲外です");
  if (!count) return emptyFieldCohort();
  const wa = a.count / count,
    wb = b.count / count;
  const mean = (x: number, y: number) => wa * x + wb * y;
  const itemExperience = Object.fromEntries(
    [
      ...new Set([
        ...Object.keys(a.itemExperience),
        ...Object.keys(b.itemExperience),
      ]),
    ]
      .map(
        (key) =>
          [
            key,
            mean(own(a.itemExperience, key), own(b.itemExperience, key)),
          ] as const,
      )
      .filter(([, v]) => v > 0),
  );
  // Conservative on floating underflow: no directly acquired mastery without representable experience.
  const mastery = Object.fromEntries(
    [...new Set([...Object.keys(a.mastery), ...Object.keys(b.mastery)])]
      .map(
        (key) =>
          [
            key,
            Math.min(100, mean(own(a.mastery, key), own(b.mastery, key))),
          ] as const,
      )
      .filter(([key, v]) => v > 0 && own(itemExperience, key) > 0),
  );
  const result = {
    count,
    experience: mean(a.experience, b.experience),
    itemExperience,
    mastery,
  };
  assertCohort(result);
  return result;
}
/** A representative share of a mean-valued cohort; no claims of individual history. */
function share(c: FieldStaffCohort, count: number): FieldStaffCohort {
  requireField(
    natural(count) && count <= c.count,
    "現場スタッフ人数が不正です",
  );
  return count
    ? {
        count,
        experience: c.experience,
        itemExperience: { ...c.itemExperience },
        mastery: { ...c.mastery },
      }
    : emptyFieldCohort();
}
function movement(
  s: FieldStaff,
  cohort: FieldStaffCohort,
  week: number,
  key: Exclude<keyof FieldStaffEvents, "week">,
  qty: number,
): FieldStaff {
  if (!qty) return s;
  requireField(
    Number.isSafeInteger(week) && (!s.last || week >= s.last.week),
    "現場スタッフの移動週が不正です",
  );
  const last =
    s.last?.week === week
      ? { ...s.last }
      : { week, hired: 0, left: 0, received: 0, sent: 0 };
  last[key] += qty;
  requireField(natural(last[key]), "現場スタッフの移動人数が範囲外です");
  return { ...s, ...cohort, last };
}
function replaceBucket(
  pool: FieldLaborPool,
  role: FieldStaffRole,
  available: FieldStaffCohort,
): FieldLaborPool {
  const b = { ...pool[role], available };
  assertBucket(b);
  return { ...pool, [role]: b };
}

export function fieldStaffPayroll(role: Role, s?: FieldStaff): number {
  if (!s) return 0;
  assertPlan(role, s);
  return s.count * s.weeklyWage;
}

/** Caller supplies a real hiring authorization and total weekly wage budget for this cohort.
 * No money is reserved or posted here; later integration owns the budget/ledger transaction.
 */
export function hireFieldStaff(
  role: Role,
  s: FieldStaff,
  pool: FieldLaborPool,
  request: { count: number; weeklyPayrollBudget: number; week: number },
) {
  assertRole(role);
  assertPlan(role, s);
  const bucket = pool[role];
  assertBucket(bucket);
  requireField(
    natural(request.count) && natural(request.weeklyPayrollBudget),
    "募集人数または給与予算が不正です",
  );
  const capacity = Math.max(
    0,
    Math.floor(request.weeklyPayrollBudget / s.weeklyWage) - s.count,
  );
  const count = Math.min(
    request.count,
    Math.max(0, s.target - s.count),
    bucket.available.count,
    capacity,
  );
  if (!count) return { staff: s, pool, count };
  const staff = movement(
    s,
    mix(s, share(bucket.available, count)),
    request.week,
    "hired",
    count,
  );
  assertPlan(role, staff);
  return {
    staff,
    pool: replaceBucket(
      pool,
      role,
      share(bucket.available, bucket.available.count - count),
    ),
    count,
  };
}

/** Explicit departure returns the same number and representative experience to the finite pool. */
export function leaveFieldStaff(
  role: Role,
  s: FieldStaff,
  pool: FieldLaborPool,
  count: number,
  week: number,
) {
  assertRole(role);
  assertPlan(role, s);
  const bucket = pool[role];
  assertBucket(bucket);
  const departed = share(s, count);
  if (!count) return { staff: s, pool, count };
  const staff = movement(s, share(s, s.count - count), week, "left", count);
  assertPlan(role, staff);
  return {
    staff,
    pool: replaceBucket(pool, role, mix(bucket.available, departed)),
    count,
  };
}

/** Only same-role transfers. Caller owns legal-entity authority and pay budget validation. */
export function reallocateFieldStaff(
  fromRole: Role,
  from: FieldStaff,
  toRole: Role,
  to: FieldStaff,
  count: number,
  week: number,
) {
  assertPlan(fromRole, from);
  assertPlan(toRole, to);
  requireField(
    fromRole === toRole && from !== to,
    "異なる職種または同一の現場です",
  );
  const moved = share(from, count);
  requireField(
    count <= Math.max(0, to.target - to.count),
    "異動先の募集枠がありません",
  );
  if (!count) return { from, to, count };
  const origin = movement(
    from,
    share(from, from.count - count),
    week,
    "sent",
    count,
  );
  const destination = movement(to, mix(to, moved), week, "received", count);
  assertPlan(fromRole, origin);
  assertPlan(toRole, destination);
  return { from: origin, to: destination, count };
}

/** One average productive week at most; mixed product work shares that week's exposure. */
export function observeFieldStaffWork(
  role: Role,
  s: FieldStaff,
  exposures: readonly { category: string; share: number }[],
  week: number,
): FieldStaff {
  assertRole(role);
  assertPlan(role, s);
  const seen = new Set<string>();
  let total = 0;
  for (const e of exposures) {
    requireField(
      e.category.trim() !== "" &&
        !seen.has(e.category) &&
        finiteNonnegative(e.share) &&
        e.share <= 1,
      "現場スタッフの実働観測が不正です",
    );
    seen.add(e.category);
    total += e.share;
  }
  requireField(total <= 1 + 1e-9, "現場スタッフの週次実働が重複しています");
  if (!s.count || !total) return s;
  requireField(
    Number.isSafeInteger(week) &&
      (s.lastObservedWeek == null || week > s.lastObservedWeek),
    "現場スタッフの週次実働が重複しています",
  );
  let f: Familiarity = { [role]: s.mastery };
  const itemExperience = { ...s.itemExperience };
  for (const e of exposures) {
    if (!e.share) continue;
    const exposure = e.share / Math.max(1, total);
    f = learnFamiliarity(f, role, e.category, exposure);
    Object.defineProperty(itemExperience, e.category, {
      value: own(itemExperience, e.category) + exposure,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  const next = {
    ...s,
    experience: s.experience + Math.min(1, total),
    itemExperience,
    mastery: f[role] ?? {},
    lastObservedWeek: week,
  };
  // Tiny fractional observations can round to zero in the existing learning formula.
  next.mastery = Object.fromEntries(
    Object.entries(next.mastery).filter(([, v]) => v > 0),
  );
  assertPlan(role, next);
  return next;
}

export function fieldStaffMastery(
  role: Role,
  s: FieldStaff,
  category: string,
): number {
  assertRole(role);
  assertPlan(role, s);
  return effectiveFamiliarity({ [role]: s.mastery }, role, category);
}

/** Capacity estimate for a later operations stage. The span is an explicit calibration
 * input, not a shipped balance constant. Management scores are summed per specialist.
 * Named-only units retain their existing calculations; staff count does not boost quality.
 */
export function fieldStaffManagement(
  role: Role,
  s: FieldStaff,
  specialists: {
    count: number;
    managementScoreSum: number;
    spanAtFullAbility: number;
  },
) {
  assertPlan(role, s);
  requireField(
    natural(specialists.count) &&
      finiteNonnegative(specialists.managementScoreSum) &&
      specialists.managementScoreSum / 100 <= specialists.count &&
      natural(specialists.spanAtFullAbility) &&
      specialists.spanAtFullAbility > 0,
    "現場管理能力の見積条件が不正です",
  );
  const capacity = Math.floor(
    (specialists.managementScoreSum / 100) * specialists.spanAtFullAbility,
  );
  requireField(natural(capacity), "現場管理能力が範囲外です");
  const supported = Math.min(s.count, capacity);
  return { capacity, supported, unsupported: s.count - supported };
}

export function economyScale(g: Pick<Game, "economyScale">): EconomyScale {
  const mode = g.economyScale ?? "legacy";
  requireField(
    mode === "legacy" || mode === "expanded-v1",
    "経済圏の形式が不正です",
  );
  return mode;
}

/** Canonical world only: root units once, each NPC firm including direct subsidiaries once.
 * Never apply a pool replacement to a projected firm view; the root owns the labor pool.
 * Legacy data is not traversed or modified at all.
 */
export function auditFieldStaffWorld(g: Game) {
  if (economyScale(g) === "legacy") return undefined;
  const firms = g.economy?.firms;
  requireField(
    firms &&
      !g.homeView &&
      (g.controlledId == null || g.controlledId === g.companies.length) &&
      !firms.some((f) => f.business?.units === g.units),
    "現場スタッフの監査には元の世界データが必要です",
  );
  const pool = g.fieldStaffPool;
  requireField(
    pool && Object.keys(pool).length === 2,
    "現場労働市場が未設定です",
  );
  const counts: Record<FieldStaffRole, number> = { 1: 0, 3: 0 };
  const units = new Set<Unit>();
  const collect = (rows: Unit[]) => {
    for (const u of rows) {
      requireField(!units.has(u), "現場スタッフの所属が重複しています");
      units.add(u);
      if (!u.fieldStaff) continue;
      const role = u.role;
      assertRole(role);
      assertPlan(role, u.fieldStaff);
      counts[role] += u.fieldStaff.count;
      requireField(natural(counts[role]), "現場スタッフの総人数が範囲外です");
    }
  };
  collect(g.units);
  for (const f of firms) if (f.business) collect(f.business.units);
  for (const role of fieldStaffRoles) {
    const b = pool[role];
    assertBucket(b);
    requireField(
      counts[role] === b.population - b.available.count,
      "現場労働人口と所属人数が一致しません",
    );
  }
  return counts;
}
