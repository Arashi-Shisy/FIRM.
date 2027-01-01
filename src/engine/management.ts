import { profitMaturity } from "./npcProductProfit";
import {
  applicantProductFit,
  employeeRoleFit,
  recruiterAbility,
} from "./personnelKnowledge";
import { unitCategories } from "./workSpecialization";
import { retailCapacity } from "./retailCoefficients";
import { reviewOrganization } from "./npcOrganization";
import { enter, type Entry } from "./entry";
import { lines, pack } from "./portfolio";
import { tradePoints, isTrade } from "./types";
import {
  quarterly,
  staffPlan,
  availableCash,
  type Workforce,
} from "./workforce";
import { npcProductName } from "./naming";
import { awareness, fame, finished, releases } from "./publicity";
import {
  facility,
  FACILITY_CAPACITY_LIMIT,
  facilityAllocation,
  automaticSize,
  spareLots,
  laborOutput,
  holdings,
  install,
  packageFor,
  requirement,
  retail,
  operatingCost,
  dispose,
  keyFor,
} from "./facilities";
import { join, minimum } from "./careers";
import { field, materials, roles, skill } from "./catalog";
import { negotiate } from "./exchange";
import { canTrade } from "./partners";
import { assign } from "./commands";
import { expertise, forecast, throughput } from "./design";
import { indexFor } from "./indexes";
import { preparing, strategy } from "./lifecycle";
import { developmentLaunch, reviewLaunches } from "./npcLaunchOperations";
import type { Company } from "./business";
import type { Task } from "./types";

export interface Management extends Workforce {
  specialty: string;
  founder?: number;
  entry?: Entry;
  project?: { market: number; name: string };
  events: {
    week: number;
    text: string;
    market?: number;
    sku?: number;
    people?: number[];
  }[];
}
// Initial-world legacy allocation bands (not the current company classification).
export const scale = (plants: number) =>
  plants >= 12
    ? "大企業"
    : plants >= 6
      ? "中堅企業"
      : plants >= 2
        ? "中小企業"
        : "零細企業";
export const policies: Record<
  string,
  {
    focus: number;
    effort: 0 | 1 | 2;
    reserve: number;
    rate: number;
    threshold: number;
  }
> = {
  技術重視: { focus: 3, effort: 2, reserve: 12, rate: 118, threshold: 35 },
  価格競争: { focus: -4, effort: 0, reserve: 9, rate: 105, threshold: 30 },
  販路重視: { focus: -2, effort: 1, reserve: 10, rate: 114, threshold: 32 },
  成長投資: { focus: 0, effort: 1, reserve: 7, rate: 116, threshold: 22 },
  堅実経営: { focus: 0, effort: 1, reserve: 26, rate: 120, threshold: 52 },
};

// Hire from the shared pool only after checking the complete staffing plan.
function launch(c: Company, pool: number[], tasks: Task[]) {
  const g = c.state,
    busy = new Set(g.units.flatMap((u) => u.ids));
  // Retain technical leadership for improvement when allocating a campaign.
  const keepResearch =
    g.economy.firms[c.id].ceo.strategy === "技術重視" &&
    tasks.some((t) => t.role === 5);
  for (const a of g.economy.groups) if (a.manager != null) busy.add(a.manager);
  const free = c.employees.filter(
    (i) => !busy.has(i) && g.economy.profiles[i].executive == null,
  );
  for (const u of g.units)
    free.push(
      ...u.ids.slice(
        u.inbound != null ||
          (u.task &&
            !(u.task.role === 0 && u.task.done && !keepResearch) &&
            !(u.task.role === 5 && finished(u.task)))
          ? 1
          : 0,
      ),
    );
  const hires = Math.max(0, tasks.length - free.length);
  if (
    hires > pool.length ||
    (hires && availableCash(c, 10) < hires * (g.economy.wage + 2) * 10)
  )
    return false;
  const offers = pool.slice();
  const selected: number[] = [];
  const hr = recruiterAbility(g, c.id);
  for (const task of tasks.slice(free.length)) {
    const role = task.role;
    const categories = unitCategories(g, { role, task, name: "", ids: [] });
    const score = (i: number) =>
      applicantProductFit(g, c.id, i, role, categories, hr) -
      minimum(g, i, role, c.id) * 4;
    const candidates = offers.filter(
      (i) => minimum(g, i, role, c.id) <= g.economy.wage + 2,
    );
    if (!candidates.length) return false;
    const id = candidates.reduce((a, b) => (score(a) > score(b) ? a : b));
    selected.push(id);
    offers.splice(offers.indexOf(id), 1);
  }
  for (const task of tasks) {
    const role = task.role;
    const categories = unitCategories(g, { role, task, name: "", ids: [] });
    let id = free.length
      ? free.reduce((a, b) =>
          employeeRoleFit(g, c.id, a, role, categories) >
          employeeRoleFit(g, c.id, b, role, categories)
            ? a
            : b,
        )
      : undefined;
    if (id != null) free.splice(free.indexOf(id), 1);
    if (id == null) {
      id = selected.shift()!;
      join(g, id, minimum(g, id, role, c.id), role, c.id);
      pool.splice(pool.indexOf(id), 1);
      c.employees.push(id);
    }
    for (const u of g.units)
      if (u.ids.includes(id)) {
        u.ids = u.ids.filter((i) => i !== id);
        if (!u.ids.length) u.task = null;
      }
    let team = g.units.find(
      (u) =>
        !u.ids.length &&
        !u.task &&
        !u.vacancy &&
        u.inbound == null &&
        u.role === role,
    );
    if (!team) {
      let n = g.units.length + 1;
      while (g.units.some((u) => u.name === roles[role] + " " + n)) n++;
      team = { name: roles[role] + " " + n, role, ids: [] };
      g.units.push(team);
    }
    const m = g.economy.firms[c.id].business!.management!;
    if (m.idleSince) delete m.idleSince[id];
    team.ids.push(id);
    if (task.role === 2 && task.company === -1) team.inbound = task.item;
    else {
      assign(g, team, task);
      if (role === 1 || role === 3) team.facilityLine = automaticSize(g, team);
    }
  }
  if (hires)
    g.economy.firms[c.id].business!.management!.events.push({
      week: g.week,
      text:
        tasks.map((t) => roles[t.role]).join("・") +
        "の立ち上げに中途採用" +
        hires +
        "名",
    });
  return true;
}

