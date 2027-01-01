import { observedProductProfit, profitMaturity } from "./npcProductProfit";
import { employeeRoleFit } from "./personnelKnowledge";
import { unitCategories } from "./workSpecialization";
import { retailCapacity } from "./retailCoefficients";
import { productionCoefficient } from "./productionCoefficients";
import {
  growthOpportunity,
  increaseTradeTargets,
  reviewTradeTargets,
  planExpansion,
} from "./growth";
import { lines as tradeLines, pack } from "./portfolio";
import { makeCost } from "./sourcing";
import { A } from "./accounting";
import { activitySpending } from "./activitySpending";
import type { Company } from "./business";
import { preparing } from "./lifecycle";
import type { Contract, Desk } from "./contracts";
import { materials, roles, skill } from "./catalog";
import { throughput } from "./design";
import {
  automaticSize,
  spareLots,
  lineChoice,
  configureFacilityLine,
  laborOutput,
  facility,
  FACILITY_CAPACITY_LIMIT,
  holdings,
  install,
  loadFor,
  packageFor,
  retail,
  upkeep,
} from "./facilities";
import { indexFor } from "./indexes";
import { finished } from "./publicity";
import { tradePoints, isTrade, type Unit, type Game, type Task } from "./types";

export interface Workforce {
  observations?: { week: number; lines: Record<number, Activity> }[];
  targets?: Record<
    number,
    {
      volume: number;
      action: "拡大" | "維持" | "縮小" | "撤退";
      losses: number;
    }
  >;
  staffing?: {
    people: number;
    units: number;
    gap: number;
    graduates: number;
  }[];
  idleSince?: Record<number, number>;
  failures?: number;
  priceFloor?: number;
}

function empty() {
  return {
    sold: 0,
    revenue: 0,
    gross: 0,
    stock: 0,
    made: 0,
    planned: 0,
    capacity: 0,
    slots: 0,
    retail: 0,
    need: 0,
    bought: 0,
    due: 0,
    missed: 0,
    salesPoints: 0,
    buyPoints: 0,
    clients: 0,
    suppliers: 0,
    salesBlocked: 0,
    buyBlocked: 0,
    peerSales: 0,
    peerBuy: 0,
    material: 0,
    funds: 0,
    supply: 0,
    terms: 0,
  };
}
export type Activity = ReturnType<typeof empty>;
export function activity(c: Company, id: number) {
  const rows = (c.activity ??= new Map());
  let a = rows.get(id);
  if (!a) rows.set(id, (a = empty()));
  return a;
}
export function blocked(c: Company, id: number, role: 2 | 6, peer = false) {
  if (c.controller !== "policy") return;
  const a = activity(c, id);
  if (role === 2) a[peer ? "peerSales" : "salesBlocked"] = 1;
  else a[peer ? "peerBuy" : "buyBlocked"] = 1;
}

export function observe(
  c: Company,
  desks: Map<Unit, Desk>,
  contracts: Contract[],
) {
  const g = c.state,
    m = g.economy.firms[c.id].business!.management!,
    plan = c.plan!,
    lookup = indexFor(g);
  const items = new Set<number>();
  const market = (sku: number) =>
    g.items[sku].own ? lookup.categories.get(g.items[sku].category!)! : sku;
  for (const u of c.views ?? g.units) {
    const t = u.task;
    if (t?.role === 1) {
      items.add(t.item);
      const a = activity(c, market(t.item));
      a.capacity += plan.output.get(u) ?? 0;
      a.planned += plan.limits.get(u) ?? 0;
      if (u.status === "操業資金不足") a.funds = 1;
    }
    if (t?.role === 3)
      for (const sku of t.list) {
        items.add(sku);
        activity(c, market(sku)).slots += plan.storeUnits.get(u)?.get(sku) ?? 0;
      }
    const d = desks.get(u);
    if (d?.item != null) {
      const a = activity(c, d.item);
      if (u.role === 2) {
        a.salesPoints += u.usage?.[t?.item ?? -1] ?? u.managed ?? 0;
        a.clients += d.peers.size;
      } else {
        a.buyPoints += u.usage?.[t?.item ?? -1] ?? u.managed ?? 0;
        a.suppliers += d.peers.size;
      }
      if (isTrade(t)) items.add(t.item);
    }
  }
  for (const sku of items) {
    const x = g.items[sku],
      w = x.weekly,
      a = activity(c, market(sku));
    a.stock += x.qty ?? 0;
    a.sold += w?.sold ?? 0;
    a.revenue += w?.revenue ?? 0;
    a.gross += (w?.revenue ?? 0) - (w?.cost ?? 0);
    a.made += w?.made ?? 0;
  }
  for (const [id, n] of plan.needs) activity(c, id).need = n;
  for (const d of contracts) {
    const a = activity(c, d.item);
    if (d.seller === c.id) a.due += d.count;
    a.missed += d.count - (d.last ?? 0);
  }
  for (const a of c.activity?.values() ?? [])
    if (a.planned > a.made && !a.funds) a.material = 1;
  const rows = (m.observations ??= []);
  rows.push({ week: g.week, lines: Object.fromEntries(c.activity ?? []) });
  if (rows.length > 13) rows.shift();
}

