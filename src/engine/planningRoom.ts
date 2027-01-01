import { A, cashPlan, playerBook, post } from "./accounting";
import { inputQty, materials, skill } from "./catalog";
import type { Group } from "./economy";
import {
  FACILITY_CAPACITY_LIMIT,
  facility,
  holdings,
  packageFor,
  retail,
  type LineSize,
} from "./facilities";
import { indexFor, shareIndex } from "./indexes";
import { itemAt } from "./lifecycle";
import { productionPlan } from "./planning";
import { lines } from "./portfolio";
import { validateSelection } from "./productTrade";
import type { ProductSelection } from "./productSelection";
import {
  isTrade,
  tradePoints,
  type Game,
  type Person,
  type Role,
  type Task,
  type Unit,
} from "./types";

/** Planning-room data is not a Game or an executable Command. */
export type PlanningScope = {
  world: string;
  company: "home" | number;
  name: string;
};
export type PlanningEmployee = { id: number; name: string };
export type PlanningHire = {
  key: string;
  name: string;
  role: Role;
  ability: number;
  salary: number; // 万円/週
};
export type PlanningUnit = {
  key: string;
  name: string;
  role: Role;
  staff: string[]; // employee:<id> or hire:<key>
  department?: number;
  facilityLine?: LineSize;
  task?: Task | null;
  // Planned quantities with no identified counterparty: memo only, not a Task.
  unconfirmedTrade?: { item: number; count: number }[];
};
export type PlanningEquipment = { key: string; size: LineSize; count: number };
export type ProductIdea = {
  key: string;
  category: number;
  name: string;
  price?: number;
  launchWeek?: number;
  notes?: string;
};
type PlanningItem = {
  name: string;
  own: boolean;
  category?: string;
  mat: boolean;
};
export type PlanningScenario = {
  version: 1;
  id: string;
  name: string;
  scope: PlanningScope;
  baselineWeek: number;
  employees: PlanningEmployee[];
  hires: PlanningHire[];
  units: PlanningUnit[];
  groups: Group[];
  additions: PlanningEquipment[];
  ideas: ProductIdea[];
  items: Record<number, PlanningItem>;
  peerNames: string[]; // NPC IDs; final entry is the player's home sentinel at capture.
  notes: string;
};
export const planningLimits = {
  scenarios: 20,
  hires: 500,
  units: 1000,
  equipmentRows: 300,
  ideas: 100,
  storageChars: 1_000_000,
};
export const employeeKey = (id: number) => "employee:" + id;
export const hireKey = (key: string) => "hire:" + key;

export function planningScope(g: Game): PlanningScope {
  const id = g.controlledId ?? g.companies.length;
  return {
    world: g.id,
    company: id === g.companies.length ? "home" : id,
    name: g.name,
  };
}
export function samePlanningScope(a: PlanningScope, b: PlanningScope) {
  return a.world === b.world && a.company === b.company && a.name === b.name;
}
function itemIdentity(p: Game["items"][number]): PlanningItem {
  return { name: p.name, own: !!p.own, category: p.category, mat: !!p.mat };
}
export function capturePlanningScenario(
  g: Game,
  id: string,
  name: string,
): PlanningScenario {
  const groups = g.economy.groups.map(
    ({ name, division, children, manager }) => ({
      name,
      division,
      children: children.slice(),
      manager,
    }),
  );
  return {
    version: 1,
    id,
    name,
    scope: planningScope(g),
    baselineWeek: g.week,
    employees: g.people.flatMap((p, i) =>
      p.hired ? [{ id: i, name: p.name }] : [],
    ),
    hires: [],
    units: g.units
      .map((u, i) => ({
        key: "unit:" + i,
        name: u.name,
        role: u.role,
        staff: u.ids.map(employeeKey),
        department: groups.findIndex(
          (a) => !a.division && a.children.includes(i),
        ),
        facilityLine: u.facilityLine,
        task: structuredClone(u.task ?? u.vacancy ?? null),
      }))
      .map((u) => ({
        ...u,
        department: u.department < 0 ? undefined : u.department,
      })),
    groups,
    additions: [],
    ideas: [],
    items: Object.fromEntries(
      g.items.flatMap((p, i) => (p ? [[i, itemIdentity(p)]] : [])),
    ),
    peerNames: [...g.companies.map((c) => c.name), g.homeView?.name ?? g.name],
    notes: "",
  };
}
export function clonePlanningScenario(
  s: PlanningScenario,
  id: string,
  name: string,
) {
  return { ...structuredClone(s), id, name };
}
const integer = (x: number, low: number, high: number) =>
  Number.isSafeInteger(x) && x >= low && x <= high;