// Cap a new route by one staffed line and the sales channel's obtainable share.
function routeVolume(c: Company, id: number) {
  const g = c.state,
    lookup = indexFor(g),
    m = g.economy.markets[id];
  const sellers = lookup.sellers[id].length;
  const demand = Math.max(0, m.demand - (m.deferred ?? 0));
  const buyers = lookup.buyers[id].filter((j) => j !== c.id);
  const orders = buyers.reduce(
    (s, j) =>
      s +
      [...(lookup.volumes.get("b/" + j + "/" + id)?.values() ?? [])].reduce(
        (a, b) => a + b,
        0,
      ) /
        13,
    0,
  );
  const potential = g.items[id].mat
    ? Math.max(
        orders,
        Math.min(demand, buyers.length * 8),
        Math.max(0, lookup.opportunity[id] - m.supply),
      )
    : Math.max(orders, demand * 0.5);
  return Math.min(
    throughput(g.items[id], 60, 0),
    g.items[id].mat || buyers.length
      ? Infinity
      : retailCapacity(8, g.items[id]),
    Math.ceil(potential / (sellers + 1)),
  );
}

// Compare a second sourcing/sales route with committing to product development.
function expandDistribution(
  c: Company,
  pool: number[],
  spare: number,
  plans: Set<number>,
) {
  const g = c.state,
    lookup = indexFor(g),
    info = g.companies[c.id],
    f = g.economy.firms[c.id],
    m = f.business!.management!;
  const store = g.units.find(
    (u) => u.task?.role === 3 && u.task.list.length < 3,
  )?.task;
  const wholesale = g.units.some(
    (u) =>
      u.task?.role === 2 &&
      !g.items[u.task.item].own &&
      !g.items[u.task.item].mat,
  );
  if (!wholesale && store?.role !== 3 && !info.channel) return false;
  if (m.events.some((e) => e.market != null && g.week - e.week < 26))
    return false;
  const resale = wholesale || (!store && info.channel === "卸売");
  const newShop = !resale && !store;
  const pkg = newShop && !spareLots(g, retail) ? packageFor(retail) : undefined;
  const available = (role: number) =>
    g.units.find(
      (u) =>
        u.role === role &&
        u.ids.length &&
        isTrade(u.task) &&
        !u.task.more &&
        (u.managed ?? 0) + 2 <= tradePoints(skill(g, u)) &&
        !g.items[u.task.item].mat &&
        !g.items[u.task.item].own,
    );
  const purchasing = available(6),
    selling = resale ? available(2) : undefined;
  const jobs = Number(!purchasing) + Number(newShop || (resale && !selling));
  let best = 0,
    choice: Task[] = [];
  for (const [id, market] of g.economy.markets.entries()) {
    const p = g.items[id];
    if (
      !p ||
      p.mat ||
      !market ||
      plans.has(id) ||
      info.buys?.includes(id) ||
      c.output.has(id) ||
      m.targets?.[id]?.action === "撤退"
    )
      continue;
    const suppliers = lookup.sellers[id].filter(
      (j) =>
        j !== c.id &&
        canTrade(g, id, j, true) &&
        (g.economy.firms[j].products.includes(id) ||
          (!resale && g.companies[j].channel === "卸売")) &&
        g.economy.firms[j].business?.management?.observations?.some(
          (r) => (r.lines[id]?.stock ?? 0) > 0,
        ),
    );
    // Compare recent launches and established sources on the same terms.
    const sources = suppliers
      .map((j) => {
        const b = g.economy.firms[j].business!;
        const x = Object.values(b.inventory).find(
          (p) =>
            p.own &&
            p.category === g.items[id].name &&
            p.life?.salesEnd == null,
        );
        const q = negotiate(g, { item: id, company: j, buy: true, count: 8 });
        const recent = x?.launched != null && g.week - x.launched <= 13;
        const edge = q.quality - (market.tech ?? 60);
        const score =
          edge * (f.ceo.strategy === "技術重視" ? 0.25 : 0.1) +
          (recent ? Math.max(0, edge) * 0.1 : 0) +
          Math.min(8, q.capacity) +
          (q.stability ?? 40) * (f.ceo.strategy === "堅実経営" ? 0.08 : 0.03) +
          (q.fulfillment ?? 70) * 0.03 -
          q.price;
        return { j, score, q };
      })
      .filter((x) => x.q.accepted && x.q.capacity > 0)
      .sort((a, b) => b.score - a.score);
    if (!sources.length) continue;
    const supplier = sources[0].j;
    const buyer = resale
      ? lookup.buyers[id].find(
          (j) =>
            j !== c.id &&
            g.companies[j].channel === "小売" &&
            canTrade(g, id, j, false),
        )
      : undefined;
    if (resale && buyer == null) continue;
    const output =
      g.economy.firms[supplier].business!.management?.observations ?? [];
    const ready = output.filter((r) => (r.lines[id]?.stock ?? 0) > 0);
    if (
      ready.length < 3 ||
      (market.demand <= market.supply && ready.length < 7)
    )
      continue;
    const volume = Math.min(
      resale ? 8 : retailCapacity(8, p),
      Math.floor(
        ready.reduce((s, r) => s + r.lines[id].stock, 0) / output.length,
      ),
      Math.ceil(market.demand / (market.products.length + 2)),
    );
    const cost = negotiate(g, {
        item: id,
        company: supplier,
        buy: true,
        count: volume,
      }).price,
      price = resale ? p.price : Math.max(cost, p.price) * 1.2;
    const profit =
      (price - cost) * volume -
      jobs * g.economy.wage -
      (pkg ? pkg.fee + pkg.cost / pkg.life : 0);
    if (
      profit <= 0 ||
      spare < cost * volume * 2 + (pkg?.cost ?? 0) + jobs * g.economy.wage * 13
    )
      continue;
    const score =
      profit *
      (field(p) === m.specialty ? 1.2 : 1) *
      Math.min(
        1.3,
        Math.max(0.7, sources[0].q.quality / Math.max(1, market.tech)),
      );
    if (score <= best) continue;
    best = score;
    choice = [
      {
        role: 6,
        item: id,
        buy: true,
        company: supplier,
        backups: sources.slice(1, 3).map((x) => x.j),
        count: volume,
        credit: true,
        label: p.name + " 仕入",
      },
    ];
    if (buyer != null)
      choice.push({
        role: 2,
        item: id,
        buy: false,
        company: buyer,
        count: volume,
        credit: true,
        label: p.name + " 卸売",
      });
    else if (newShop)
      choice.push({
        role: 3,
        name: "新店" + g.week,
        list: [id],
        rate: 120,
        label: p.name + " 販売",
      });
  }
  const shared = (t: Task) =>
    t.role === 6 ? purchasing : t.role === 2 ? selling : undefined;
  if (
    !choice.length ||
    !launch(
      c,
      pool,
      choice.filter((t) => !shared(t)),
    )
  )
    return false;
  for (const t of choice) {
    const u = shared(t);
    if (u && isTrade(t)) u.task = pack([...lines(u.task), t]);
  }
  const id = choice[0].item!;
  if (pkg) install(g, retail);
  if (resale) c.output.set(id, id);
  else if (store?.role === 3) store.list.push(id);
  (info.buys ??= []).push(id);
  plans.add(id);
  m.events.push({
    week: g.week,
    market: id,
    text:
      g.items[id].name +
      "市場に参入。仕入余力と販売粗利から" +
      (resale ? "卸売" : "店舗販売") +
      "を拡大",
  });
  return true;
}

