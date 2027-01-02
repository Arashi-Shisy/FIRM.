import { requirePlayableMoneyWorld } from "./money";
import { auditFieldStaffWorld } from "./fieldStaff";
import { auditFacilityCohortWorld } from "./facilityCohorts";
import { recordRecruitmentMilestone } from "./careerMilestones";
import { migrateLegacyNeutral } from "./workSpecialization";
import { migrateCareerExperience } from "./careerExperience";
import { validateSelection, selectionKey } from "./productTrade";
import {
  invalidateProposals,
  delegationCommand,
  delegateWeek,
  type DelegationCommand,
} from "./delegation";
import { setOrgPlan, type OrgPlan } from "./orgManagement";
import { guidanceOrder, type GuidanceCommand } from "./disclosure";
import {
  groupAction,
  revoke,
  directView,
  type GroupCommand,
} from "./groupControl";
import { syncGroup } from "./consolidation";
import { prepareStockIndex } from "./stockIndex";
import { installInvestorUniverse } from "./investors";
import { lines, pack } from "./portfolio";
import { migratePublicityHistory } from "./publicity";
import { isTrade } from "./types";
import { propose, respond, type Response, type Terms, live } from "./contracts";
import {
  automaticSize,
  install,
  dispose,
  fitOpening,
  keyFor,
  migrateFacilityFees,
  configureFacilityLine,
  facilityAllocation,
  type LineSize,
} from "./facilities";
import { restoreExecutives } from "./executives";
import { maxPerformance, restoreTechnology } from "./design";
import {
  changeSalary,
  salaryReviewPlan,
  type SalaryPolicy,
} from "./salaryReview";
import { matchesExperience } from "./recruitmentCriteria";
import { migratePlans, recruitment, summary, seeking } from "./recruitment";
import { commandNews } from "./news";
import { migrateLife, strategy, available, type Strategy } from "./lifecycle";
import { initializeStocks, stockOrder, type StockCommand } from "./stocks";
import { initializeBusinesses, firmState } from "./business";
import {
  assets,
  A,
  buyEquipment,
  openBook,
  playerBook,
  playerPost,
} from "./accounting";
import { upgradeMarkets, upgradeCatalog } from "./exchange";
import { syncStaff, join, personnel, organize, type Action } from "./careers";
import { genderFor, managerOf, initialize, type Group } from "./economy";
import type { Game, Task, Role, Unit } from "./types";
import { roles } from "./catalog";
import { canTrade } from "./partners";
export function assign(g: Game, u: Unit, t: Task) {
  if (t.role === 5 && t.mode === 0 && (!g.items[t.item] || g.items[t.item].mat))
    throw Error("広告の対象製品を選択してください");
  if (t.role === 0 && t.predecessor != null) {
    const parent = g.items[t.predecessor];
    if (
      !parent?.own ||
      (parent.life?.launch != null && parent.launched == null) ||
      parent.category !== g.items[t.item]?.name ||
      g.items[t.item].own
    )
      throw Error("後継製品は同じカテゴリを選んでください");
  }
  if (
    (t.role === 3 ? t.list : t.item != null ? [t.item] : []).some(
      (i) => !g.items[i] || !available(g.items[i], t),
    )
  )
    throw Error("終了した製品は割り当てられません");
  if (!u.ids.length) throw Error("先にメンバーを配属してください");
  if (u.task) throw Error("先に割当を解除してください");
  if (t.role !== u.role) throw Error("部門が異なります");
  if (
    t.role === 0 &&
    ((t.investment != null &&
      (!Number.isInteger(t.investment) ||
        t.investment < 4 ||
        t.investment > 100)) ||
      (t.goal != null &&
        (!Number.isInteger(t.goal) || t.goal < 1 || t.goal > maxPerformance)) ||
      (t.prepareLaunch != null &&
        (typeof t.prepareLaunch !== "boolean" ||
          (t.prepareLaunch && g.items[t.item].own))) ||
      ![0, 1, 2].includes(t.effort ?? 1) ||
      !Number.isInteger(t.focus ?? 0) ||
      Math.abs(t.focus ?? 0) > 5)
  )
    throw Error("開発方針を確認してください");
  if (
    t.role === 5 &&
    (!Number.isInteger(t.budget ?? 5) ||
      (t.budget ?? 5) < 1 ||
      (t.budget ?? 5) > 100 ||
      !Number.isInteger(t.duration ?? 1) ||
      (t.duration ?? 1) < 1 ||
      (t.duration ?? 1) > 52)
  )
    throw Error("広報予算は1〜100万円、期間は1〜52週です");
  if (isTrade(t)) {
    validateSelection(g, t.item, t.selection);
    if (t.more != null) throw Error("品目は1件ずつ追加してください");
    if (
      t.safety != null &&
      (!t.buy ||
        (t.safety !== "auto" &&
          (!Number.isSafeInteger(t.safety) || t.safety < 0 || t.safety > 9999)))
    )
      throw Error("安全在庫は自動または0〜9999個です");
    if ((t.role === 6) !== !!t.buy)
      throw Error("仕入は調達、卸売は営業を選んでください");
    const peers = [t.company, ...(t.backups ?? [])];
    if (peers.length > 3 || new Set(peers).size !== peers.length)
      throw Error("取引先は取扱可能な別々の企業を最大3社まで指定してください");
    if (
      peers.some(
        (i) => !Number.isInteger(i) || !canTrade(g, t.item, i, !!t.buy),
      )
    )
      throw Error("この取引先は指定された品目を取り扱っていません");
    if (
      t.priceLimit != null &&
      (!Number.isSafeInteger(t.priceLimit) || t.priceLimit < 1)
    )
      throw Error("取引価格の制限を確認してください");
  }
  if (isTrade(t) && t.buy && g.items[t.item].own)
    throw Error("自社製品は仕入れできません");
  if (
    isTrade(t) &&
    (!Number.isInteger(t.count) || t.count < 1 || t.count > 999)
  )
    throw Error("週次数量は1〜999個です");
  if (
    t.role === 0 &&
    !g.items[t.item].own &&
    (!t.name ||
      g.items.some((p) => p.name === t.name) ||
      g.units.some((x) => x.task?.role === 0 && x.task.name === t.name))
  )
    throw Error("製品名を確認してください");
  if (
    t.role === 1 &&
    [t.target, t.stock].some(
      (n) => n !== undefined && (!Number.isInteger(n) || n < 0 || n > 999),
    )
  )
    throw Error("生産目標・目標在庫は0〜999個です");
  if (t.role === 1 && !g.items[t.item].mat && !g.items[t.item].own)
    throw Error("自社製品を指定してください");
  if (t.role === 3) {
    if (!t.list.length) throw Error("商品を選択してください");
    if (t.selections != null) {
      if (typeof t.selections !== "object" || Array.isArray(t.selections))
        throw Error("店舗の品揃えを確認してください");
      for (const [key, filters] of Object.entries(t.selections)) {
        const item = Number(key);
        if (
          !t.list.includes(item) ||
          g.items[item]?.own ||
          g.items[item]?.mat ||
          !Array.isArray(filters) ||
          !filters.length ||
          filters.some(
            (s) => !s || (s.kind !== "maker" && s.kind !== "product"),
          )
        )
          throw Error("店舗の品揃えを確認してください");
        for (const s of filters) validateSelection(g, item, s);
        if (new Set(filters.map(selectionKey)).size !== filters.length)
          throw Error("同じ製品・製造元は一度だけ指定してください");
      }
    }
  }
  delete u.trades;
  delete u.vacancy;
  if (t.role === 4 && t.campaign) {
    const { mode, job, goal, pay, target } = t.campaign;
    if (mode === 2 && (target == null || g.people[target]?.hired))
      throw Error("他社の人材を指名してください");
    u.task = recruitment(
      g,
      mode,
      job,
      mode === 0 ? 1 : goal,
      pay,
      target,
      t.campaign.shares,
      t.campaign.criteria,
      mode === 0,
    );
  } else
    u.task = isTrade(t)
      ? {
          ...t,
          ...(t.backups ? { backups: t.backups.slice() } : {}),
          ...(t.selection ? { selection: structuredClone(t.selection) } : {}),
        }
      : t.role === 3
        ? {
            ...t,
            list: [...t.list],
            ...(t.selections
              ? { selections: structuredClone(t.selections) }
              : {}),
          }
        : { ...t };
  u.status = "次週から稼働";
}
type LocalCommand =
  | Strategy
  | Response
  | { type: "invest"; key?: string; large?: boolean }
  | { type: "dispose"; key: string; large?: boolean }
  | {
      type: "facilityLine";
      index: number;
      size: LineSize | null;
      buy?: boolean;
    }
  | {
      type: "hire";
      id: number;
      campaign?: number;
      salary?: number;
      job?: number;
    }
  | { type: "lender"; id: number }
  | { type: "person"; id: number; action: Action; value?: number }
  | {
      type: "salaryReview";
      policy: SalaryPolicy;
      expected: { id: number; before: number; after: number }[];
    }
  | { type: "group"; index: number; group: Group }
  | { type: "orgPlan"; index: number; plan: OrgPlan; allocate?: boolean }
  | { type: "bank"; amount: number }
  | { type: "move"; department: boolean; index: number; parent: number | null }
  | {
      type: "team";
      copyLine?: number;
      buy?: boolean;
      parent?: number;
      index?: number;
      name: string;
      role: Role;
      ids: number[];
    }
  | {
      type: "editTask";
      line?: number;
      index: number;
      task: Task;
      terms?: Terms;
      install?: "small" | "large";
    }
  | {
      type: "assign";
      index: number;
      task: Task;
      terms?: Terms;
      install?: "small" | "large";
    }
  | { type: "deleteTeam"; index: number }
  | { type: "release"; index: number; line?: number };
