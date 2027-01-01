import type { Command } from "./commands";
import type { Game, Task } from "./types";
import { inputQty, materials, skill } from "./catalog";
import { lines } from "./portfolio";
import { offers } from "./partners";
import { productionPlan } from "./planning";
import { lineChoice } from "./facilities";
import { forecast } from "./design";
import { finished } from "./publicity";
import { seeking } from "./recruitment";
import {
  orgForecast,
  orgProducts,
  orgUnits,
  previewOrgAllocation,
} from "./orgManagement";
import { enabled, parentIndex, policyOf } from "./delegation";

export type Operation = Extract<
  Command,
  {
    type:
      "editTask" | "person" | "hire" | "facilityLine" | "assign" | "release";
  }
>;
interface Option {
  commands: Operation[];
  change: string;
  reason: string;
  effect: string;
  approval?: boolean;
  staff?: boolean;
  departments?: number[];
  equipment?: boolean;
  hire?: { goal: number; pay: number };
}
const edit = (index: number, task: Task, line?: number): Operation => ({
  type: "editTask",
  index,
  task,
  line,
});
function* transfers(g: Game, i: number, ids: number[]): Generator<Option> {
  const a = g.economy.groups[i],
    owner = (j: number) =>
      g.economy.groups.findIndex((b) => !b.division && b.children.includes(j));
  for (const dest of ids) {
    const u = g.units[dest];
    if (u.ids.length || (!u.vacancy && u.status !== "人員不足")) continue;
    const sources = ids.filter((j) => {
      const v = g.units[j];
      if (
        (owner(j) !== owner(dest)) !== a.division ||
        v.ids.length < 2 ||
        v.role !== u.role
      )
        return false;
      const from = owner(j);
      return (
        !a.division ||
        orgForecast(g, from).people > (g.economy.groups[from].plan?.people ?? 0)
      );
    });
    const fit = (id: number) =>
      g.people[id].skills[u.role] +
      Number(g.economy.profiles[id].job === u.role) * 20;
    const id = sources
      .flatMap((j) => g.units[j].ids)
      .sort((x, y) => fit(y) - fit(x))[0];
    if (id == null) continue;
    const from = owner(sources.find((j) => g.units[j].ids.includes(id))!);
    yield {
      commands: [{ type: "person", action: "異動", id, value: dest }],
      staff: true,
      departments: [from, owner(dest)],
      approval:
        a.division &&
        [from, owner(dest)].some(
          (j) => policyOf(g, j).mode !== "auto" || !policyOf(g, j).staffing,
        ),
      change: g.people[id].name + "　" + g.people[id].unit + " → " + u.name,
      reason: "同職種の複数人配置から欠員を補充",
      effect: u.vacancy ? "担当業務の再開" : "再割当可能な状態に復帰",
    };
  }
}
export function* candidates(g: Game, i: number): Generator<Option> {
  const a = g.economy.groups[i],
    manager = a.manager!,
    p = g.economy.profiles[manager],
    parent = g.economy.groups[parentIndex(g, i)];
  const ids = (
    a.division
      ? a.children.filter((j) => enabled(g, j)).flatMap((j) => orgUnits(g, j))
      : orgUnits(g, i)
  ).filter((j) => !g.units[j].manual);
  yield* transfers(g, i, ids);
  if (a.division || !ids.length) return;
  const now = orgForecast(g, i),
    budget = a.plan?.budget,
    excess = budget == null ? 0 : now.wages + now.activity - budget;
  const missed = [a, parent].some(
    (b) => b?.actual && b.actual.sales < (b.plan?.revenue ?? 0),
  );
  const plan = productionPlan(g);
  const priority = (j: number) =>
    g.people[manager].skills[g.units[j].role] +
    (g.units[j].role === p.preference ? 10 : 0);
  ids.sort((x, y) => priority(y) - priority(x));
  const tolerance =
    p.management +
      Math.min(p.experience, 52) +
      (p.personality === "指導型" ? 10 : 0) >=
    80
      ? 1
      : 2;
  for (const item of orgProducts(g, i)) {
    const x = g.items[item],
      goal = a.plan?.production?.find((r) => r.item === item),
      due = plan.sales.get(item) ?? 0;
    const all = g.units.flatMap((u, j) =>
      u.task?.role === 1 && u.task.item === item && u.ids.length ? [j] : [],
    );
    const own = all.filter((j) => ids.includes(j));
    if (!own.length) continue;
    const other = all
      .filter((j) => !own.includes(j))
      .reduce((s, j) => s + (plan.limits.get(g.units[j]) ?? 0), 0);
    const first = g.units[own[0]].task;
    if (first?.role !== 1) continue;
    const sold = Math.max(x.weekly?.sold ?? 0, a.actual?.sold[item] ?? 0);
    const stock = goal?.stock ?? first.stock;
    if (!goal && !sold && !due && stock == null) continue;
    const need =
      Math.max(due, (stock ?? sold * 2) - (x.qty ?? 0), sold) - other;
    const available = Math.min(
      ...materials(x).map((m) =>
        Math.floor(
          (inputQty(g, m.id) +
            (plan.buys.get(m.id) ?? 0) +
            (plan.orders.get(m.id) ?? 0) -
            g.units.reduce(
              (sum, u, j) =>
                sum +
                (u.task?.role === 1 && !own.includes(j)
                  ? (plan.limits.get(u) ?? 0) *
                    (materials(g.items[u.task.item]).find((v) => v.id === m.id)
                      ?.count ?? 0)
                  : 0),
              0,
            )) /
            m.count,
        ),
      ),
    );
    const fixed = all
      .filter((j) => a.children.includes(j) && !own.includes(j))
      .reduce((s, j) => s + (plan.limits.get(g.units[j]) ?? 0), 0);
    const quantity = Math.max(
      0,
      due - other,
      Math.min(available, goal ? goal.quantity - fixed : need),
    );
    const groups = g.economy.groups.slice();
    groups[i] = { ...a, children: own };
    const row = previewOrgAllocation(
      { ...g, economy: { ...g.economy, groups } },
      i,
      [{ item, quantity }],
    )[0];
    const commands: Operation[] = [],
      changes: string[] = [];
    for (const r of row.rows) {
      const u = g.units[r.index],
        t = u.task;
      if (t?.role !== 1) continue;
      const shared =
        all.length === own.length &&
        !g.units.some((v) => v.vacancy?.role === 1 && v.vacancy.item === item)
          ? stock
          : t.stock;
      if (
        shared === t.stock &&
        (t.target === r.quantity ||
          (!goal &&
            Math.abs((t.target ?? r.capacity) - r.quantity) < tolerance))
      )
        continue;
      changes.push(
        u.name +
          " 週産" +
          (t.target ?? "自動") +
          "→" +
          r.quantity +
          (shared !== t.stock
            ? " 在庫" + (t.stock ?? "自動") + "→" + shared
            : ""),
      );
      commands.push(edit(r.index, { ...t, target: r.quantity, stock: shared }));
    }
    if (commands.length)
      yield {
        commands,
        change: changes.join(" / "),
        reason:
          x.name +
          " 販売" +
          sold +
          "・契約" +
          due +
          "・在庫" +
          (x.qty ?? 0) +
          "・材料と設備を考慮",
        effect: "対象ライン合計 週" + row.allocated + "個を計画",
      };
    if (
      row.shortage > 0 &&
      a.actual &&
      (a.actual.production[item] ?? 0) >= row.capacity &&
      row.capacity > 0
    ) {
      for (const j of own) {
        const u = g.units[j],
          choice = lineChoice(g, u, "large");
        if (
          u.facilityLine !== "small" ||
          !choice ||
          (!choice.available && !choice.canBuy)
        )
          continue;
        yield {
          commands: [
            {
              type: "facilityLine",
              index: j,
              size: "large",
              buy: !choice.available,
            },
          ],
          equipment: true,
          change: u.name + " 小型 → 大型",
          reason: "能力不足 " + row.shortage + "個",
          effect: "専用設備 10→30pt。労働力・材料によって生産量は変動",
        };
      }
    }
  }
  for (const j of ids) {
    const u = g.units[j],
      t = u.task;
    if (!u.ids.length) continue;
    if (t?.role === 4 && t.campaign?.mode === 0 && !t.campaign.result) {
      const c = t.campaign,
        gap = (a.plan?.people ?? now.people) - now.people;
      if (gap <= 0 || c.hires.length >= c.goal) continue;
      const id = c.offers
        .filter((k) => seeking(g, k))
        .sort(
          (x, y) => g.people[y].skills[c.job] - g.people[x].skills[c.job],
        )[0];
      if (id != null)
        yield {
          commands: [{ type: "hire", id, campaign: j }],
          hire: c,
          change:
            u.name +
            " 応募中 → " +
            g.people[id].name +
            "を採用（週給" +
            c.pay +
            "万円）",
          reason: "目標まで" + gap + "名",
          effect: "未配属人員を1名確保",
        };
    }
    if (!t) continue;
    // A new theme always needs approval. Only replace an already completed project.
    if (t.role === 0 && t.done && missed) {
      const sku = g.items[t.item].own
        ? t.item
        : g.items.findIndex((x) => x.own && x.name === t.name);
      const x = g.items[sku];
      if (
        x &&
        x.life?.productionEnd == null &&
        !g.units.some(
          (v) => v.task?.role === 0 && !v.task.done && v.task.item === sku,
        )
      ) {
        const task: Task = {
          role: 0,
          item: sku,
          label: x.name + " 改良",
          effort: t.effort,
          focus: t.focus,
          investment: t.investment,
        };
        const spec = forecast(g, task, skill(g, u), u.ids.length);
        if (spec.q > x.q || spec.efficiency > (x.efficiency ?? 1))
          yield {
            commands: [
              { type: "release", index: j },
              { type: "assign", index: j, task },
            ],
            approval: true,
            change: u.name + " 開発完了 → " + task.label,
            reason: "売上未達。担当製品の競争力を見直し",
            effect: spec.weeks + "週後に性能" + x.q + "→" + spec.q + "を見込む",
          };
      }
    }
    if (
      (t.role === 0 && !t.done) ||
      (t.role === 5 && t.mode !== 2 && !finished(t))
    ) {
      const fee =
        t.role === 0
          ? forecast(g, t, skill(g, u), u.ids.length).fee
          : (t.budget ?? 5);
      const target =
        excess > 0
          ? Math.max(t.role === 0 ? 4 : 1, fee - excess)
          : missed && budget != null
            ? Math.min(100, fee - excess, fee + 5)
            : fee;
      if (target !== fee)
        yield {
          commands: [
            edit(
              j,
              t.role === 0
                ? { ...t, investment: target }
                : { ...t, budget: target },
            ),
          ],
          change: u.name + " 週額" + fee + "→" + target + "万円",
          reason: excess > 0 ? "運営予算超過" : "売上未達・予算に余裕",
          effect: excess > 0 ? "活動を継続して費用削減" : "既存活動の強化",
        };
    }
    if (t.role === 3 && u.retailSales?.week === g.week - 1) {
      const sales = t.list.reduce(
        (s, k) => s + (u.retailSales?.items[k]?.qty ?? 0),
        0,
      );
      const surplus = t.list.some(
        (k) => (g.items[k].qty ?? 0) > Math.max(3, sales * 2),
      );
      const profitable = t.list.every(
        (k) =>
          (g.items[k].weekly?.revenue ?? 0) >= (g.items[k].weekly?.cost ?? 0),
      );
      const rate =
        surplus && profitable && missed && t.rate > 100
          ? Math.max(100, t.rate - 3)
          : sales &&
              t.rate < 140 &&
              (!profitable || t.list.every((k) => !g.items[k].qty))
            ? Math.min(140, t.rate + 3)
            : t.rate;
      const add = ids
        .flatMap((k) => {
          const other = g.units[k].task;
          return other?.role === 3 ? other.list : [];
        })
        .find(
          (k) =>
            !t.list.includes(k) &&
            (g.items[k].qty ?? 0) > 3 &&
            g.items[k].life?.salesEnd == null,
        );
      const list =
        missed && add != null && t.list.length < 4 ? [...t.list, add] : t.list;
      if (rate !== t.rate || list !== t.list)
        yield {
          commands: [edit(j, { ...t, rate, list })],
          change:
            u.name +
            " 売価" +
            t.rate +
            "→" +
            rate +
            "%" +
            (list !== t.list ? "・" + g.items[add!].name + "を追加" : ""),
          reason:
            "前週販売" +
            sales +
            "個・" +
            (surplus ? "滞留在庫" : "在庫・粗利を確認"),
          effect: rate > t.rate ? "粗利の改善" : "販売機会の拡大",
          approval: list !== t.list,
        };
    }
    for (const [line, row] of lines(t).entries()) {
      if (row.contractId) continue;
      const x = g.items[row.item],
        recent = u.trades?.filter((d) => d.item === row.item) ?? [],
        done = recent.reduce((s, d) => s + d.count, 0);
      const qty = row.buy
        ? Math.max(
            0,
            (plan.needs.get(row.item) ?? 0) -
              inputQty(g, row.item) -
              (plan.buys.get(row.item) ?? 0),
          )
        : Math.max(0, (x.qty ?? 0) - (plan.sales.get(row.item) ?? 0));
      const others = g.units
        .flatMap((v) => lines(v.task))
        .filter(
          (r) =>
            r !== row &&
            r.item === row.item &&
            r.buy === row.buy &&
            !r.contractId,
        )
        .reduce((n, r) => n + r.count, 0);
      const count = Math.max(1, Math.min(999, qty - others));
      const peers = [row.company, ...(row.backups ?? [])];
      const backup =
        qty > done && done < row.count && peers.length < 3
          ? offers(
              g,
              row.item,
              row.buy,
              skill(g, u, row.item),
              count,
              row.margin,
            )
              .filter(
                (o) =>
                  !peers.includes(o.company) &&
                  o.accepted &&
                  o.capacity &&
                  o.staffing.candidates &&
                  (row.priceLimit == null ||
                    (row.buy
                      ? o.price <= row.priceLimit
                      : o.price >= row.priceLimit)),
              )
              .sort(
                (x, y) =>
                  (y.stability ?? 0) - (x.stability ?? 0) ||
                  y.frequency - x.frequency,
              )[0]
          : undefined;
      const oldMargin = row.margin ?? 20;
      const loss =
        !row.buy &&
        done > 0 &&
        recent.reduce((s, d) => s + d.amount, 0) < done * (x.cost ?? 0);
      const margin = loss
        ? Math.min(200, oldMargin + 5)
        : !row.buy && missed && qty > row.count && recent.length && !done
          ? Math.max(0, oldMargin - 5)
          : oldMargin;
      if (
        margin === oldMargin &&
        !backup &&
        Math.abs(count - row.count) < Math.max(tolerance, row.count * 0.2)
      )
        continue;
      const { more, ...single } = row;
      yield {
        commands: [
          edit(
            j,
            {
              ...single,
              count,
              margin: margin === oldMargin ? row.margin : margin,
              backups: backup
                ? [...peers.slice(1), backup.company]
                : row.backups,
            },
            line,
          ),
        ],
        change:
          u.name +
          " " +
          x.name +
          " " +
          row.count +
          "→" +
          count +
          "個" +
          (margin === oldMargin
            ? ""
            : "・目標利益率" + oldMargin + "→" + margin + "%") +
          (backup ? "・補完先 " + backup.name + "を追加" : ""),
        reason: "契約控除後の需給 " + qty + "個・前週成立 " + done + "個",
        effect: row.buy ? "不足と過剰仕入の抑制" : "余剰在庫の販売",
        approval:
          margin !== oldMargin ||
          !!backup ||
          Math.abs(count - row.count) > row.count / 2,
      };
    }
  }
}