function commission(c: Company, pool: number[], sku: number, market: number) {
  const g = c.state,
    p = g.items[sku],
    tasks: Task[] = [];
  const volume = routeVolume(c, market);
  if (!volume) return false;
  for (const { id, count } of materials(p)) {
    if (
      c.output.has(id) ||
      g.units.some(
        (u) => u.task?.role === 6 && u.task.buy && u.task.item === id,
      )
    )
      continue;
    const company = indexFor(g).sellers[id]?.find(
      (i) => i !== c.id && canTrade(g, id, i, true),
    );
    const raw = g.items[id],
      f = g.economy.firms[c.id];
    const saving =
      (g.economy.markets[id]?.average ?? raw.price) - operatingCost(raw);
    const scale = Math.min(8, volume * count);
    const hurdle = packageFor(facility(raw)).cost;
    if (
      raw.mat &&
      !raw.component &&
      !tasks.some((t) => t.role === 1) &&
      g.cash > hurdle + 500 &&
      (saving * scale - g.economy.wage - 2) * 26 > hurdle &&
      (company == null ||
        ((f.ceo.strategy === "成長投資" || f.ceo.strategy === "技術重視") &&
          f.tech + expertise(g, p) >= 65))
    ) {
      tasks.push({ role: 1, item: id, label: raw.name + " 内製" });
      continue;
    }
    if (company == null) return false;
    tasks.push({
      role: 6,
      item: id,
      company,
      buy: true,
      count: Math.min(999, Math.max(10, volume * count)),
      credit: true,
      label: g.items[id].name + " 仕入",
    });
  }
  const store = g.units.find(
    (u) => u.ids.length && u.task?.role === 3 && u.task.list.length < 3,
  )?.task;
  const customer = indexFor(g).buyers[market]?.find(
    (i) => i !== c.id && canTrade(g, sku, i, false),
  );
  const direct =
    !p.mat &&
    (customer == null ||
      !!store ||
      !indexFor(g).buyers[market].some(
        (i) => indexFor(g).volumes.get("b/" + i + "/" + market)?.size,
      ));
  if (direct && store?.role !== 3)
    tasks.push({
      role: 3,
      name: "新店" + g.week,
      list: [sku],
      rate: 115,
      label: p.name + " 販売",
    });
  if (
    (customer != null || (p.mat && indexFor(g).opportunity[market] > 0)) &&
    !g.units.some((u) => u.role === 2 && u.inbound === market)
  ) {
    tasks.push({
      role: 2,
      item: sku,
      buy: false,
      company: customer ?? -1,
      count: 10,
      credit: true,
      label: p.name + " 卸売",
    });
  }
  tasks.push({
    role: 1,
    item: sku,
    label: p.name + " 生産",
    ...(preparing(p) ? { target: volume, stock: volume } : {}),
  });
  const owned = holdings(g.book);
  const additions = [
    ...tasks.flatMap((t) => (t.role === 1 ? [facility(g.items[t.item])] : [])),
    ...(tasks.some((t) => t.role === 3) ? [retail] : []),
  ].filter((key) => !spareLots(g, key));
  if (
    additions.some(
      (key) =>
        (owned.get(key)?.capacity ?? 0) + packageFor(key).capacity >
        FACILITY_CAPACITY_LIMIT,
    )
  )
    return false;
  if (p.mat && customer == null && !indexFor(g).opportunity[market])
    return false;
  const costs = materials(p).reduce(
    (n, m) => n + m.count * g.economy.markets[m.id].average,
    operatingCost(p),
  );
  const price = direct ? p.price * 1.15 : g.economy.markets[market].average;
  const fixed = additions.reduce((s, key) => {
    const a = packageFor(key);
    return s + a.fee + a.cost / a.life;
  }, 0);

  const reserve = (
    policies[g.economy.firms[c.id].ceo.strategy] ?? policies.堅実経営
  ).reserve;
  if ((price - costs) * volume <= fixed + tasks.length * g.economy.wage)
    return false;
  if (
    availableCash(c, reserve) -
      volume * costs -
      tasks.length * g.economy.wage * reserve <
    additions.reduce((n, k) => n + packageFor(k).cost, 0) + 100
  )
    return false;
  if (!launch(c, pool, tasks)) return false;
  for (const key of additions) {
    install(g, key);
    g.economy.firms[c.id].business!.management!.events.push({
      week: g.week,
      text: preparing(p)
        ? key + "を増設"
        : p.name + "の開始に合わせ" + key + "を増設",
    });
  }
  if (direct && store?.role === 3) store.list.push(sku);
  for (const task of tasks)
    if (task.role === 1 && task.item !== sku) {
      g.items[task.item] = { ...g.items[task.item] };
      c.output.set(task.item, task.item);
      g.economy.firms[c.id].products.push(task.item);
    }
  if (p.mat) g.items[sku] = { ...p };
  if (!preparing(p)) c.output.set(market, sku);
  const f = g.economy.firms[c.id],
    info = g.companies[c.id];
  info.makes = f.products = [...new Set([...f.products, market])];
  info.buys = [
    ...new Set([...(info.buys ?? []), ...materials(p).map((m) => m.id)]),
  ];
  return true;
}