function relocate(
  g: Game,
  department: boolean,
  index: number,
  parent: number | null,
) {
  const { groups } = g.economy;
  if (
    !Number.isInteger(index) ||
    (department ? groups[index]?.division !== false : !g.units[index])
  )
    throw Error("移動対象を確認してください");
  if (
    parent !== null &&
    (!Number.isInteger(parent) || groups[parent]?.division !== department)
  )
    throw Error("移動先の階層が違います");
  g.economy.groups = groups.map((a, i) => {
    if (a.division !== department) return a;
    if (parent === i)
      return a.children.includes(index)
        ? a
        : { ...a, children: [...a.children, index] };
    return a.children.includes(index)
      ? { ...a, children: a.children.filter((x) => x !== index) }
      : a;
  });
}
// Project the selected company's roster only on interactive commands.
export type Command =
  | DelegationCommand
  | GuidanceCommand
  | LocalCommand
  | StockCommand
  | GroupCommand;
function financial(c: Command): c is StockCommand {
  return [
    "acquire",
    "ipo",
    "issue",
    "buyback",
    "cancel",
    "dividend",
    "split",
    "merge",
    "buy",
    "sell",
  ].includes(c.type);
}
export function apply(state: Game, c: Command): Game {
  requirePlayableMoneyWorld(state);
  if (c.type === "guidance") {
    const view = directView(state);
    return guidanceOrder(state, view.controlledId ?? state.companies.length, c);
  }
  if (c.type === "groupAction") return groupAction(state, c);
  const focus = state.group?.focus;
  if (focus != null && !financial(c)) {
    directView(state);
    const projected = { ...state, controlledId: focus };
    const next = commandNews(projected, executeCommand(projected, c), c);
    next.controlledId = state.companies.length;
    return next;
  }
  const next = commandNews(state, executeCommand(state, c), c);
  if (financial(c) && next.controlledId === next.companies.length) {
    if (state.group) {
      next.economy.firms = next.economy.firms.map((f, i) =>
        state.group?.basis[i]
          ? {
              ...f,
              business: {
                ...f.business!,
                inventory: structuredClone(f.business!.inventory),
              },
            }
          : f,
      );
    }
    syncGroup(next);
    revoke(next);
  }
  return next;
}
export function planDelegation(g: Game) {
  delegateWeek(g, executeCommand);
}
function executeCommand(
  state: Game,
  c: LocalCommand | StockCommand | DelegationCommand,
): Game {
  if (c.type === "delegation" || c.type === "orgReview")
    return delegationCommand(state, c, executeCommand);
  if (financial(c)) return stockOrder(state, c);
  if (c.type === "hire" && state.industrial && !seeking(state, c.id))
    throw Error("在籍者は採用ユニットで交渉してください");
  const id = state.controlledId ?? state.companies.length;
  if (id === state.companies.length) return applyLocal(state, c);
  const f = state.economy.firms[id];
  if (!f?.business || f.book.failed != null)
    throw Error("経営対象を確認してください");
  const b = f.business;
  if (c.type === "hire") {
    const draft = structuredClone(state);
    if (c.campaign != null) {
      const u = draft.economy.firms[id].business!.units[c.campaign];
      const a = u?.task?.role === 4 ? u.task.campaign : undefined;
      if (
        !a ||
        a.mode !== 0 ||
        a.result ||
        !a.offers.includes(c.id) ||
        !seeking(draft, c.id) ||
        !matchesExperience(
          draft,
          c.id,
          a.job as import("./types").Role,
          a.criteria,
        )
      )
        throw Error("応募状況が変わりました");
      const hired = c.id;
      a.hires.push(hired);
      a.offers = a.offers.filter((i) => i !== hired);
      a.openEnded = true;
      u.status = summary(a);
      c = { ...c, job: a.job, salary: a.pay };
    }
    join(
      draft,
      c.id,
      c.salary ?? draft.people[c.id].salary,
      c.job ?? draft.economy.profiles[c.id].preference,
      id,
    );
    if (c.campaign != null) {
      const u = draft.economy.firms[id].business!.units[c.campaign];
      if (u.task?.role === 4 && u.task.campaign)
        recordRecruitmentMilestone(
          draft,
          u,
          u.task.campaign,
          draft.companies[id].name,
          true,
        );
    }
    return draft;
  }
  const view = firmState(state, id);
  const units = new Map<number, string>();
  for (const u of b.units) for (const i of u.ids) units.set(i, u.name);
  const known = new Set(b.known);
  view.people = state.people.map((p, i) => ({
    ...p,
    hired:
      view.economy.profiles[i].employer === id &&
      view.economy.profiles[i].executive == null,
    unit: units.get(i) ?? null,
    known: known.has(i),
  }));
  if (
    (c.type === "assign" || c.type === "editTask") &&
    isTrade(c.task) &&
    [c.task.company, ...(c.task.backups ?? [])].includes(id)
  )
    throw Error("自社とは取引できません");
  const result = applyLocal(view, c),
    e = result.economy;
  const firms = state.economy.firms.slice();
  const business = {
    ...b,
    units: result.units,
    groups: e.groups,
    bank: e.bank,
    known: result.people.flatMap((p, i) => (p.known ? [i] : [])),
  };

  if (c.type === "product") {
    business.inventory = { ...b.inventory, [c.item]: result.items[c.item] };
    const prior = result.items[c.item].life?.predecessor;
    if (c.action === "launch" && prior != null && result.items[prior])
      business.inventory[prior] = result.items[prior];
  }
  firms[id] = {
    ...f,
    business,
    book: result.book!,
    debt: result.debt,
    assets: assets(result.book!.balance),
  };
  return {
    ...state,
    people: state.people.map((p, i) =>
      p.salary === result.people[i].salary
        ? p
        : { ...p, salary: result.people[i].salary },
    ),
    economy: {
      ...state.economy,
      firms,
      contracts: e.contracts,
      sequence: e.sequence,
      profiles: e.profiles,
    },
  };
}
function applyLocal(state: Game, c: LocalCommand): Game {
  // Reuse single-line validation and negotiation. Reassemble only after success.
  if (c.type === "editTask" || c.type === "release") {
    const unit = state.units[c.index];
    const rows = lines(unit?.task);
    const pos = c.line ?? 0;
    if (c.line != null || (rows.length > 1 && c.type === "editTask")) {
      if (
        !rows.length ||
        !Number.isInteger(pos) ||
        pos < 0 ||
        pos > rows.length ||
        (pos === rows.length && c.type === "release")
      )
        throw Error("対象の取引品目がありません");
      if (c.type === "editTask") {
        const next = c.task;
        if (
          !isTrade(next) ||
          rows.some((t, i) => i !== pos && t.item === next.item)
        )
          throw Error("同一品目は重複登録できません");
      }
      const units = state.units.slice();
      units[c.index] = { ...unit, task: rows[pos] ? pack([rows[pos]]) : null };
      const result = applyLocal(
        { ...state, units },
        c.type === "release"
          ? { type: "release", index: c.index }
          : {
              type: pos === rows.length ? "assign" : "editTask",
              index: c.index,
              task: c.task,
              terms: c.terms,
            },
      );
      const changed = result.units[c.index];
      rows.splice(pos, 1, ...lines(changed.task));
      changed.task = pack(rows);
      if (changed.task) changed.status = "次週から変更";
      return result;
    }
  }
  const g: Game = {
    ...state,
    economy: { ...state.economy },
    units: state.units.map((u) => ({ ...u, ids: [...u.ids] })),
  };
  if (
    c.type === "team" ||
    c.type === "person" ||
    c.type === "salaryReview" ||
    c.type === "hire" ||
    c.type === "group"
  ) {
    g.economy.groups = state.economy.groups.map((a) => ({ ...a }));
    g.people = state.people.slice();
    g.economy.profiles = state.economy.profiles.slice();
    const affected =
      c.type === "team"
        ? c.ids.concat(c.index == null ? [] : state.units[c.index].ids)
        : c.type === "group"
          ? [c.group.manager, state.economy.groups[c.index]?.manager].filter(
              (id): id is number => id != null,
            )
          : c.type === "salaryReview"
            ? salaryReviewPlan(state, c.policy).map((row) => row.id)
            : [c.id];
    for (const id of affected) {
      g.people[id] = { ...state.people[id] };
      g.economy.profiles[id] = structuredClone(state.economy.profiles[id]);
    }
  }
  if (g.book?.failed) throw Error("倒産した会社は操作できません");
  if (c.type === "respond" || ("terms" in c && c.terms))
    g.economy.contracts = structuredClone(state.economy.contracts);
  if (
    "index" in c &&
    ["release", "deleteTeam", "editTask"].includes(c.type) &&
    c.index != null
  ) {
    const t = g.units[c.index]?.task ?? g.units[c.index]?.vacancy;
    if (
      lines(t).some(
        (row) =>
          row.contractId &&
          g.economy.contracts.some((d) => d.id === row.contractId && live(d)),
      )
    )
      throw Error("商談・履行中です。契約一覧を確認してください");
  }
  if (
    (c.type === "team" && c.copyLine != null) ||
    c.type === "bank" ||
    c.type === "invest" ||
    c.type === "dispose" ||
    c.type === "facilityLine" ||
    ("install" in c && c.install)
  )
    g.book = structuredClone(state.book ?? playerBook(state));
  switch (c.type) {
    case "hire": {
      let offer = c;
      if (c.campaign != null) {
        const u = g.units[c.campaign],
          t = u?.task;
        if (
          t?.role !== 4 ||
          !t.campaign ||
          t.campaign.mode !== 0 ||
          t.campaign.result ||
          !t.campaign.offers.includes(c.id) ||
          !seeking(g, c.id) ||
          !matchesExperience(
            g,
            c.id,
            t.campaign.job as import("./types").Role,
            t.campaign.criteria,
          )
        )
          throw Error("応募状況が変わりました");
        const a = structuredClone(t.campaign);
        offer = { ...c, job: a.job, salary: a.pay };
        a.hires.push(c.id);
        a.offers = a.offers.filter((i) => i !== c.id);
        a.openEnded = true;
        u.task = { ...t, campaign: a };
        u.status = summary(a);
      }
      const source = g.economy.profiles[c.id].employer;
      if (source != null) {
        g.economy.firms = state.economy.firms.slice();
        const f = state.economy.firms[source];
        g.economy.firms[source] = {
          ...f,
          business: structuredClone(f.business),
        };
      }
      join(
        g,
        c.id,
        offer.salary ?? g.people[c.id].salary,
        offer.job ?? g.economy.profiles[c.id].preference,
      );
      if (c.campaign != null) {
        const u = g.units[c.campaign];
        if (u.task?.role === 4 && u.task.campaign)
          recordRecruitmentMilestone(g, u, u.task.campaign, g.name, true);
      }
      break;
    }
    case "invest": {
      if (c.key !== undefined) install(g, c.key, c.large);
      else buyEquipment(g);
      break;
    }
    case "dispose": {
      const a = facilityAllocation(g);
      const index = a.shared?.find((i) => {
        const s = g.book?.equipment[i]?.[2];
        return s?.key === c.key && s.capacity > 10 === !!c.large;
      });
      if (a.shared && index == null)
        throw Error("専用設備の割当を解除してから売却してください");
      dispose(g, c.key, c.large, index);
      break;
    }
    case "facilityLine":
      configureFacilityLine(g, g.units[c.index], c.size, c.buy);
      break;
    case "respond":
      respond(g, c);
      break;
    case "product":
      g.items = state.items.slice();
      strategy(g, c);
      break;
    case "person":
      personnel(g, c.id, c.action, c.value ?? -1);
      break;
    case "salaryReview": {
      const plan = salaryReviewPlan(g, c.policy);
      if (
        !plan.length ||
        !Array.isArray(c.expected) ||
        c.expected.length !== plan.length ||
        plan.some(
          (row, i) =>
            row.id !== c.expected[i]?.id ||
            row.before !== c.expected[i]?.before ||
            row.after !== c.expected[i]?.after,
        )
      )
        throw Error("給与見直しの対象や金額が変わりました");
      for (const row of plan) changeSalary(g, row.id, row.after, row.merit);
      break;
    }
    case "group":
      organize(g, c.index, c.group);
      break;
    case "orgPlan":
      setOrgPlan(g, c.index, c.plan, c.allocate);
      break;
    case "lender":
      if (!g.debt) g.economy.bank = c.id;
      break;
    case "bank":
      if (
        !Number.isInteger(c.amount) ||
        g.debt + c.amount > 5000 ||
        g.debt + c.amount < 0 ||
        (c.amount < 0 && g.cash + c.amount < 0)
      )
        throw Error("金額を確認してください");
      if (c.amount > 0) playerPost(g, A.Cash, A.Loan, c.amount);
      else playerPost(g, A.Loan, A.Cash, -c.amount);
      break;
    case "release":
      delete g.units[c.index].vacancy;
      g.units[c.index].task = null;
      g.units[c.index].status = "待機中";
      break;
    case "editTask": {
      const unit = g.units[c.index],
        old = unit?.task;
      if (!old) throw Error("編集中の割当がありません");
      if (old.role === 0 && old.done)
        throw Error("完了した開発は編集できません");
      const task = { ...c.task };
      if (task.role === 0) {
        delete task.done;
        delete task.progress;
        delete task.abilityWork;
        delete task.project;
        delete task.started;
        delete task.contributors;
        if (
          old.role === 0 &&
          old.item === task.item &&
          old.predecessor === task.predecessor
        ) {
          if (old.project) task.project = old.project;
          if (old.started != null) task.started = old.started;
          if (old.contributors) task.contributors = old.contributors;
          if (old.progress != null) task.progress = old.progress;
          if (old.abilityWork != null) task.abilityWork = old.abilityWork;
        }
      }
      if (
        isTrade(task) &&
        (!Number.isInteger(task.count) || task.count < 1 || task.count > 999)
      )
        throw Error("週あたりの上限は1〜999個です");
      // Only the draft is changed. Validate the replacement with the same rules as a new assignment.
      unit.task = null;
      assign(g, unit, task);
      unit.status = "次週から変更";
      break;
    }
    case "assign":
      assign(g, g.units[c.index], c.task);
      break;
    case "deleteTeam": {
      const unit = g.units[c.index];
      if (!unit) throw Error("ユニットが見つかりません");
      g.people = state.people.slice();
      for (const id of unit.ids)
        g.people[id] = { ...state.people[id], unit: null };
      g.units.splice(c.index, 1);
      g.economy.groups = state.economy.groups.map((a) =>
        a.division
          ? a
          : {
              ...a,
              children: a.children
                .filter((id) => id !== c.index)
                .map((id) => (id > c.index ? id - 1 : id)),
            },
      );
      break;
    }
    case "move":
      relocate(g, c.department, c.index, c.parent);
      break;
    case "team": {
      const u = c.index == null ? undefined : g.units[c.index];
      if (
        new Set(c.ids).size !== c.ids.length ||
        c.ids.some(
          (id) =>
            !g.people[id]?.hired ||
            managerOf(g, id) ||
            (g.people[id].unit && !u?.ids.includes(id)),
        )
      )
        throw Error("未配属の従業員を選択してください");
      let name = c.name.trim();
      const taken = (n: string) => g.units.some((x) => x !== u && x.name === n);
      if (!name) {
        let k = 1;
        while (taken(roles[c.role] + " " + k)) k++;
        name = roles[c.role] + " " + k;
      }
      if (taken(name)) throw Error("同名のユニットがあります");
      if (u) {
        u.ids.forEach((id) => (g.people[id].unit = null));
        u.name = name;
        u.ids = c.ids;
      } else g.units.push({ role: c.role, name, ids: c.ids });
      if (c.copyLine != null) {
        const source = state.units[c.copyLine];
        if (c.index != null || source?.task?.role !== 1 || c.role !== 1)
          throw Error("複製する生産ラインを確認してください");
        const added = g.units.at(-1)!;
        assign(g, added, structuredClone(source.task));
        configureFacilityLine(g, added, source.facilityLine ?? "small", c.buy);
      }
      if (!u && c.parent != null)
        relocate(g, false, g.units.length - 1, c.parent);
      syncStaff(u ?? g.units.at(-1)!);
      c.ids.forEach((id) => {
        if (g.people[id].unit !== name)
          g.economy.profiles[id].career.push(
            "第" + g.week + "週 " + name + " 配属",
          );
        g.people[id].unit = name;
      });
    }
  }
  if (c.type === "assign" || c.type === "editTask") {
    const u = g.units[c.index];
    if (isTrade(c.task) && c.task.contractId != null)
      throw Error("契約一覧から操作してください");
    if (c.terms) propose(g, u, c.terms);
    const key = keyFor(g, u.task);
    if (key && c.install) {
      install(g, key, c.install === "large");
      u.facilityLine = c.install;
    } else if (key && c.type === "assign") u.facilityLine = automaticSize(g, u);
  }
  return invalidateProposals(state, g);
}
export function restore(value: unknown): Game {
  const g = structuredClone(value) as Game;
  if (
    !g?.id ||
    !Array.isArray(g.units) ||
    !Array.isArray(g.items) ||
    !Array.isArray(g.history)
  )
    throw Error("セーブデータを読み込めません");
  requirePlayableMoneyWorld(g);
  for (const firm of g.economy?.firms ?? [])
    requirePlayableMoneyWorld({ moneyUnit: g.moneyUnit, book: firm.book });
  auditFieldStaffWorld(g);
  auditFacilityCohortWorld(g);
  g.seed ??= parseInt(g.id.slice(0, 8), 16) >>> 0;
  const sixRoles = g.people.some((p) => p.skills.length === 6);
  for (const person of g.people) {
    if (person.skills.length === 6) person.skills.push(person.skills[2]);
    if (person.previousSkills?.length === 6)
      person.previousSkills.push(person.previousSkills[2]);
  }
  function migrateTrade(units: Unit[]) {
    for (const u of units) {
      for (const t of [u.task, u.vacancy]) {
        if (!t) continue;
        t.role ??= u.role;
        if (!isTrade(t) || !t.buy || t.role !== 2) continue;
        u.role = t.role = 6;
        if (!u.ids.length && t === u.task) u.vacancy = t;
        for (const id of u.ids) {
          const profile = g.economy?.profiles[id];
          if (!profile) continue;
          profile.job = 6;
          if (profile.preference === 2) profile.preference = 6;
          if (profile.revealed.includes(2) && !profile.revealed.includes(6))
            profile.revealed.push(6);
        }
      }
    }
  }
  migrateTrade(g.units);
  for (const u of g.units) {
    syncStaff(u);
    if (u.task) u.task.role = u.role;
  }
  if (!g.economy) {
    upgradeCatalog(g);
    const loaded = initialize(g, false);
    loaded.book ??= playerBook(loaded);
    fitOpening(loaded);
    migrateFacilityFees(loaded.book);
    migratePublicityHistory(loaded.publicity);
    migrateCareerExperience(loaded);
    migrateLegacyNeutral(loaded);
    return loaded;
  }
  g.people.forEach((p, i) => (p.gender ??= genderFor(i)));
  upgradeMarkets(g);
  for (const [i, f] of g.economy.firms.entries())
    if (f.business) {
      const units = f.business.units;
      migrateTrade(units);
      if (!sixRoles || i === g.controlledId) continue;
      // Existing staff or regular recruitment fill these openings. Never create employees during restore.
      for (const role of [2, 6] as const)
        for (const id of role === 2
          ? f.products
          : (g.companies[i].buys ?? [])) {
          if (
            units.some(
              (u) =>
                u.role === role &&
                (u.inbound === id || (u.task ?? u.vacancy)?.item === id),
            )
          )
            continue;
          units.push({
            role,
            inbound: id,
            ids: [],
            name: (role === 2 ? "法人営業 " : "調達 ") + g.items[id].name,
          });
        }
    }
  for (const profile of g.economy.profiles) {
    profile.assignments ??= [];
    profile.tradeWeeks ??= [0, 0];
  }
  for (const f of g.economy.firms) {
    const plant = Math.min(Math.floor(f.assets / 2), f.plants * 1040);
    if (!f.book) {
      const stock = Object.values(f.business?.inventory ?? {}).reduce(
        (n, p) => n + (p.book ?? 0),
        0,
      );
      f.book = openBook(f.assets - plant - stock, f.debt, stock, plant);
    }
  }
  for (const m of g.economy.markets) {
    if (!m || m.closes) continue;
    m.closes = [];
    m.history?.forEach((price, i) => {
      const w = g.week - m.history.length + i;
      if (w % 13 === 0) m.closes!.push([w, price]);
    });
  }
  initializeBusinesses(g);
  initializeStocks(g);
  prepareStockIndex(g);
  installInvestorUniverse(g, "restore");
  g.economy.capitalSeed ??= g.seed;
  const legacy = !g.economy.contracts;
  g.economy.contracts ??= [];
  if (legacy || g.book?.equipment.some((x) => !x[2])) {
    g.book ??= playerBook(g);
    fitOpening(g);
  }
  for (const [i, f] of g.economy.firms.entries())
    if (legacy || f.book.equipment.some((x) => !x[2]))
      fitOpening(firmState(g, i));
  migrateFacilityFees(g.book);
  migratePublicityHistory(g.publicity);
  for (const f of g.economy.firms) migrateFacilityFees(f.book);
  migrateLife(g);
  migratePlans(g.units, true);
  for (const f of g.economy.firms)
    if (f.business) migratePlans(f.business.units, !!f.business.direct);
  restoreTechnology(g, g.items);
  for (const f of g.economy.firms)
    if (f.business && !f.business.technology)
      restoreTechnology(f.business, Object.values(f.business.inventory));
  restoreExecutives(g);
  migrateCareerExperience(g);
  migrateLegacyNeutral(g);
  revoke(g);
  syncGroup(g, !g.group);
  return g;
}