export function weeklyFixed(c: Company) {
  const g = c.state;
  const payroll =
    c.employees.reduce((s, id) => s + g.people[id].salary, 0) +
    g.units.filter(vacant).length * g.economy.wage;
  const interest = Math.ceil(
    (g.debt * (g.economy.rate - 3 * g.economy.bank)) / 10000,
  );
  return payroll + interest + upkeep(g.book);
}
export function availableCash(c: Company, reserve: number) {
  const g = c.state,
    b = g.book!,
    spend = activitySpending(g);
  const buys = indexFor(g).contracts[c.id].reduce(
    (s, d) => s + (d.buyer === c.id ? d.price * d.count : 0),
    0,
  );
  return (
    g.cash +
    b.balance[A.Payable] -
    buys -
    Math.max(
      g.economy.firms[c.id]?.business?.reserve ?? 0,
      reserve * weeklyFixed(c),
    ) -
    spend.research -
    spend.advertising -
    spend.recruiting
  );
}

export function recruiting(units: Unit[], role: number) {
  return units.some((u) => {
    const t = u.task ?? u.vacancy;
    const a = t?.role === 4 ? t.campaign : undefined;
    return (
      a && !a.result && (a.mode === 1 ? !!a.shares?.[role] : a.job === role)
    );
  });
}
export const vacant = (u: Unit) =>
  !u.ids.length && (!!u.vacancy || u.inbound != null);
export function vacancyLoss(g: Game, company: number, u: Unit) {
  const b = g.economy.firms[company].business!,
    t = u.vacancy;
  const sku = t?.role === 3 ? t.list[0] : (t?.item ?? u.inbound);
  if (sku == null) return 0;
  const p = b.inventory[sku] ?? g.items[sku],
    lookup = indexFor(g);
  const id = p?.own ? lookup.categories.get(p.category!)! : sku;
  const row = b.management?.observations?.at(-1)?.lines[id];
  const due = lookup.contracts[company].reduce(
    (sum, d) =>
      sum +
      (d.item === id ||
      (u.role === 6 &&
        d.seller === company &&
        materials(b.inventory[d.sku] ?? g.items[d.item]).some(
          (m) => m.id === id,
        ))
        ? d.count * d.price
        : 0),
    0,
  );
  const lost =
    u.role === 6
      ? Math.max(0, (row?.need ?? 0) - (row?.bought ?? 0))
      : u.role === 2
        ? row?.stock
        : u.role === 1
          ? row?.capacity
          : row?.sold;
  return due + (lost ?? 1) * (g.economy.markets[id]?.average ?? 1);
}
export function openingsByLoss(g: Game, id: number, units: Unit[]) {
  const jobs = units.filter(vacant);
  return jobs.length < 2
    ? jobs
    : jobs
        .map((u) => ({ u, loss: vacancyLoss(g, id, u) }))
        .sort((a, b) => b.loss - a.loss)
        .map((x) => x.u);
}
function unassigned(c: Company) {
  const g = c.state,
    busy = new Set(g.units.flatMap((u) => u.ids));
  for (const a of g.economy.groups) if (a.manager != null) busy.add(a.manager);
  return c.employees.filter(
    (i) => !busy.has(i) && g.economy.profiles[i].executive == null,
  );
}
export function redeploy(c: Company, free = unassigned(c)) {
  const g = c.state;
  for (const u of openingsByLoss(g, c.id, g.units)) {
    if (!free.length) {
      const donor = g.units.find((v) => v.ids.length > 1 && v.role !== 0);
      if (!donor) break;
      free.push(donor.ids.pop()!);
    }
    const categories = unitCategories(g, u);
    const fit = (i: number) =>
      employeeRoleFit(g, c.id, i, u.role, categories) +
      (g.economy.profiles[i].job === u.role ? 20 : 0);
    const id = free.reduce((a, b) => (fit(a) >= fit(b) ? a : b));
    free.splice(free.indexOf(id), 1);
    u.ids.push(id);
    u.task = u.vacancy;
    delete u.vacancy;
    if (u.task?.role === 1 || u.task?.role === 2) {
      const sku = u.task.item,
        x = g.items[sku];
      if (!preparing(x))
        c.output.set(
          x.own ? indexFor(g).categories.get(x.category!)! : sku,
          sku,
        );
    }
    const m = g.economy.firms[c.id].business!.management;
    if (m?.idleSince) delete m.idleSince[id];
    if (m?.staffing)
      m.events.push({
        week: g.week,
        text: roles[u.role] + "の不足を補うため" + g.people[id].name + "を配属",
        people: [id],
      });
  }
}

