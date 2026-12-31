import { lines } from "./portfolio";
import { openBook } from "./accounting";
import { materials, field } from "./catalog";
import { invalidateIndex } from "./indexes";
import { firm } from "./economy";
import type { Game, Item } from "./types";

// NPC indices are permanent. The player occupies the last slot, including in historical references.
export function incorporate(g: Game) {
  if (g.week % 13 || g.week <= 52) return;
  const e = g.economy,
    home = g.companies.length;
  const incorporated = new Set(
    e.firms.map((f) => f.business?.management?.founder),
  );
  const founders = e.profiles.flatMap((p, id) =>
    p.founder &&
    p.management + p.knowledge + p.sense >= 205 &&
    !incorporated.has(id) &&
    !p.retired &&
    p.employer == null &&
    !g.people[id].hired
      ? [id]
      : [],
  );
  // A founder needs a viable margin and unmet orders. Evaluate demand over the quarter.
  const opportunities = e.markets
    .flatMap((m) => {
      if (!m || g.items[m.id].mat) return [];
      const rows = m.quantities?.slice(-13) ?? [];
      const gap = rows.reduce((n, [, d, s]) => n + d - s, 0) / 13;
      const cost = materials(g.items[m.id]).reduce(
        (v, a) => v + a.count * e.markets[a.id].average,
        0,
      );
      return gap >= 5 && (m.average - cost) * Math.min(8, gap) > 4 * e.wage
        ? [{ id: m.id, gap }]
        : [];
    })
    .sort((a, b) => b.gap - a.gap);
  const count = Math.min(
    founders.length,
    Math.ceil(opportunities.length / 12),
    Math.max(1, Math.floor(home / 60)),
  );
  if (!count) return;
  shiftHome(g, count);
  for (const id of founders.slice(0, count)) {
    const p = e.profiles[id],
      i = g.companies.length;
    let name = p.founder;
    while (name === g.name || g.companies.some((c) => c.name === name))
      name += "新社";
    const specialty = field(g.items[opportunities[i - home].id]);
    p.career.push("第" + g.week + "週 " + name + " 創業");
    g.companies.push({ name, plants: 1, rate: 100, makes: [], buys: [] });
    const f = firm(g, i);
    f.founded = 2026 + Math.floor((g.week - 1) / 52);
    f.foundedWeek = g.week;
    Object.assign(f.ceo, {
      age: p.age,
      name: g.people[id].name,
      strategy: "成長投資",
      person: id,
    });
    p.executive = i;
    f.book = openBook(1000, 0);
    f.assets = 1000;
    f.debt = 0;
    f.business = {
      units: [],
      inventory: {},
      groups: [],
      bank: 0,
      brand: 0,
      management: {
        specialty,
        founder: id,
        events: [{ week: g.week, text: "創業。代表は" + f.ceo.name }],
      },
    };
    e.firms.push(f);
    e.exchange!.splice(i, 0, {
      ...(g.industrial ? { lot: 10000 } : {}),
      listed: false,
      issued: 10,
      founder: 10,
      founderCash: 0,
      price: f.price,
      treasury: 0,
      funds: e.investors.map(() => 0),
      holders: {},
      bars: [],
      events: [],
      payouts: [],
    });
  }
}

export function shiftHome(g: Game, count: number) {
  const e = g.economy,
    home = g.companies.length;
  invalidateIndex(g);
  const next = home + count;
  if (g.controlledId === home) g.controlledId = next;
  for (const d of e.contracts) {
    if (d.buyer === home) d.buyer = next;
    if (d.seller === home) d.seller = next;
    if (d.owner === home) d.owner = next;
  }
  for (const p of e.profiles)
    for (const a of p.assignments) if (a.company === home) a.company = next;
  function move(p: Item) {
    for (const lot of p.origins ?? [])
      if (lot.company === home) lot.company = next;
    if (p.supplier === home) p.supplier = next;
  }
  g.items.forEach(move);
  for (const f of e.firms) Object.values(f.business!.inventory).forEach(move);
  for (const m of e.markets)
    for (const p of m.products)
      if (p.ref?.company === home) p.ref.company = next;
  for (const a of g.news ?? []) {
    a.companies = a.companies.map((i) => (i === home ? next : i));
    if (a.internal === home) a.internal = next;
    if (a.product?.company === home) a.product.company = next;
  }
  for (const x of e.exchange!) {
    for (const a of x.capitalHistory ?? [])
      if (a.target === home) a.target = next;
    if (x.holders[home]) {
      x.holders[next] = x.holders[home];
      delete x.holders[home];
    }
  }

  if (g.group) {
    for (const link of [...g.group.loans, ...g.group.moves]) {
      if (link.from === home) link.from = next;
      if (link.to === home) link.to = next;
    }
    for (const row of Object.values(g.group.basis))
      if (row.parent === home) row.parent = next;
  }
  for (const f of e.firms) {
    const b = f.business!;
    if (b.absorbed?.by === home) b.absorbed.by = next;
    for (const u of b.units) {
      for (const t of [...lines(u.task), ...lines(u.vacancy)]) {
        if (t.company === home) t.company = next;
        if (t.backups)
          t.backups = t.backups.map((i) => (i === home ? next : i));
      }
      for (const a of u.trades ?? []) if (a.company === home) a.company = next;
    }
  }
}
