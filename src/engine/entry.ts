import type { Company } from "./business";
import { field, roles } from "./catalog";
import { live } from "./contracts";
import { candidates, choosePlan, type EntryPlan } from "./entryPlan";
import {
  automaticSize,
  spareLots,
  dispose,
  holdings,
  install,
} from "./facilities";
import type { Management } from "./management";
import { npcProductName } from "./naming";
import { staffPlan, vacant, availableCash } from "./workforce";
import { developmentLaunch } from "./npcLaunchOperations";
import { preparing } from "./lifecycle";
import type { Game, Task } from "./types";

export interface Entry {
  plan?: EntryPlan;
  stage:
    | "準備"
    | "開発"
    | "求人"
    | "販売"
    | "営業中"
    | "再建中"
    | "休眠"
    | "自主廃業";
  since: number;
  firstSale?: number;
  stalled: number;
  attempts: number;
  reason?:
    | "資金不足"
    | "人材不足"
    | "開発不振"
    | "設備不足"
    | "調達困難"
    | "販路不足"
    | "採算悪化";
  historical?: boolean;
  rebuilding?: boolean;
  review?: { week: number; sales: number; profit: number; expected: number };
  progress?: number;
  closing?: boolean;
}

export function committed(g: Game, id: number) {
  return g.economy.contracts.some(
    (d) => live(d) && (d.buyer === id || d.seller === id),
  );
}

function diagnose(c: Company, m: Management, entry: Entry): Entry["reason"] {
  const g = c.state,
    p = entry.plan;
  if (
    g.cash <
    Math.max(50, c.employees.reduce((n, i) => n + g.people[i].salary, 0) * 6)
  )
    return "資金不足";
  if (g.units.some(vacant)) return "人材不足";
  if (m.project) return "開発不振";
  if (p?.equipment.some((k) => !holdings(g.book).has(k))) return "設備不足";
  if (
    p?.sources.some(
      (s) =>
        !g.items[s.item].qty &&
        !m.observations?.some((r) => r.lines[s.item]?.bought),
    )
  )
    return "調達困難";
  if (!p || g.economy.firms[c.id].history.slice(-13).some((h) => h.sales))
    return "採算悪化";
  return "販路不足";
}

function prepare(
  c: Company,
  m: Management,
  entry: Entry,
  beforeFounding: boolean,
) {
  const g = c.state,
    p = entry.plan!,
    item = p.item,
    x = g.items[item],
    info = g.companies[c.id],
    f = g.economy.firms[c.id];
  function open(task: Task) {
    const role = task.role;
    let team = g.units.find(
      (u) =>
        u.role === role &&
        !u.task &&
        !u.vacancy &&
        !u.ids.length &&
        u.inbound == null,
    );
    if (!team) {
      team = { role, name: roles[role] + " " + (g.units.length + 1), ids: [] };
      g.units.push(team);
    }
    team.vacancy = task;
    if (role === 1 || role === 3) team.facilityLine = automaticSize(g, team);
  }
  let sku = item;
  if (p.mode === "製品製造") {
    if (!m.project) {
      const name = npcProductName(
        g.name,
        c.id,
        x.name,
        item,
        field(x),
        g.items,
      );
      m.project = { market: item, name };
      open({
        role: 0,
        item,
        name,
        effort: 0,
        label: x.name + " 開発",
        ...developmentLaunch(
          c,
          item,
          beforeFounding,
          availableCash(c, 0) - g.debt - p.budget.total,
          p.budget.reserve / 6,
        ),
      });
      entry.stage = "開発";
      m.events.push({
        week: g.week,
        text: x.name + "の開発担当を募集",
        market: item,
      });
      staffPlan(c, false);
      return;
    }
    sku = g.items.findIndex((a) => a.own && a.name === m.project!.name);
    if (sku < 0) return;
    delete m.project;
    for (const u of g.units)
      if (u.task?.role === 0 && u.task.done) {
        u.ids = [];
        u.task = null;
      }
  }
  if (g.cash < p.budget.plant + p.budget.purchases + p.budget.reserve) {
    entry.stage = "休眠";
    entry.reason = "資金不足";
    return;
  }
  for (const k of p.equipment) if (!spareLots(g, k)) install(g, k);
  if (p.mode === "小売" || p.mode === "卸売") info.channel = p.mode;
  else {
    delete info.channel;
    info.makes = f.products = [item];
    if (x.mat) g.items[sku] = { ...x };
    open({
      role: 1,
      item: sku,
      target: p.volume,
      stock: preparing(g.items[sku]) ? p.volume : p.volume * 2,
      label: x.name + " 生産",
    });
  }
  info.buys = p.sources.map((s) => s.item);
  for (const s of p.sources)
    open({
      role: 6,
      item: s.item,
      company: s.company,
      count: s.count * p.volume,
      buy: true,
      credit: true,
      label: g.items[s.item].name + " 仕入",
    });
  if (p.buyer != null)
    open({
      role: 2,
      item: sku,
      company: p.buyer,
      buy: false,
      credit: true,
      count: p.volume,
      label: x.name + " 卸売",
    });
  else
    open({
      role: 3,
      name: "新店" + g.week,
      list: [sku],
      rate: 115,
      label: x.name + " 販売",
    });
  entry.stage = "求人";
  m.events.push({
    week: g.week,
    text:
      x.name +
      "の" +
      p.mode +
      "を準備。" +
      p.roles.map((r) => roles[r]).join("・") +
      "を編成",
    market: item,
  });
  staffPlan(c, false);
}

