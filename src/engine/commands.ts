import { A, invest, openBook, playerBook, playerPost } from "./accounting";
import { upgradeMarkets, upgradeCatalog } from "./exchange";
import { syncStaff, join, personnel, organize, type Action } from "./careers";
import { genderFor, managerOf, initialize, ipo, type Group } from "./economy";
import type { Game, Task, Role, Unit } from "./types";
import { roles } from "./catalog";
import { canTrade } from "./partners";
export function assign(g: Game, u: Unit, t: Task) {
  if (!u.ids.length) throw Error("先にメンバーを配属してください");
  if (u.task) throw Error("先に割当を解除してください");
  if (t.role !== u.role) throw Error("部門が異なります");
  if (t.role === 2 && t.buy && g.items[t.item].own)
    throw Error("自社製品は仕入れできません");
  if (t.role === 2 && !canTrade(g, t.item, t.company, !!t.buy))
    throw Error("この取引先は指定された品目を取り扱っていません");
  if (
    t.role === 0 &&
    !g.items[t.item].own &&
    (!t.name ||
      g.items.some((p) => p.name === t.name) ||
      g.units.some((x) => x.task?.role === 0 && x.task.name === t.name))
  )
    throw Error("製品名を確認してください");
  if (t.role === 1 && !g.items[t.item].mat && !g.items[t.item].own)
    throw Error("自社製品を指定してください");
  if (t.role === 3 && !t.list.length) throw Error("商品を選択してください");
  u.task = { ...t };
  u.status = "次週から稼働";
}
export type Command =
  | { type: "invest" | "dividend" }
  | { type: "hire"; id: number; salary?: number; job?: number }
  | { type: "ipo" }
  | { type: "lender"; id: number }
  | { type: "person"; id: number; action: Action; value?: number }
  | { type: "group"; index: number; group: Group }
  | { type: "bank"; amount: number }
  | { type: "move"; department: boolean; index: number; parent: number | null }
  | {
      type: "team";
      parent?: number;
      index?: number;
      name: string;
      role: Role;
      ids: number[];
    }
  | { type: "editTask"; index: number; task: Task }
  | { type: "assign"; index: number; task: Task }
  | { type: "deleteTeam"; index: number }
  | { type: "release"; index: number };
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
export function apply(state: Game, c: Command): Game {
  const g: Game = {
    ...state,
    economy: { ...state.economy },
    units: state.units.map((u) => ({ ...u, ids: [...u.ids] })),
  };
  if (c.type === "ipo")
    g.economy.investors = state.economy.investors.map((i) => ({ ...i }));
  if (
    c.type === "team" ||
    c.type === "person" ||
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
          ? c.group.manager == null
            ? []
            : [c.group.manager]
          : [c.id];
    for (const id of affected) {
      g.people[id] = { ...state.people[id] };
      g.economy.profiles[id] = structuredClone(state.economy.profiles[id]);
    }
  }
  if (g.book?.failed) throw Error("倒産した会社は操作できません");
  if (["ipo", "bank", "invest", "dividend"].includes(c.type))
    g.book = structuredClone(state.book ?? playerBook(state));
  switch (c.type) {
    case "hire":
      join(
        g,
        c.id,
        c.salary ?? g.people[c.id].salary,
        c.job ?? g.economy.profiles[c.id].preference,
      );
      break;
    case "invest": {
      const b = g.book!;
      if (g.cash < 260 || b.equipment.length >= 5)
        throw Error("資金不足または設備上限です");
      invest(b, 260);
      g.cash = b.balance[A.Cash];
      break;
    }
    case "dividend": {
      const b = g.book!;
      if (
        !g.economy.listed ||
        g.cash < 10 ||
        -b.balance[A.Retained] - b.delta[A.Dividend] < 10
      )
        throw Error("配当には上場、利益剰余金と現金が必要です");
      playerPost(g, A.Dividend, A.Cash, 10);
      g.economy.investors = g.economy.investors.map((i) => ({ ...i }));
      const shareholders = g.economy.investors.filter((i) => i.shares > 0);
      const shares = shareholders.reduce((n, i) => n + i.shares, 0);
      let left = 10;
      shareholders.forEach((i, j) => {
        const amount =
          j === shareholders.length - 1
            ? left
            : Math.floor((10 * i.shares) / shares);
        i.budget += amount;
        left -= amount;
      });
      break;
    }
    case "ipo":
      ipo(g);
      break;
    case "person":
      personnel(g, c.id, c.action, c.value ?? -1);
      break;
    case "group":
      organize(g, c.index, c.group);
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
        if (old.role === 0 && old.item === task.item)
          task.progress = old.progress;
      }
      if (
        task.role === 2 &&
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
      if (!u && c.parent != null)
        relocate(g, false, g.units.length - 1, c.parent);
      syncStaff(u ?? g.units.at(-1)!);
      c.ids.forEach((id) => {
        if (g.economy.profiles[id].career.length >= 40)
          g.economy.profiles[id].career.splice(1, 1);
        if (g.people[id].unit !== name)
          g.economy.profiles[id].career.push(
            "第" + g.week + "週 " + name + " 配属",
          );
        g.people[id].unit = name;
      });
    }
  }
  return g;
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
  g.seed ??= parseInt(g.id.slice(0, 8), 16) >>> 0;
  for (const u of g.units) {
    syncStaff(u);
    if (u.task) u.task.role = u.role;
  }
  if (!g.economy) {
    upgradeCatalog(g);
    return initialize(g);
  }
  g.people.forEach((p, i) => (p.gender ??= genderFor(i)));
  upgradeMarkets(g);
  for (const f of g.economy.firms) {
    const plant = Math.min(Math.floor(f.assets / 2), f.plants * 1040);
    f.book ??= openBook(f.assets - plant, f.debt, 0, plant);
  }
  return g;
}