export function staffPlan(c: Company, tight: boolean, suspend = false) {
  const g = c.state,
    m = g.economy.firms[c.id].business!.management!;
  for (const u of g.units) {
    if (u.task?.role === 5 && finished(u.task) && tight) u.task = null;
    if (u.task?.role === 0 && u.task.done && tight && !m.project) u.task = null;
    if (!u.task && !u.vacancy && u.inbound == null) u.ids = [];
  }
  if (g.units.some(vacant)) {
    // Redeploy genuinely idle staff before commissioning another search.
    const rows = m.observations ?? [];
    for (const u of g.units) {
      if (u.task?.role === 5 && finished(u.task)) {
        u.task = null;
        u.ids = [];
      }
      if (u.inbound == null || !u.ids.length || u.task || rows.length < 13)
        continue;
      const id = u.inbound;
      if (indexFor(g).contracts[c.id].some((d) => d.item === id)) continue;
      if (
        !g.units.some(
          (v) =>
            v !== u && v.role === u.role && v.ids.length && v.inbound === id,
        )
      )
        continue;
      if (
        rows.every(
          (r) =>
            (u.role === 2 ? r.lines[id]?.clients : r.lines[id]?.suppliers) ===
            0,
        )
      ) {
        delete u.inbound;
        u.ids = [];
      }
    }
  }
  redeploy(c);
  const idle: Record<number, number> = {};
  for (const i of unassigned(c)) {
    const since = m.idleSince?.[i] ?? g.week;
    if (!suspend && g.week - since < (tight ? 13 : 26)) {
      idle[i] = since;
      continue;
    }
    const p = g.economy.profiles[i];
    p.employer = null;
    p.career.push("第" + g.week + "週 " + g.name + " 事業縮小に伴い離職");
    c.employees.splice(c.employees.indexOf(i), 1);
    m.events.push({
      week: g.week,
      text: "再配置先がなく人員削減。" + g.people[i].name + "が退社",
      people: [i],
    });
  }
  m.idleSince = idle;
  updateStaffing(c, tight);
}
export function updateStaffing(c: Company, tight: boolean) {
  const g = c.state,
    m = g.economy.firms[c.id].business!.management!;
  m.staffing = roles.map((_, role) => {
    const teams = g.units.filter(
      (u) => u.role === role && (u.task || u.vacancy || u.inbound != null),
    );
    const gap = teams.filter(vacant).length;
    const retiring = teams
      .flatMap((u) => u.ids)
      .filter((i) => g.economy.profiles[i].age === 64).length;
    return {
      units: teams.length,
      people: teams.reduce((n, u) => n + u.ids.length, 0) + gap,
      gap,
      graduates:
        tight || role === 4
          ? 0
          : retiring + (gap && g.week % 52 >= 26 ? gap : 0),
    };
  });
}

function open(c: Company, role: 1 | 2 | 3 | 6, id: number, task?: Task) {
  const g = c.state;
  let team = g.units.find(
    (u) =>
      u.role === role &&
      !u.ids.length &&
      !u.task &&
      !u.vacancy &&
      u.inbound == null,
  );
  if (!team) {
    team = { role, ids: [], name: roles[role] + " " + (g.units.length + 1) };
    g.units.push(team);
  }
  if (task) {
    team.vacancy = task;
    if (role === 1 || role === 3) team.facilityLine = automaticSize(g, team);
  } else team.inbound = id;
}