// Run before ordinary expansion. Once revenue is booked, ordinary policy takes over.
export function enter(c: Company, m: Management, beforeFounding = false) {
  const g = c.state,
    f = g.economy.firms[c.id],
    week = g.week;
  const review = week % 13 === 0;
  if (!m.entry) {
    if (
      !review ||
      week < 13 ||
      m.project ||
      c.employees.length ||
      f.history.slice(-52).some((r) => r.sales) ||
      f.business!.groups.length ||
      committed(g, c.id) ||
      (f.foundedWeek != null && week <= f.foundedWeek)
    )
      return false;
    m.entry = {
      stage: "休眠",
      historical: true,
      since: week,
      stalled: 0,
      attempts: 0,
    };
  }
  const a = m.entry;
  if (review && week > a.since) {
    const rows = f.history.slice(-13);
    const sales = rows.reduce((s, h) => s + h.sales, 0),
      profit = rows.reduce((s, h) => s + h.profit, 0);
    a.review = { week, sales, profit, expected: (a.plan?.profit ?? 0) * 13 };
    const dev = g.units.find((u) => u.task?.role === 0 && !u.task.done)?.task;
    const progress = dev?.role === 0 ? (dev.progress ?? 0) : 0;
    const advancing =
      progress > (a.progress ?? 0) ||
      g.units.some(
        ({ task }) =>
          task?.role === 1 &&
          g.items[task.item].life?.launch?.scheduled != null,
      );
    a.progress = progress;
    const payroll = c.employees.reduce(
      (sum, id) => sum + g.people[id].salary,
      0,
    );
    const short = g.cash < payroll * 13 && profit < 0;
    if (
      advancing ||
      (sales && (profit >= 0 || (!short && g.cash > 6 * 13 * g.economy.wage)))
    ) {
      a.stalled = 0;
      delete a.reason;
    } else {
      a.stalled++;
      a.reason = short ? "資金不足" : diagnose(c, m, a);
    }
    if (
      (a.stalled >= 2 || (short && a.stalled > 0)) &&
      !advancing &&
      !committed(g, c.id) &&
      !f.business!.groups.length
    ) {
      a.stage = "再建中";
      a.rebuilding = true;
    }
  }
  if (a.stage === "営業中") return false;
  if (
    review &&
    (a.stage === "再建中" || a.stage === "休眠") &&
    !committed(g, c.id)
  ) {
    const available = g.cash - (f.business!.reserve ?? 0) - g.debt;
    const options = candidates(
      g,
      available,
      c.id,
      a.attempts > 0 || a.reason === "資金不足",
    );
    const workers =
      c.employees.filter((i) => g.economy.profiles[i].executive == null)
        .length +
      g.economy.profiles.filter(
        (p, i) =>
          !p.retired &&
          !p.founder &&
          p.executive == null &&
          p.employer == null &&
          !g.people[i].hired,
      ).length;
    const next = choosePlan(
      g,
      options.filter((o) => o.roles.length <= workers),
      f.ceo.person ?? m.founder,
      a.plan,
    );
    a.attempts++;
    m.events.push({
      week,
      text:
        "再建検討（" +
        (a.reason ?? "休眠") +
        "）。" +
        (next ? "事業転換へ" : "予算内で採算の合う事業なし"),
    });
    if (!next && a.stalled >= 4 && a.attempts >= 3 && !m.project) {
      a.closing = true;
      return true;
    }
    delete a.closing;
    for (const u of g.units) {
      u.ids = [];
      u.task = null;
      delete u.vacancy;
      delete u.inbound;
    }
    c.output.clear();
    g.companies[c.id].makes = f.products = [];
    g.companies[c.id].buys = [];
    delete g.companies[c.id].channel;
    delete m.project;
    for (const [, , s] of [...g.book!.equipment])
      if (s && !next?.equipment.includes(s.key))
        dispose(g, s.key, s.capacity > 10);
    if (!next) {
      a.stage = "休眠";
      delete a.rebuilding;
      staffPlan(
        c,
        true,
        g.cash <
          13 * c.employees.reduce((sum, id) => sum + g.people[id].salary, 0),
      );
      return true;
    }
    a.rebuilding = true;
    a.progress = 0;
    a.plan = next;
    a.since = week;
    a.stage = "準備";
    a.stalled = 0;
    m.specialty = field(g.items[next.item]);
    m.events.push({
      week,
      text:
        g.items[next.item].name +
        "の" +
        next.mode +
        "へ事業転換。週" +
        next.volume +
        "個を計画",
      market: next.item,
    });
  }
  if (a.stage === "準備" || a.stage === "開発")
    prepare(c, m, a, beforeFounding);
  if (
    a.stage === "求人" &&
    !g.units.some(vacant) &&
    !g.units.some((u) => u.task?.role === 1 && preparing(g.items[u.task.item]))
  ) {
    a.stage = "販売";
    m.events.push({
      week,
      text: g.items[a.plan!.item].name + "市場に参入。販売開始",
      market: a.plan!.item,
    });
  }
  return true;
}

export function recordEntry(
  m: Management | undefined,
  week: number,
  sales: number,
) {
  const a = m?.entry;
  if (!m || !a || sales <= 0 || a.stage === "営業中") return;
  m.events.push({
    week,
    text:
      a.firstSale == null && !a.historical
        ? "初売上を計上"
        : "再建後の売上を計上",
    market: a.plan?.item,
  });
  if (!a.historical) a.firstSale ??= week;
  a.stage = "営業中";
  a.stalled = 0;
  delete a.reason;
  delete a.rebuilding;
  delete a.closing;
}