export function decide(
  c: Company,
  pool: number[],
  plans: Set<number>,
  beforeFounding = false,
) {
  const g = c.state,
    f = g.economy.firms[c.id],
    info = g.companies[c.id],
    b = f.business!;
  const week = g.week,
    first = f.products[0] ?? info.buys?.[0];
  const m: Management = (b.management ??= {
    specialty: first == null ? "新興" : field(g.items[first]),
    events: [],
  });
  if (enter(c, m, beforeFounding)) {
    if (!beforeFounding) reviewLaunches(c, m, 6);
    return;
  }
  function record(text: string, market?: number, sku?: number) {
    m.events.push({
      week,
      text,
      ...(market == null ? {} : { market }),
      ...(sku == null ? {} : { sku }),
    });
  }
  const payroll = c.employees.reduce((v, i) => v + g.people[i].salary, 0);
  const tight = g.cash < Math.max(100, payroll * 6, b.reserve ?? 0);
  if (week % 52 === 0) reviewYear(c, m, payroll, tight, record);
  const style = f.ceo.strategy,
    rule = policies[style] ?? policies.堅実経営;
  const profit = f.history.slice(-13).reduce((v, h) => v + h.profit, 0);
  if (week % 13 === 0 && !tight) {
    for (const u of g.units) {
      const t = u.task;
      if (t?.role !== 0 || t.done || !u.ids.length) continue;
      const before = forecast(g, t, skill(g, u), u.ids.length);
      if (before.weeks <= 13) continue;
      const busy = new Set(g.units.flatMap((v) => v.ids));
      for (const a of g.economy.groups)
        if (a.manager != null) busy.add(a.manager);
      const candidate = c.employees
        .filter((i) => !busy.has(i) && g.economy.profiles[i].executive == null)
        .sort(
          (a, b) =>
            employeeRoleFit(g, c.id, b, 0, unitCategories(g, u)) -
            employeeRoleFit(g, c.id, a, 0, unitCategories(g, u)),
        )[0];
      if (candidate == null) continue;
      u.ids.push(candidate);
      const after = forecast(g, t, skill(g, u), u.ids.length);
      if (after.weeks >= before.weeks || after.q < before.q) u.ids.pop();
      else
        record("開発の長期化に対応し再配置。残り" + after.weeks + "週の見込み");
    }
  }
  if (m.project) {
    const { market, name } = m.project;
    const sku = g.items.findIndex((x) => x.own && x.name === name);
    if (
      sku >= 0 &&
      g.units.some((u) => {
        const task = u.task ?? u.vacancy;
        return task?.role === 1 && task.item === sku;
      })
    ) {
      delete m.project;
    } else if (
      sku >= 0 &&
      (!tight || preparing(g.items[sku])) &&
      week % 13 === 0 &&
      week -
        (g.items[sku].launched ??
          g.items[sku].life?.launch?.completed ??
          week) >=
        (materials(g.items[market]).some(
          (part) => !indexFor(g).sellers[part.id].length,
        )
          ? 39
          : 13)
    ) {
      delete m.project;
      record(g.items[market].name + "の参入を見送り。販路不足");
    } else if (!tight && sku >= 0 && commission(c, pool, sku, market)) {
      if (!preparing(g.items[sku]))
        record(
          g.items[market].name + "市場に参入。" + style + "の方針で生産を開始",
          market,
          sku,
        );
      delete m.project;
    }
  }
  if (!beforeFounding) reviewLaunches(c, m, rule.reserve);
  adjustOperations(c, style, rule.rate, tight, profit);
  if (week % 13 !== 0) return;
  quarterly(c, rule.reserve, record);
  const active = [...c.output].filter(([, sku]) => g.items[sku].own);
  const weak = active.find(([id, sku]) => {
    if (profitMaturity(g.items[sku], week) === "先行投資") return false;
    if ((m.targets?.[id]?.losses ?? 0) < 2) return false;
    if (
      indexFor(g).contracts[c.id].some(
        (d) => d.seller === c.id && d.sku === sku,
      )
    )
      return false;
    const rows = g.items[sku].life?.rows.slice(-26) ?? [];
    return (
      rows.length === 26 &&
      rows.reduce((v, r) => v + r[4], 0) <
        26 * g.economy.wage * (style === "堅実経営" ? 3 : 2)
    );
  });
  if (weak && (active.length > 1 || profit < 0)) {
    const [id, sku] = weak;
    strategy(g, { type: "product", item: sku, action: "end" });
    for (const u of g.units)
      if (u.role === 2 && u.inbound === id) delete u.inbound;
    if (m.targets?.[id]) m.targets[id].action = "撤退";
    c.output.delete(id);
    info.makes = f.products = f.products.filter((i) => i !== id);
    const required = new Set(
      f.products.flatMap((i) => materials(g.items[i]).map((x) => x.id)),
    );
    for (const u of g.units) {
      const task = u.task ?? u.vacancy;
      if (
        task?.role === 6 &&
        task.buy &&
        !task.contractId &&
        g.items[task.item].mat &&
        !required.has(task.item)
      ) {
        u.task = null;
        delete u.vacancy;
      }
    }
    info.buys = info.buys?.filter((i) => !g.items[i].mat || required.has(i));
    record(
      g.items[id].name +
        "市場から撤退。直近26週の粗利益が人件費の目安を下回った",
      id,
      sku,
    );
  }
  // Preserve the opening order book while the new-game markets are seeded.
  if (!beforeFounding)
    reviewOrganization(c, tight, profit, rule.reserve, record);
  staffPlan(c, tight);
  let spare = availableCash(c, rule.reserve);
  if (!tight && spare >= 100)
    promote(
      c,
      pool,
      [
        ...active.filter(([id]) => c.output.has(id)),
        ...g.items.flatMap((p, sku): [number, number][] =>
          preparing(p) && p.life?.launch?.announced != null
            ? [[indexFor(g).categories.get(p.category!)!, sku]]
            : [],
        ),
      ],
      spare,
      profit,
      style,
    );
  for (const key of holdings(g.book).keys()) {
    const need = requirement(g, key);
    const activeLines = g.units.filter(
      (u) => keyFor(g, u.task ?? u.vacancy) === key,
    );
    if (
      activeLines.length &&
      activeLines.every((u) => u.facilityLine) &&
      spareLots(g, key)
    ) {
      const idle = facilityAllocation(g).shared?.find(
        (i) => g.book!.equipment[i][2]?.key === key,
      );
      if (idle != null) {
        dispose(g, key, g.book!.equipment[idle][2]!.capacity > 10, idle);
        record(key + "の未割当設備を売却。専用ラインの維持費を削減");
        break;
      }
    }
    if (!need && !g.units.some((u) => keyFor(g, u.task ?? u.vacancy) === key)) {
      dispose(
        g,
        key,
        !g.book!.equipment.some(
          (x) => x[2]?.key === key && x[2].capacity === 10,
        ),
      );
      record(key + "を売却。撤退した事業の固定費を削減");
      break;
    }
  }
  spare = availableCash(c, rule.reserve);
  if (tight || spare < 100) return;
  if (
    m.project ||
    g.units.some(
      (u) =>
        u.role === 0 && (u.vacancy || (u.task?.role === 0 && !u.task.done)),
    )
  )
    return;
  // Preserve a staffed improvement programme when an existing line is profitable.
  const improvement =
    profit > 0 &&
    active.some(([id]) => c.output.has(id)) &&
    g.units.some((u) => u.role === 0 && u.ids.length);
  if (!improvement && expandDistribution(c, pool, spare, plans)) return;
  const startup = !f.products.length && !info.buys?.length;
  const research = g.units.find((u) => u.role === 0 && u.ids.length);
  const ability = research ? skill(g, research) : f.tech;
  const members = research?.ids.length ?? 1;
  const market =
    (startup || profit > 0 || weak) &&
    (startup || research || style === "成長投資" || profit > payroll * 13)
      ? selectMarket(c, m, plans, startup, ability, spare, members)
      : -1;
  if (market >= 0) {
    const x = g.items[market];
    if (x.mat) {
      if (commission(c, pool, market, market)) {
        plans.add(market);
        record(x.name + "市場に参入。需要を見込んで生産を開始", market);
      }
      return;
    }
    const name = npcProductName(
      g.name,
      c.id,
      x.name,
      market,
      field(x),
      g.items,
    );
    if (
      launch(c, pool, [
        {
          role: 0,
          item: market,
          ...developmentLaunch(c, market, beforeFounding, spare),
          goal: style === "技術重視" ? 110 : 80,
          focus: rule.focus,
          effort: rule.effort,
          name,
          label: x.name + " 開発",
        },
      ])
    ) {
      plans.add(market);
      m.project = { market, name };
    }
    return;
  }
  if (!research || profit <= 0) return;
  // Prefer improvement of a product whose partial profitability has started
  // to deteriorate, but only with observed unsold stock and a performance gap.
  // Material, capacity and funding bottlenecks are handled by existing planning.
  const improvementPriority = (id: number, sku: number) => {
    const rows = (m.observations ?? []).flatMap((r) =>
      r.lines[id] ? [r.lines[id]] : [],
    );
    return Number(
      (m.targets?.[id]?.losses ?? 0) === 1 &&
        rows.length >= 8 &&
        rows.filter(
          (r) => r.stock > r.sold && r.gross > 0 && !r.material && !r.funds,
        ).length >= 4 &&
        g.items[sku].q < (g.economy.markets[id]?.tech ?? 0),
    );
  };
  const targetSku = active
    .filter(
      ([id, sku]) =>
        c.output.has(id) &&
        forecast(
          g,
          { role: 0, label: "改良", item: sku, effort: rule.effort },
          ability,
          members,
        ).q > g.items[sku].q,
    )
    .sort(
      ([ai, a], [bi, b]) =>
        improvementPriority(bi, b) - improvementPriority(ai, a) ||
        g.items[a].q - g.items[b].q,
    )[0];
  if (targetSku) {
    const [id, item] = targetSku;
    if (
      style !== "技術重視" &&
      g.items[item].q > (g.economy.markets[id]?.tech ?? 0) - 2 &&
      week % 52
    )
      return;
    research.task = null;
    assign(g, research, {
      role: 0,
      item,
      effort: rule.effort,
      label: g.items[item].name + " 改良",
    });
  }
}