export function quarterly(
  c: Company,
  reserve: number,
  record: (s: string) => void,
) {
  const g = c.state,
    f = g.economy.firms[c.id],
    m = f.business!.management!,
    lookup = indexFor(g);
  const rows = m.observations ?? [],
    wage = g.economy.wage;
  if (rows.length < 8) return;
  // Expand the workforce in steps. Existing vacancies and missed commitments come first.
  const canStaff = () => !g.units.some(vacant);
  const targets: NonNullable<Workforce["targets"]> = {};
  let spare = availableCash(c, reserve);
  const assets = holdings(g.book);
  let priceFloor = 0;
  const ids = new Set([...c.output.keys(), ...(g.companies[c.id].buys ?? [])]);
  for (const id of ids) {
    const sku = c.output.get(id) ?? id,
      x = g.items[sku],
      market = g.economy.markets[id];
    if (!market || !x || x.life?.salesEnd != null) continue;
    const weeks = rows.flatMap((r) => (r.lines[id] ? [r.lines[id]] : []));
    const n = weeks.length;
    if (n < 8) continue;
    const sum = empty();
    for (const w of weeks)
      for (const k of Object.keys(sum) as (keyof Activity)[]) sum[k] += w[k];
    const pending = g.units.filter(
      (u) =>
        (u.vacancy?.role === 1 && u.vacancy.item === sku) ||
        (u.vacancy?.role === 3 && u.vacancy.list.includes(sku)),
    );
    const lines = g.units.filter(
      (u) => u.task?.role === 1 && u.task.item === sku,
    );
    const shops = g.units.filter(
      (u) => u.task?.role === 3 && u.task.list.includes(sku),
    );
    const route = (u: Unit) =>
      tradeLines(u.task ?? u.vacancy).find((t) => t.item === sku);
    const desks = (role: number) =>
      g.units.filter((u) => u.role === role && (u.inbound === id || route(u)));
    const sales = desks(2),
      buys = desks(6);
    const contracts = lookup.contracts[c.id].filter((d) => d.item === id);
    const internal =
      x.mat &&
      sum.need > 0 &&
      g.units.some((u) => {
        if (
          u.task?.role !== 1 ||
          !materials(g.items[u.task.item]).some((p) => p.id === id)
        )
          return false;
        const downstream = g.items[u.task.item];
        const category = downstream.own
          ? lookup.categories.get(downstream.category!)
          : u.task.item;
        return (
          category != null &&
          rows.some(
            (r) =>
              (r.lines[category]?.planned ?? 0) > 0 ||
              (r.lines[category]?.made ?? 0) > 0,
          )
        );
      });
    const avg = sum.sold / n,
      margin = sum.gross / Math.max(1, sum.sold);
    const due = contracts.reduce(
      (s, d) => s + (d.seller === c.id ? d.count : 0),
      0,
    );
    const sellout = weeks.filter((w) => w.sold > 0 && w.stock <= 1).length;
    const shopFull = weeks.filter(
      (w) => w.slots > 0 && w.retail >= w.slots * 0.9,
    ).length;
    const base = Math.max(
      due,
      Math.ceil(avg),
      internal ? Math.ceil(sum.need / n) : 0,
    );
    const target: (typeof targets)[number] = {
      volume: base,
      action: "維持",
      losses: 0,
    };
    targets[id] = target;
    for (const [buy, teams] of [
      [true, buys],
      [false, sales],
    ] as const) {
      const staffed = teams.flatMap((u) =>
        u.ids.length && route(u) ? [route(u)!] : [],
      );
      reviewTradeTargets(
        staffed,
        weeks,
        buy,
        spare,
        market.average,
        contracts.reduce(
          (s, d) => s + ((buy ? d.buyer : d.seller) === c.id ? d.count : 0),
          0,
        ),
      );
    }
    // When several stores repeatedly exhaust incoming mass-produced stock,
    // let an existing desk order up to the observed selling slots. Keep
    // contracted rows intact and use another staffed portfolio for any gap.
    if (
      shops.length > 1 &&
      retailCapacity(1, x) > 1 &&
      g.companies[c.id].channel === "小売" &&
      sum.gross > 0 &&
      sum.funds < 3 &&
      weeks.filter((w) => w.retail > 0 && w.stock <= 1 && w.need > w.bought)
        .length >= 4
    ) {
      const rows = buys.flatMap((u) =>
        u.ids.length && route(u) ? [route(u)!] : [],
      );
      const slots = Math.min(
        999,
        Math.ceil(Math.max(sum.slots / n, weeks.at(-1)!.slots)),
      );
      const gap = slots - rows.reduce((s, t) => s + t.count, 0);
      if (gap > 0 && spare > gap * market.average * 2) {
        if (rows.some((t) => !t.contractId)) increaseTradeTargets(rows, slots);
        else if (rows.length) {
          const desk = g.units.find(
            (u) =>
              u.role === 6 &&
              u.ids.length &&
              !route(u) &&
              !u.vacancy &&
              u.inbound == null &&
              (u.managed ?? 0) + 2 <= tradePoints(skill(g, u)) &&
              tradeLines(u.task).length < 3,
          );
          if (desk) {
            desk.task = pack([
              ...tradeLines(desk.task),
              {
                role: 6,
                item: sku,
                buy: true,
                company: -1,
                count: gap,
                credit: true,
                label: x.name + " 補完仕入",
              },
            ]);
            record(x.name + "の店舗欠品に対し別の調達担当で補完");
          }
        }
      }
    }
    const costs = [...lines, ...shops, ...sales, ...buys].reduce(
      (s, u) =>
        s +
        u.ids.reduce((v, i) => v + g.people[i].salary, 0) /
          (u.task?.role === 3
            ? u.task.list.length
            : Math.max(1, tradeLines(u.task).length)),
      0,
    );
    // Recover observed labour costs in the asking rate, within the normal competitive range.
    if (
      sum.sold > 0 &&
      sum.revenue > 0 &&
      sum.sold > sum.retail &&
      costs * n > sum.gross
    ) {
      priceFloor = Math.max(
        priceFloor,
        Math.min(
          135,
          Math.ceil(
            (100 * (sum.revenue - sum.gross + costs * n)) / sum.revenue,
          ),
        ),
      );
    }
    // A manufacturer can test a direct outlet after repeated unsold stock.
    // Estimate only what one shop can sell from existing stock and replenishment.
    if (
      x.own &&
      lines.length &&
      !shops.length &&
      canStaff() &&
      !pending.length &&
      sales.length &&
      weeks.filter((w) => w.stock >= 3 && w.sold < w.stock).length >= 7 &&
      market.demand > market.supply
    ) {
      const existing = g.units.find(
        (u) => u.task?.role === 3 && u.task.list.length < 3,
      )?.task;
      const pool = assets.get(retail);
      const room = existing || spareLots(g, retail) ? retailCapacity(10, x) : 0;
      const volume = Math.min(
        retailCapacity(8, x),
        Math.floor(sum.stock / n),
        Math.floor(sum.capacity / n - avg),
        Math.ceil(
          (market.demand - market.supply) / (market.products.length + 2),
        ),
      );
      const machine = room < volume ? packageFor(retail) : undefined;
      const cost = x.cost ?? makeCost(g, sku, Math.max(1, volume)).direct;
      const price = Math.min(x.price * 1.15, market.average * 1.1);
      const fixed =
        (existing ? 0 : wage) +
        (machine ? machine.fee + machine.cost / machine.life : 0);
      const budget = (machine?.cost ?? 0) + fixed * reserve + cost * volume * 2;
      if (
        volume > 0 &&
        (price - cost) * volume > fixed &&
        spare > budget &&
        (!machine ||
          (pool?.capacity ?? 0) + machine.capacity <= FACILITY_CAPACITY_LIMIT)
      ) {
        if (machine) {
          install(g, retail);
          assets.set(retail, holdings(g.book).get(retail)!);
          record("店舗を増設。卸売の余剰在庫を店頭で販売");
        }
        if (existing?.role === 3) existing.list.push(sku);
        else
          open(c, 3, id, {
            role: 3,
            list: [sku],
            rate: 115,
            name: "直営" + g.week + "・" + id,
            label: x.name + " 販売",
          });
        target.action = "拡大";
        target.volume = Math.min(999, base + volume);
        spare -= budget;
        record(x.name + "の販路を拡大。卸売在庫と店頭販売の採算を確認");
        continue;
      }
    }
    const profitability = observedProductProfit(
      weeks,
      costs,
      internal || !!contracts.length,
      profitMaturity(x, g.week) === "先行投資",
    );
    const weak = profitability.weak;
    if (weak) {
      target.losses = (m.targets?.[id]?.losses ?? 0) + 1;
      target.action = "縮小";
      for (const u of pending) {
        if ((u.role === 1 && lines.length) || (u.role === 3 && shops.length))
          delete u.vacancy;
      }
      if (!lines.length)
        for (const u of [...buys, ...sales]) {
          const t = route(u);
          if (isTrade(t) && !t.contractId)
            t.count = Math.max(1, Math.min(t.count, base + 2));
        }
      const keep = Math.max(
        1,
        Math.ceil((base * 1.15 * lines.length) / Math.max(1, sum.capacity / n)),
      );
      const released = lines.slice(keep);
      if (released.length) {
        for (const u of released) u.task = null;
        record(
          x.name +
            "を縮小。販売実績に合わせ生産" +
            released.length +
            "ユニットを解除",
        );
      }
      const redundant = released.length
        ? undefined
        : lines.length > 1 && sum.capacity > sum.sold * 1.5
          ? lines.at(-1)
          : shops.length > 1 && sum.slots > sum.retail * 1.5
            ? shops.find((u) => u.task?.role === 3 && u.task.list.length === 1)
            : sales.length > 1 && sum.clients < n * (sales.length - 1)
              ? sales.find((u) => u.inbound != null)
              : undefined;
      if (redundant) {
        redundant.task = null;
        delete redundant.inbound;
        record(
          x.name +
            "を縮小。担当給与控除後粗利（部分採算）の不足が続き余剰ユニットを解除",
        );
      }
      if (
        x.mat &&
        lines.length &&
        !internal &&
        target.losses >= 2 &&
        sum.sold === 0 &&
        !lookup.buyers[id].some((j) => j !== c.id)
      ) {
        for (const u of [...lines, ...sales]) {
          u.task = null;
          delete u.vacancy;
          delete u.inbound;
        }
        c.output.delete(id);
        g.companies[c.id].makes = f.products = f.products.filter(
          (i) => i !== id,
        );
        target.action = "撤退";
        record(x.name + "市場から撤退。2期連続で販売がなく社内需要も消失");
      }
      if (
        !lines.length &&
        !x.mat &&
        buys.length &&
        !x.own &&
        target.losses >= 2 &&
        (sum.sold === 0 ||
          sum.gross <= 0 ||
          f.history.slice(-13).reduce((s, h) => s + h.profit, 0) < 0)
      ) {
        for (const u of [...sales, ...buys, ...shops]) {
          const t = route(u) ?? u.task ?? u.vacancy;
          if (isTrade(t) && t.contractId) continue;
          if (isTrade(t)) {
            const rest = pack(
              tradeLines(u.task ?? u.vacancy).filter((r) => r.item !== sku),
            );
            if (rest) {
              if (u.task) u.task = rest;
              else u.vacancy = rest;
              continue;
            }
          }
          if (t?.role === 3) {
            t.list = t.list.filter((i) => i !== sku);
            if (t.list.length) continue;
          }
          u.task = null;
          delete u.vacancy;
          delete u.inbound;
        }
        const info = g.companies[c.id];
        info.buys = info.buys?.filter((i) => i !== id);
        c.output.delete(id);
        target.action = "撤退";
        record(x.name + "市場から撤退。仕入販売の採算が2期連続で不足");
      }
      continue;
    }
    if (
      pending.length ||
      (!canStaff() && !sum.missed) ||
      spare < 100 ||
      [...lines, ...shops, ...sales, ...buys].some(vacant)
    )
      continue;
    const demand =
      market.demand > market.supply || market.growth > 0 || sum.missed > 0;
    const opportunity =
      (sellout >= 5 ||
        shopFull >= 6 ||
        sum.salesBlocked >= 4 ||
        sum.buyBlocked >= 4) &&
      sum.sold >= n;
    const extra = opportunity
      ? growthOpportunity(avg, demand || f.ceo.strategy === "成長投資", base)
      : 0;
    const step = Math.max(extra, Math.ceil(due - avg));
    const volume = Math.min(999, base + extra);
    const unitCost = Math.max(
      1,
      (sum.revenue - sum.gross) / Math.max(1, sum.sold),
    );
    const buyPressure =
      sum.funds < 4 &&
      sum.buyBlocked >= 4 &&
      sum.buyPoints > 0 &&
      sum.suppliers > 0 &&
      sum.need > sum.bought;
    for (const u of buys) {
      const t = route(u);
      if (!t || !u.ids.length || !g.companies[c.id].channel) continue;
      if (sum.funds >= 3 || sum.stock > 2 * sum.sold) t.safety = 0;
      else if (
        sum.supply + sum.peerBuy >= 3 &&
        sellout >= 3 &&
        spare > market.average * base * 2
      )
        t.safety = "auto";
      if (sum.buyBlocked >= 4 && tradeLines(u.task).length > 1) {
        const free = g.units.find(
          (v) =>
            v.role === 6 &&
            v.ids.length &&
            !v.task &&
            !v.vacancy &&
            v.inbound == null,
        );
        if (free) {
          free.task = pack([t]);
          u.task = pack(tradeLines(u.task).filter((r) => r !== t));
          record(x.name + "の調達を分担。管理枠不足が継続");
        }
      }
    }
    const downstream = g.units.some(
      (u) =>
        u.task?.role === 1 &&
        materials(g.items[u.task.item]).some((p) => p.id === id) &&
        weeks.filter((w) => w.need > w.bought).length >= 4,
    );
    // Use the same cost model as the make-or-buy comparison. Keep active contracts intact.
    if (
      downstream &&
      !lines.length &&
      x.mat &&
      !x.component &&
      sum.funds < 4 &&
      weeks.filter((w) => w.stock === 0).length >= 4 &&
      buys.length &&
      !contracts.length &&
      sum.need > 0 &&
      sum.bought < sum.need * 0.7
    ) {
      const count = Math.min(throughput(x, 51, 0), Math.ceil(sum.need / n));
      const make = makeCost(g, id, count);
      const saved = (x.cost ?? market.average) - make.additional;
      if (
        make.feasible &&
        saved > 0 &&
        saved * count * 52 > make.investment &&
        spare > make.investment + count * make.additional * reserve
      ) {
        if (make.investment) {
          install(g, facility(x));
          record(facility(x) + "を増設。外部仕入より内製が有利");
        }
        g.items[id] = { ...x };
        open(c, 1, id, { role: 1, item: id, label: x.name + " 内製" });
        if (!f.products.includes(id))
          g.companies[c.id].makes = f.products = [...f.products, id];
        spare -= make.investment + count * make.additional * reserve;
        target.action = "拡大";
        target.volume = count;
        record(x.name + "を内製化。継続的な仕入不足と追加原価を確認");
        continue;
      }
    }
    let role: 1 | 2 | 3 | 6 | undefined,
      key: string | undefined,
      reason = "",
      task: Task | undefined;
    if (buyPressure && (downstream || sellout >= 4)) {
      role = 6;
      reason = "仕入未達と自社調達枠の不足";
    } else if (
      sum.salesBlocked >= 4 &&
      sum.salesPoints > 0 &&
      sum.clients > 0 &&
      sum.stock >= n
    ) {
      role = 2;
      reason = "引合いに対する自社営業枠の不足";
    } else if (
      step > 0 &&
      lines.length &&
      sum.material < 4 &&
      sum.funds < 4 &&
      sum.made >= sum.planned * 0.85 &&
      volume > sum.made / n &&
      sellout >= 4
    ) {
      key = facility(x);
      const pool = assets.get(key);
      if (
        lines.some((u) => !u.facilityLine) &&
        pool &&
        pool.used >= pool.capacity * 0.8 &&
        sum.capacity > sum.made * 1.05
      ) {
        reason = "共用設備の稼働上限";
      } else role = 1;
      reason ||= "生産ラインの稼働上限";
      task = { role: 1, item: sku, label: x.name + " 生産" };
    } else if (
      shopFull >= 6 &&
      step > 0 &&
      shops.length &&
      (sum.stock >= n || (!lines.length && sum.bought >= sum.retail))
    ) {
      key = retail;
      role = 3;
      task = {
        role: 3,
        name: "増店" + g.week + "・" + id,
        list: [sku],
        rate: shops[0].task?.role === 3 ? shops[0].task.rate : 115,
        label: x.name + " 販売",
      };
      reason = "店舗販売枠の継続的な不足";
    }
    if (key && (role === 1 || role === 3)) {
      const upgrade = (role === 1 ? lines : shops).find(
        (u) =>
          u.facilityLine === "small" &&
          loadFor(g, u) === 10 &&
          loadFor(g, { ...u, facilityLine: "large" }) > 10,
      );
      if (upgrade) {
        const choice = lineChoice(g, upgrade, "large")!;
        const cost = choice.available ? 0 : choice.cost;
        const gain = Math.min(
          step,
          role === 1
            ? laborOutput(g, upgrade, x) -
                Math.floor(10 * productionCoefficient(x))
            : retailCapacity(
                loadFor(g, { ...upgrade, facilityLine: "large" }),
                x,
              ) - retailCapacity(10, x),
        );
        const budget = cost + choice.fee * reserve + unitCost * gain * 2;
        if (
          (choice.available || choice.canBuy) &&
          spare >= budget &&
          gain * margin > choice.fee + cost / 52
        ) {
          configureFacilityLine(g, upgrade, "large", true);
          assets.set(key, holdings(g.book).get(key)!);
          spare -= budget;
          target.volume = base + gain;
          target.action = "拡大";
          record(key + "を大型化。稼働上限と販売実績を確認");
          continue;
        }
      }
    }
    const pkg = key ? packageFor(key) : undefined;
    const linkedMargin =
      role === 6 && downstream
        ? g.units.reduce((best, u) => {
            const t = u.task;
            if (t?.role !== 1) return best;
            const input = materials(g.items[t.item]).find((p) => p.id === id);
            if (!input) return best;
            const product = g.items[t.item],
              marketId = product.own
                ? lookup.categories.get(product.category!)!
                : t.item;
            const history = rows.flatMap((r) =>
              r.lines[marketId] ? [r.lines[marketId]] : [],
            );
            const sold = history.reduce((s, w) => s + w.sold, 0);
            const gross = history.reduce((s, w) => s + w.gross, 0);
            return Math.max(
              best,
              (gross / Math.max(1, sold)) *
                Math.min(sold / n, (sum.need - sum.bought) / n / input.count),
            );
          }, 0)
        : 0;
    const gap = Math.max(0, (sum.need - sum.bought) / n);
    const peerUnits =
      role === 1
        ? lines
        : role === 2
          ? sales
          : role === 3
            ? shops
            : role === 6
              ? buys
              : [];
    const peers = peerUnits.filter((u) => u.ids.length).length;
    // Estimate one new unit conservatively from observed contribution per
    // staffed unit; a newly hired team does not inherit existing expertise.
    const staffCapacity =
      role === 1
        ? Math.max(
            1,
            Math.min(
              throughput(x, 51, 0),
              Math.floor(sum.capacity / n / Math.max(1, peers)),
            ),
          )
        : role === 3
          ? Math.max(
              1,
              Math.min(
                retailCapacity(8, x),
                Math.floor(sum.slots / n / Math.max(1, peers)),
              ),
            )
          : role === 2
            ? Math.max(1, Math.floor(avg / Math.max(1, peers)))
            : role === 6
              ? Math.max(1, Math.floor(sum.bought / n / Math.max(1, peers)))
              : 0;
    // A management shortage can be addressed even if sales have not yet
    // expanded. Size the purchase improvement by observed unmet input need.
    let requested = role === 6 && downstream ? Math.ceil(gap) : step;
    if (!role && !key) {
      if (!opportunity) continue;
      // A spot wholesaler can seek orders with its existing desks. For
      // production and retail, use inventory and existing capacity headroom.
      // Neither the target nor estimated margin bypasses real execution limits.
      if (lines.length || shops.length)
        requested = Math.min(
          requested,
          Math.ceil(
            sum.stock / n +
              Math.max(
                0,
                (lines.length
                  ? sum.capacity - sum.made
                  : sum.slots - sum.retail) / n,
              ),
          ),
        );
    }
    requested = Math.max(0, Math.min(requested, 999 - Math.ceil(avg)));
    const pool = key ? assets.get(key) : undefined;
    const lotOutput =
      staffCapacity || Math.floor(10 * productionCoefficient(x));
    const plan = planExpansion({
      requested,
      staffCapacity,
      existingTeams: peers,
      wage,
      reserve,
      spare,
      unitMargin:
        role === 6 && downstream ? linkedMargin / Math.max(1, gap) : margin,
      unitCost:
        role === 6 && downstream ? (x.cost ?? market.average) : unitCost,
      equipment: pkg
        ? {
            // One new team needs one whole lot. Express the budget in saleable units.
            existing:
              Math.ceil((pool?.capacity ?? 0) / pkg.capacity) * lotOutput,
            free: spareLots(g, key!) * lotOutput,
            maxCapacity:
              Math.floor(FACILITY_CAPACITY_LIMIT / pkg.capacity) * lotOutput,
            capacity: lotOutput,
            cost: pkg.cost,
            fee: pkg.fee,
            life: pkg.life,
          }
        : undefined,
    });
    if (!plan || (!opportunity && !role && !key)) continue;
    const plannedVolume = Math.max(
      base,
      Math.min(999, Math.ceil(avg) + plan.quantity),
    );
    const routes = (role: 2 | 6) =>
      g.units
        .filter((u) => u.role === role)
        .flatMap((u) =>
          tradeLines(u.task ?? u.vacancy).filter((t) => t.item === sku),
        );
    if (
      !plan.hires &&
      !plan.packages &&
      ![routes(2), routes(6)].some(
        (list) =>
          list.some((t) => !t.contractId && t.count < 999) &&
          list.reduce((n, t) => n + t.count, 0) < plannedVolume,
      )
    )
      continue;
    if (key && pkg && plan.packages) {
      for (let i = 0; i < plan.packages; i++) install(g, key);
      assets.set(key, holdings(g.book).get(key)!);
      record(key + "を" + plan.packages + "件増設。" + reason);
    }
    if (role) {
      const template =
        role === 6 || role === 2
          ? routes(role).find((t) => !t.contractId)
          : undefined;
      const occupied = new Set(
        role === 6 || role === 2
          ? routes(role).flatMap((t) => [t.company, ...(t.backups ?? [])])
          : [],
      );
      for (let i = 0; i < plan.hires; i++) {
        let next = task ? structuredClone(task) : undefined;
        if (template && (role === 2 || role === 6)) {
          const candidates =
            role === 6 ? lookup.sellers[id] : lookup.buyers[id];
          const partner = candidates.find(
            (j) => j !== c.id && !occupied.has(j),
          );
          if (partner != null) {
            occupied.add(partner);
            next = {
              ...template,
              more: undefined,
              company: partner,
              backups: [],
              count: Math.max(1, Math.ceil(plan.quantity / plan.hires)),
              review: g.week + 13,
            };
          }
        }
        if (next?.role === 3 && i > 0) next.name += "・" + (i + 1);
        open(c, role, id, next);
      }
    }
    // An aggregate goal is shared by the direction's routes. Existing
    // contractual commitments are not edited, and each spot line is capped.
    increaseTradeTargets(routes(2), plannedVolume);
    increaseTradeTargets(routes(6), plannedVolume);
    target.volume = plannedVolume;
    target.action = "拡大";
    spare -= plan.investment;
    record(
      x.name +
        "を週" +
        plannedVolume +
        "個へ拡大。" +
        (reason || "継続的な販売実績と粗利を確認") +
        (plan.hires && role
          ? "、" + roles[role] + "を" + plan.hires + "名増員計画"
          : ""),
    );
  }
  m.targets = targets;
  m.priceFloor = priceFloor;
}