const validRole = (x: number): x is Role => integer(x, 0, 6);
const title = (s: string) =>
  typeof s === "string" && s.trim().length > 0 && s.length <= 120;
function records(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
/** Bounds local JSON before calculation. Semantic errors are reported by the projection. */
export function isPlanningScenario(value: unknown): value is PlanningScenario {
  if (!records(value)) return false;
  const s = value as unknown as PlanningScenario;
  return (
    s.version === 1 &&
    title(s.id) &&
    title(s.name) &&
    records(s.scope) &&
    typeof s.scope.world === "string" &&
    title(s.scope.name) &&
    (s.scope.company === "home" ||
      integer(s.scope.company, 0, Number.MAX_SAFE_INTEGER)) &&
    integer(s.baselineWeek, 1, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(s.employees) &&
    s.employees.every(
      (p) =>
        records(p) &&
        integer(p.id, 0, Number.MAX_SAFE_INTEGER) &&
        title(p.name),
    ) &&
    Array.isArray(s.hires) &&
    s.hires.length <= planningLimits.hires &&
    s.hires.every(
      (p) =>
        records(p) &&
        title(p.key) &&
        title(p.name) &&
        validRole(p.role) &&
        integer(p.ability, 0, 100) &&
        integer(p.salary, 1, 100),
    ) &&
    Array.isArray(s.units) &&
    s.units.length <= planningLimits.units &&
    s.units.every(
      (u) =>
        records(u) &&
        title(u.key) &&
        title(u.name) &&
        validRole(u.role) &&
        Array.isArray(u.staff) &&
        u.staff.every((k) => typeof k === "string") &&
        (u.department == null ||
          integer(u.department, 0, Number.MAX_SAFE_INTEGER)) &&
        (u.facilityLine == null ||
          u.facilityLine === "small" ||
          u.facilityLine === "large") &&
        (u.task == null || (records(u.task) && u.task.role === u.role)) &&
        (u.unconfirmedTrade == null ||
          ((u.role === 2 || u.role === 6) &&
            Array.isArray(u.unconfirmedTrade) &&
            u.unconfirmedTrade.every(
              (t) =>
                records(t) &&
                integer(t.item, 0, Number.MAX_SAFE_INTEGER) &&
                integer(t.count, 1, 999),
            ))),
    ) &&
    Array.isArray(s.groups) &&
    s.groups.every(
      (a) =>
        records(a) &&
        title(a.name) &&
        typeof a.division === "boolean" &&
        Array.isArray(a.children) &&
        a.children.every((i) => integer(i, 0, Number.MAX_SAFE_INTEGER)) &&
        (a.manager === null || integer(a.manager, 0, Number.MAX_SAFE_INTEGER)),
    ) &&
    Array.isArray(s.additions) &&
    s.additions.length <= planningLimits.equipmentRows &&
    s.additions.every(
      (a) =>
        records(a) &&
        title(a.key) &&
        (a.size === "small" || a.size === "large") &&
        integer(a.count, 1, 99),
    ) &&
    Array.isArray(s.ideas) &&
    s.ideas.length <= planningLimits.ideas &&
    s.ideas.every(
      (p) =>
        records(p) &&
        title(p.key) &&
        title(p.name) &&
        integer(p.category, 0, Number.MAX_SAFE_INTEGER) &&
        (p.price == null || integer(p.price, 1, 999999)) &&
        (p.launchWeek == null ||
          integer(p.launchWeek, 1, Number.MAX_SAFE_INTEGER)) &&
        (p.notes == null ||
          (typeof p.notes === "string" && p.notes.length <= 2000)),
    ) &&
    records(s.items) &&
    Object.values(s.items).every(
      (p) =>
        records(p) &&
        title(p.name) &&
        typeof p.own === "boolean" &&
        typeof p.mat === "boolean" &&
        (p.category == null || typeof p.category === "string"),
    ) &&
    Array.isArray(s.peerNames) &&
    s.peerNames.length > 0 &&
    s.peerNames.every(title) &&
    typeof s.notes === "string" &&
    s.notes.length <= 4000
  );
}

export type PlanIssue = { severity: "error" | "warning"; message: string };
function syntheticProfile(role: Role): Game["economy"]["profiles"][number] {
  return {
    age: 25,
    management: 60,
    aptitude: 60,
    personality: "協調型",
    diligence: 60,
    preference: role,
    sense: 60,
    growth: 60,
    motivation: 75,
    loyalty: 55,
    satisfaction: 75,
    knowledge: 60,
    experience: 0,
    tradeWeeks: [0, 0],
    employer: null,
    job: role,
    assignments: [],
    career: [],
    revealed: [role],
    former: false,
    retired: false,
    founder: "",
  };
}
type Projection = { view: Game; investment: number; issues: PlanIssue[] };
function projection(g: Game, s: PlanningScenario): Projection | PlanIssue[] {
  const issues: PlanIssue[] = [];
  const error = (message: string) =>
    issues.push({ severity: "error", message });
  const warn = (message: string) =>
    issues.push({ severity: "warning", message });
  if (!isPlanningScenario(s))
    return [{ severity: "error", message: "計画データ形式が不正です" }];
  if (!samePlanningScope(s.scope, planningScope(g)))
    return [
      { severity: "error", message: "計画対象の世界・会社が一致しません" },
    ];
  if (s.baselineWeek !== g.week)
    warn("基準週が異なります。現在の在庫・資金・取引を使った再試算です。");
  const people = g.people.slice();
  const profiles = g.economy.profiles.slice();
  const staff = new Map<string, { id: number; role?: Role }>();
  for (const p of s.employees) {
    const real = g.people[p.id];
    if (!real?.hired || real.name !== p.name) {
      error(p.name + "：現在の在籍・本人情報を確認してください");
      continue;
    }
    if (staff.has(employeeKey(p.id)))
      error(p.name + "：従業員参照が重複しています");
    staff.set(employeeKey(p.id), { id: p.id });
  }
  const added = g.people.reduce(
    (n, p, id) => n + Number(p.hired === true && !staff.has(employeeKey(id))),
    0,
  );
  if (added)
    warn(
      "基準後に増えた在籍者 " + added + " 人は未配置ですが、給与は含みます。",
    );
  for (const h of s.hires) {
    const key = hireKey(h.key);
    if (staff.has(key)) {
      error(h.name + "：仮人員が重複しています");
      continue;
    }
    const id = people.length;
    const p: Person = {
      name: h.name,
      gender: "female",
      skills: Array.from({ length: 7 }, (_, i) =>
        i === h.role ? h.ability : 0,
      ),
      salary: h.salary,
      hired: true,
      known: true,
    };
    staff.set(key, { id, role: h.role });
    people.push(p);
    profiles.push(syntheticProfile(h.role));
  }
  const groups = s.groups.map(({ name, division, children, manager }) => ({
    name,
    division,
    children: division ? children.slice() : [],
    manager,
  }));
  const managers = new Set<number>();
  const departments = new Set<number>();
  for (const a of groups) {
    if (a.manager != null) {
      if (!staff.has(employeeKey(a.manager)) || managers.has(a.manager))
        error(a.name + "：管理職が不在または重複しています");
      managers.add(a.manager);
    }
    for (const d of a.children) {
      if (!groups[d] || groups[d].division || departments.has(d))
        error(a.name + "：事業部の配下を確認してください");
      departments.add(d);
    }
  }

  // Home is a moving sentinel when NPCs found companies. Never treat a newly
  // founded NPC as the saved player's home reference.
  const oldHome = s.peerNames.length - 1;
  const home = g.companies.length;
  function peer(id: number) {
    if (!integer(id, 0, oldHome))
      throw Error("取引先・製造元を確認してください");
    if (id === oldHome) {
      if (s.peerNames[id] !== (g.homeView?.name ?? g.name))
        throw Error("本社参照が変わっています");
      return home;
    }
    if (g.companies[id]?.name !== s.peerNames[id])
      throw Error("取引先・製造元の参照が変わっています");
    return id;
  }
  function item(id: number) {
    const before = s.items[id];
    const current = g.items[id];
    if (
      !before ||
      !current ||
      !integer(id, 0, g.items.length - 1) ||
      before.name !== current.name ||
      before.own !== !!current.own ||
      before.mat !== !!current.mat ||
      before.category !== current.category
    )
      throw Error("品目参照が変わっています");
    return current;
  }
  function selection(
    id: number,
    x: ProductSelection | undefined,
  ): ProductSelection | undefined {
    if (x == null || x.kind === "category") return x;
    if (x.kind !== "maker" && x.kind !== "product")
      throw Error("製品指定を確認してください");
    const next: ProductSelection =
      x.kind === "maker"
        ? { ...x, company: peer(x.company) }
        : { ...x, ref: { ...x.ref, company: peer(x.ref.company) } };
    if (next.kind === "product" && !itemAt(g, next.ref))
      throw Error("指定製品が見つかりません");
    validateSelection(g, id, next);
    return next;
  }
  const own = g.controlledId ?? home;
  const occupied = new Set<number>(managers);
  const keys = new Set<string>();
  const contractIds = new Set<number>();
  const units: Unit[] = [];
  for (const u of s.units) {
    if (keys.has(u.key)) error(u.name + "：ユニットが重複しています");
    keys.add(u.key);
    const ids: number[] = [];
    for (const key of u.staff) {
      const p = staff.get(key);
      if (!p || occupied.has(p.id) || (p.role != null && p.role !== u.role)) {
        error(u.name + "：人員の未確認・重複配置・仮職種の不一致があります");
        continue;
      }
      occupied.add(p.id);
      ids.push(p.id);
    }
    if (u.department != null) {
      const a = groups[u.department];
      if (!a || a.division) error(u.name + "：所属部署が見つかりません");
      else a.children.push(units.length);
    }
    const task = structuredClone(u.task ?? null);
    const confirmed = new Set(lines(task).map((t) => t.item));
    for (const t of u.unconfirmedTrade ?? [])
      try {
        const p = item(t.item);
        if (confirmed.has(t.item) || (u.role === 6 && p.own))
          throw Error("取扱品目の重複、または自社製品の仕入です");
        confirmed.add(t.item);
      } catch (e) {
        error(u.name + "：" + (e instanceof Error ? e.message : String(e)));
      }
    if (task)
      try {
        if (task.role !== u.role) throw Error("職種と割当が異なります");
        if (task.role === 1 || task.role === 0) {
          const p = item(task.item);
          if (task.role === 1) {
            if (!p.mat && !p.own)
              throw Error("生産対象は素材または自社製品です");
            if (
              [task.target, task.stock].some(
                (n) => n != null && !integer(n, 0, 999),
              )
            )
              throw Error("生産・在庫目標は0〜999個です");
          }
        } else if (isTrade(task)) {
          const rows = lines(task);
          if (new Set(rows.map((t) => t.item)).size !== rows.length)
            throw Error("取扱品目が重複しています");
          for (const t of rows) {
            const p = item(t.item);
            if (
              t.role !== u.role ||
              (t.role === 6) !== t.buy ||
              (t.buy && p.own) ||
              !integer(t.count, 1, 999) ||
              (t.safety != null &&
                (t.role !== 6 ||
                  (t.safety !== "auto" && !integer(t.safety, 0, 9999)))) ||
              (t.priceLimit != null &&
                !integer(t.priceLimit, 1, Number.MAX_SAFE_INTEGER))
            )
              throw Error("取引数量・方向・安全在庫・価格を確認してください");
            t.company = peer(t.company);
            t.backups = t.backups?.map(peer);
            const peers = [t.company, ...(t.backups ?? [])];
            if (
              peers.includes(own) ||
              peers.length > 3 ||
              new Set(peers).size !== peers.length
            )
              throw Error("取引先は別企業3社までです");
            t.selection = selection(t.item, t.selection);
            if (t.contractId != null) {
              const d = g.economy.contracts.find((c) => c.id === t.contractId);
              const relevant =
                d &&
                (d.status === "active" || d.status === "pending") &&
                (t.buy
                  ? d.buyer === own &&
                    d.seller === t.company &&
                    d.item === t.item
                  : d.seller === own &&
                    d.buyer === t.company &&
                    d.sku === t.item);
              if (!relevant) {
                warn(
                  u.name +
                    "：保存時の契約が現在と異なります。契約分は現状の契約一覧で算出します。",
                );
                delete t.contractId;
              } else {
                if (contractIds.has(t.contractId))
                  throw Error("同一契約の担当が重複しています");
                contractIds.add(t.contractId);
                if (t.count < d.count)
                  throw Error("週目標が現在の契約数量を下回ります");
              }
            }
          }
        } else if (task.role === 3) {
          if (
            !Array.isArray(task.list) ||
            new Set(task.list).size !== task.list.length ||
            !integer(task.rate, 1, Number.MAX_SAFE_INTEGER)
          )
            throw Error("店舗の品揃え・価格倍率を確認してください");
          for (const i of task.list)
            if (item(i).mat) throw Error("素材は小売できません");
          for (const [i, choices] of Object.entries(task.selections ?? {})) {
            if (!task.list.includes(+i) || !Array.isArray(choices))
              throw Error("品揃えの製品指定を確認してください");
            task.selections![+i] = choices.map((choice) =>
              selection(+i, choice)!,
            );
          }
        } else if (task.role === 5 && task.mode === 0) item(task.item);
      } catch (e) {
        error(u.name + "：" + (e instanceof Error ? e.message : String(e)));
      }
    units.push({
      name: u.name,
      role: u.role,
      ids,
      facilityLine: u.facilityLine,
      task: ids.length ? task : null,
      vacancy: ids.length ? undefined : (task ?? undefined),
    });
  }
  for (const p of s.ideas)
    try {
      if (item(p.category).own || item(p.category).mat)
        throw Error("新製品は消費財カテゴリを選びます");
    } catch (e) {
      error(p.name + "：" + (e instanceof Error ? e.message : String(e)));
    }

  // Use copied accounting data, including actual equipment. Installing fictional
  // assets never calls the real equipment command or mutates its ledger.
  const book = structuredClone(g.book ?? playerBook(g));
  const capacities = new Map(
    [...holdings(book)].map(([key, a]) => [key, a.capacity]),
  );
  const types = new Set([retail, ...g.items.map((p) => facility(p))]);
  let investment = 0;
  for (const a of s.additions) {
    if (!types.has(a.key)) {
      error(a.key + "：設備種別が不明です");
      continue;
    }
    const lot = packageFor(a.key, a.size === "large");
    const cap = (capacities.get(a.key) ?? 0) + lot.capacity * a.count;
    if (cap > FACILITY_CAPACITY_LIMIT) {
      error(a.key + "：設備能力の上限を超えています");
      continue;
    }
    capacities.set(a.key, cap);
    for (let i = 0; i < a.count; i++) {
      investment += lot.cost;
      post(book, A.Plant, A.Cash, lot.cost);
      book.equipment.push([lot.cost, lot.life, { ...lot }]);
    }
  }
  if (investment > g.cash) warn("仮設備を購入するための初期資金が不足します。");
  if (issues.some((i) => i.severity === "error")) return issues;
  const view: Game = {
    ...g,
    cash: g.cash - investment,
    book,
    units,
    people,
    economy: { ...g.economy, groups, profiles },
  };
  // Markets and external companies are unchanged, including the real workforce
  // indexes. Synthetic people have no NPC employer. Reuse the observed index.
  shareIndex(view, indexFor(g));
  return { view, investment, issues };
}

export type PlanningItemRow = {
  item: number;
  inventory: number;
  productionCapacity: number;
  production: number;
  stockTarget: number;
  consumption: number;
  need: number;
  contractedIn: number;
  contractedOut: number;
  procurement: number;
  salesTarget: number;
  retailCapacity: number;
  unconfirmedProcurement: number;
  unconfirmedSales: number;
  uncoveredBeforeSpot: number;
  uncoveredAfterSpot: number;
};
export type PlanningUnitRow = {
  key: string;
  ability: number;
  people: number;
  capacity: number;
  production: number;
  retailCapacity: Record<number, number>;
  tradePoints: number;
};

/** Simple unchanged-rate fixed expense, not future simulated cash or profit.
 * Investment, one-off activities, operating, purchases, sales and tax omitted. */
export function recurringPlanCost(
  finance: Pick<
    ReturnType<typeof cashPlan>,
    "wages" | "maintenance" | "interest"
  >,
) {
  const week = finance.wages + finance.maintenance + finance.interest;
  return { week, quarter: week * 13, year: week * 52 };
}

function calculate(g: Game, s: PlanningScenario, p: Projection) {
  const { view, investment, issues } = p;
  const plan = productionPlan(view);
  const finance = cashPlan(view);
  const retailTotals = new Map<number, number>();
  for (const counts of plan.storeUnits.values())
    for (const [id, n] of counts)
      retailTotals.set(id, (retailTotals.get(id) ?? 0) + n);
  const unconfirmed = {
    2: new Map<number, number>(),
    6: new Map<number, number>(),
  };
  for (const u of s.units)
    if (u.role === 2 || u.role === 6)
      for (const t of u.unconfirmedTrade ?? [])
        unconfirmed[u.role].set(
          t.item,
          (unconfirmed[u.role].get(t.item) ?? 0) + t.count,
        );
  const ownProduction = new Map<number, number>();
  const flows: { from: number; to: number; quantity: number }[] = [];
  for (const [id, n] of plan.planned) {
    const item = g.items[id];
    for (const m of materials(item))
      flows.push({ from: m.id, to: id, quantity: n * m.count });
    const base = item.own
      ? g.items.findIndex((p) => p && !p.own && p.name === item.category)
      : id;
    if (base < 0) continue;
    const free = Math.max(0, n - (plan.sales.get(id) ?? 0));
    ownProduction.set(base, (ownProduction.get(base) ?? 0) + free);
  }
  const ids = new Set<number>([
    ...plan.capacity.keys(),
    ...plan.needs.keys(),
    ...plan.routes.keys(),
    ...plan.sales.keys(),
    ...plan.buys.keys(),
    ...retailTotals.keys(),
    ...unconfirmed[2].keys(),
    ...unconfirmed[6].keys(),
  ]);
  // Keep zero-capacity/empty units visible as active planning nodes as well.
  for (const u of s.units) {
    const t = u.task;
    if (!t) continue;
    if (isTrade(t)) for (const r of lines(t)) ids.add(r.item);
    else if (t.role === 3) for (const i of t.list) ids.add(i);
    else if (t.role === 1) ids.add(t.item);
  }
  const rows: PlanningItemRow[] = [...ids]
    .sort((a, b) => a - b)
    .map((id) => {
      const item = g.items[id];
      const need = plan.needs.get(id) ?? 0;
      const contractedIn = plan.buys.get(id) ?? 0;
      const procurement = plan.orders.get(id) ?? 0;
      const uncoveredBeforeSpot = Math.max(
        0,
        need - inputQty(view, id) - contractedIn - (ownProduction.get(id) ?? 0),
      );
      return {
        item: id,
        inventory: item.qty ?? 0,
        productionCapacity: plan.capacity.get(id) ?? 0,
        production: plan.planned.get(id) ?? 0,
        stockTarget: plan.targets.get(id) ?? 0,
        consumption: plan.consumption.get(id) ?? 0,
        need,
        contractedIn,
        contractedOut: plan.sales.get(id) ?? 0,
        procurement,
        salesTarget: plan.routes.get(id) ?? 0,
        retailCapacity: retailTotals.get(id) ?? 0,
        unconfirmedProcurement: unconfirmed[6].get(id) ?? 0,
        unconfirmedSales: unconfirmed[2].get(id) ?? 0,
        uncoveredBeforeSpot,
        uncoveredAfterSpot: Math.max(0, uncoveredBeforeSpot - procurement),
      };
    });
  const units: PlanningUnitRow[] = view.units.map((u, i) => ({
    key: s.units[i].key,
    ability: skill(view, u),
    people: u.ids.length,
    capacity: plan.output.get(u) ?? 0,
    production: plan.limits.get(u) ?? 0,
    retailCapacity: Object.fromEntries(plan.storeUnits.get(u) ?? []),
    tradePoints:
      u.ids.length && (u.role === 2 || u.role === 6)
        ? tradePoints(skill(view, u))
        : 0,
  }));
  return {
    investment,
    cashAfterInvestment: view.cash,
    finance,
    recurring: recurringPlanCost(finance),
    flows,
    rows,
    units,
    issues,
    employees: view.people.reduce((n, p) => n + Number(p.hired === true), 0),
    hypotheticalEmployees: s.hires.length,
  };
}
export type PlanningEstimate = ReturnType<typeof calculate>;

/** The result consists of detached numeric summaries, never a Game to execute.
 * No calls to advance, apply, RNG, live save or dispatch.
 * Production and procurement are plans; actual sales/contract deliveries are
 * not guaranteed. Cash forecast omits uncertain retail/spot income and tax. */
export function estimatePlanningScenario(
  g: Game,
  s: PlanningScenario,
):
  | { ok: true; estimate: PlanningEstimate }
  | { ok: false; issues: PlanIssue[] } {
  try {
    const p = projection(g, s);
    return Array.isArray(p)
      ? { ok: false, issues: p }
      : { ok: true, estimate: calculate(g, s, p) };
  } catch (e) {
    return {
      ok: false,
      issues: [
        {
          severity: "error",
          message: e instanceof Error ? e.message : String(e),
        },
      ],
    };
  }
}