function reviewYear(
  c: Company,
  m: Management,
  payroll: number,
  tight: boolean,
  record: (s: string) => void,
) {
  const g = c.state,
    f = g.economy.firms[c.id],
    info = g.companies[c.id],
    b = f.business!,
    week = g.week;

  const prior = f.ceo.strategy,
    profit = f.history.reduce((v, h) => v + h.profit, 0);
  // Preserve the legacy operating size parameter for contract limits and
  // pay calibration. The displayed size and its history use companySize.ts.
  const next = f.plants === 1 ? 2 : f.plants < 6 ? 6 : f.plants < 12 ? 12 : 0;
  if (
    g.worldSize &&
    next &&
    profit > next * 600 &&
    f.assets > next * 3600 &&
    c.employees.length >= next + 3 &&
    f.history.length === 52
  ) {
    f.plants = info.plants = next;
  }
  const best = f.products.slice().sort((a, b) => f.sold[b] - f.sold[a])[0];
  if (best != null && f.sold[best]) m.specialty = field(g.items[best]);
  if (tight || profit < -payroll * 10) f.ceo.strategy = "堅実経営";
  else if (
    profit > payroll * 35 &&
    prior === "堅実経営" &&
    f.ceo.tenure &&
    week - f.ceo.tenure.from > 52 &&
    f.tech >= 60
  )
    f.ceo.strategy = f.tech >= 75 ? "技術重視" : "成長投資";
  else if (profit < 0 && prior !== "堅実経営")
    f.ceo.strategy = b.units.some((u) => u.role === 3)
      ? "価格競争"
      : "販路重視";
  if (prior !== f.ceo.strategy)
    record(
      "経営方針を" +
        prior +
        "から" +
        f.ceo.strategy +
        "に変更。" +
        (profit < 0 ? "赤字事業を再評価" : "主力分野は" + m.specialty),
    );
}

function adjustOperations(
  c: Company,
  style: string,
  rate: number,
  tight: boolean,
  profit: number,
) {
  const g = c.state,
    lookup = indexFor(g),
    info = g.companies[c.id];
  let surplus = false,
    busy = false;
  const linesBySku = new Map<number, number>(),
    inputs = new Map<number, number>();
  for (const u of g.units) {
    const task = u.task;
    if (task?.role === 1) {
      linesBySku.set(task.item, (linesBySku.get(task.item) ?? 0) + 1);
      for (const m of materials(g.items[task.item]))
        inputs.set(
          m.id,
          (inputs.get(m.id) ?? 0) +
            Math.min(
              task.target ?? Infinity,
              laborOutput(g, u, g.items[task.item]),
            ) *
              m.count,
        );
    }
  }
  for (const u of g.units) {
    const t = u.task;
    if (t?.role !== 1 || !u.ids.length) continue;
    const x = g.items[t.item],
      sold = x.weekly?.sold ?? 0,
      stock = x.qty ?? 0;
    if (preparing(x)) continue;
    const id = x.own ? lookup.categories.get(x.category!)! : t.item;
    const market = g.economy.markets[id];
    if (!market) continue;
    const shortage = market.demand > market.supply;
    const lines = linesBySku.get(t.item)!;
    const plan = productionTargets(
      style,
      tight,
      sold,
      stock,
      lines,
      inputs.get(id) ?? 0,
      shortage,
    );
    const previous = t.target;
    t.stock = plan.goalStock;
    t.target = plan.target;
    const goal = g.economy.firms[c.id].business!.management?.targets?.[id];
    if (goal?.action === "拡大") {
      t.target = Math.max(t.target, Math.ceil(goal.volume / lines));
      t.stock = Math.max(t.stock, goal.volume);
    } else if (goal?.action === "縮小") {
      t.target = Math.min(
        t.target,
        Math.max(1, Math.ceil(goal.volume / lines)),
      );
      t.stock = Math.min(t.stock, goal.volume + 2);
    }
    const committed = lookup.contracts[c.id].reduce(
      (n, d) => n + (d.seller === c.id && d.sku === t.item ? d.count : 0),
      0,
    );
    if (committed) {
      t.target = Math.max(t.target, Math.ceil(committed / lines));
      t.stock = Math.max(t.stock, committed);
      for (const part of materials(x)) {
        const purchase = g.units.find(
          (v) => v.task?.role === 6 && v.task.item === part.id,
        )?.task;
        if (purchase?.role === 6)
          purchase.count = Math.min(
            999,
            Math.max(purchase.count, committed * part.count),
          );
      }
    }
    // Keep a staffed department's existing pace on minor fluctuations.
    const lead = g.economy.groups.find(
      (a) => a.npcRole === 1 && a.children.includes(g.units.indexOf(u)),
    )?.manager;
    if (
      lead != null &&
      previous &&
      t.target &&
      !committed &&
      !tight &&
      !shortage &&
      (!goal || goal.action === "維持") &&
      Math.abs(previous - t.target) === 1 &&
      g.economy.profiles[lead].personality === "協調型"
    )
      t.target = previous;
    surplus ||= !t.target;
    busy ||=
      shortage &&
      sold > 0 &&
      stock <= 1 &&
      (x.weekly?.made ?? 0) >= 5 &&
      (x.weekly?.revenue ?? 0) > (x.weekly?.cost ?? 0);
  }
  for (const { task: t } of g.units) {
    if (t?.role !== 3) continue;
    const stocked = t.list.some(
      (id) =>
        !preparing(g.items[id]) &&
        (g.items[id].qty ?? 0) > 2 * (g.items[id].weekly?.sold ?? 0) + 3,
    );
    const target = rate + (stocked || tight ? -10 : profit < 0 ? 3 : 7);
    t.rate = Math.max(100, t.rate + Math.sign(target - t.rate) * 2);
    t.list.sort(
      (a, b) =>
        (g.items[b].weekly?.revenue ?? 0) - (g.items[a].weekly?.revenue ?? 0),
    );
  }
  const target =
    100 +
    (style === "価格競争" ? -6 : style === "技術重視" ? 4 : 0) +
    (surplus || tight ? -4 : busy ? 4 : 0);
  info.rate += Math.sign(
    Math.max(
      target,
      g.economy.firms[c.id].business!.management?.priceFloor ?? 0,
    ) - info.rate,
  );
}

// Estimate weekly contribution after input prices, lost demand, staffing and competitive pressure.
function selectMarket(
  c: Company,
  m: Management,
  plans: Set<number>,
  startup: boolean,
  ability: number,
  spare: number,
  members: number,
) {
  const g = c.state,
    f = g.economy.firms[c.id],
    style = f.ceo.strategy,
    week = g.week,
    lookup = indexFor(g),
    rule = policies[style] ?? policies.堅実経営;
  let best = rule.threshold,
    market = -1;
  if (
    startup ||
    !m.events.some(
      (e) =>
        e.market != null && week - e.week < (style === "成長投資" ? 26 : 39),
    )
  ) {
    const inputs = new Set(
      f.products.flatMap((i) => materials(g.items[i]).map((x) => x.id)),
    );
    for (const [id, x] of g.items.entries()) {
      if (
        x.own ||
        plans.has(id) ||
        f.products.includes(id) ||
        m.events.some((a) => a.market === id && week - a.week < 52)
      )
        continue;
      const related = field(x) === m.specialty,
        parts = materials(x);
      const shared =
        inputs.has(id) ||
        parts.some((a) => inputs.has(a.id) || c.output.has(a.id));
      if (
        (!startup || m.founder == null) &&
        !related &&
        !shared &&
        spare < 2 * rule.reserve * g.economy.wage * 10
      )
        continue;
      const demand = g.economy.markets[id];
      // Store listings include player launches and sales through third parties.
      const rivals = new Set([
        ...lookup.sellers[id],
        ...(demand?.products ?? []).flatMap((p) =>
          p.ref ? [p.ref.company] : [],
        ),
      ]).size;
      if (!demand) continue;
      const expected = x.mat
        ? Math.max(demand.demand, lookup.opportunity[id])
        : demand.demand;
      if (
        expected < 3 ||
        parts.some(
          (a) =>
            !lookup.sellers[a.id].length &&
            !plans.has(a.id) &&
            !lookup.opportunity[a.id],
        )
      )
        continue;
      const gap = (expected - demand.supply) / expected;
      if (gap < -0.25 || (style === "堅実経営" && (gap < 0.15 || !rivals)))
        continue;
      const spec = forecast(
        g,
        {
          role: 0,
          label: "開発",
          goal: style === "技術重視" ? 110 : 80,
          item: id,
          focus: rule.focus,
          effort: rule.effort,
        },
        ability,
        members,
      );
      const cost =
        operatingCost(x) +
        (parts.length
          ? parts.reduce(
              (v, a) => v + a.count * g.economy.markets[a.id].average,
              0,
            )
          : 0);
      const price = x.mat
        ? demand.average
        : Math.min((spec.price * rule.rate) / 100, demand.average * 1.1);
      const observed = demand.products.reduce((v, p) => v + p.sold, 0);
      const volume = routeVolume(c, id);
      const machine = packageFor(facility(x));
      const shop = packageFor(retail);
      const needsShop =
        !x.mat &&
        !lookup.buyers[id].length &&
        !g.units.some((u) => u.task?.role === 3 && u.task.list.length < 3);
      const margin =
        (price - cost) * volume -
        g.economy.wage * (2 + parts.length) -
        machine.fee -
        machine.cost / machine.life -
        (needsShop ? shop.fee + shop.cost / shop.life : 0);
      const hurdle =
        (needsShop ? shop.cost : 0) +
        (x.mat ? 0 : spec.weeks * spec.fee) +
        cost * volume +
        (holdings(g.book).has(facility(x)) ? 0 : packageFor(facility(x)).cost);
      if (
        margin <= 0 ||
        spare < hurdle + 100 ||
        (!x.mat && spec.q + 35 < demand.tech)
      )
        continue;
      const score =
        Math.min(35, margin / 3) +
        gap * 20 +
        Math.min(16, (demand.material?.unmet ?? 0) / 2) -
        lookup.pipeline[id] * 10 -
        rivals * 3 +
        Math.min(10, observed / 2) +
        spec.tech * 0.22 +
        (related ? 14 : 0) +
        (shared ? 8 : 0) +
        (!rivals && (startup || style === "成長投資") ? 22 : 0) +
        (style === "技術重視"
          ? (spec.q - 70) / 4
          : style === "価格競争"
            ? volume * 2
            : style === "販路重視"
              ? Math.min(16, demand.size / 2)
              : 0);
      if (score > best) {
        market = id;
        best = score;
      }
    }
  }

  return market;
}

// A staffed campaign competes with development and expansion for cash and staff.
function promote(
  c: Company,
  pool: number[],
  active: [number, number][],
  spare: number,
  profit: number,
  style: string,
) {
  const g = c.state;
  const team = g.units.find((u) => u.role === 5 && u.ids.length);
  if (team?.task && !(team.task.role === 5 && finished(team.task))) return;
  const growth = style === "成長投資",
    channel = style === "販路重視";
  const { budget, duration } = campaignTerms(style);
  if (
    spare < (budget + g.economy.wage) * duration * 2 ||
    (!growth && profit <= 0)
  )
    return;
  const targets = active
    .flatMap(([id, sku]) => {
      const x = g.items[sku],
        m = g.economy.markets[id];
      if (!m?.demand || !x.qty || x.life?.salesEnd != null) return [];
      const score =
        (100 - awareness(x)) *
        Math.min(1, x.qty / 6) *
        Math.min(1, m.demand / 30) *
        Math.min(1, x.q / Math.max(1, m.tech));
      return [{ sku, score }];
    })
    .sort((a, b) => b.score - a.score);
  const top = targets[0];
  let task: Task | undefined;
  if (top && top.score > (channel ? 12 : style === "価格競争" ? 45 : 30))
    task = {
      role: 5,
      mode: 0,
      item: top.sku,
      duration,
      budget,
      label: g.items[top.sku].name + " 製品広告",
    };
  else if (
    (growth || channel || g.units.some((u) => u.vacancy)) &&
    fame(g) < 60
  )
    task = { role: 5, mode: 1, duration, budget, label: "企業広告" };
  else if (team && g.economy.listed) {
    const news = releases(g).find((r) => r.impact > 0);
    if (news)
      task = {
        role: 5,
        mode: 2,
        budget: 5,
        message: news.key,
        label: "IR " + news.text,
      };
  }
  if (!task) return;
  if (team) {
    team.task = null;
    assign(g, team, task);
  } else if (profit > 0 && (channel || growth || spare > 2000)) {
    const last = g.publicity?.campaigns?.at(-1);
    if (last && last.end <= last.start) return;
    if (launch(c, pool, [task]))
      g.economy.firms[c.id].business!.management!.events.push({
        week: g.week,
        text: "認知度と広告予算を確認し広報を配置",
      });
  }
}

export function productionTargets(
  style: string,
  tight: boolean,
  sold: number,
  stock: number,
  lines: number,
  internal: number,
  shortage: boolean,
) {
  const buffer = tight
    ? 1
    : style === "成長投資" || style === "価格競争"
      ? 4
      : 2;

  const goal = Math.max(
    internal,
    buffer + 2,
    Math.ceil((sold + buffer * lines) * (tight ? 1 : 1.6)),
  );
  const goalStock = Math.min(999, goal);
  const target =
    stock >= goal
      ? 0
      : Math.min(
          999,
          Math.ceil((sold + internal) / lines) + buffer + (shortage ? 2 : 0),
        );
  return { goalStock, target };
}
export function campaignTerms(style: string) {
  const growth = style === "成長投資",
    channel = style === "販路重視";
  const budget = channel ? 12 : growth ? 9 : style === "堅実経営" ? 3 : 5;
  const duration = channel || growth ? 13 : 6;
  return { budget, duration };
}
