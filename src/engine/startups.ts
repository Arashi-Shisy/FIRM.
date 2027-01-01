import { remapSelection, remapStoreSelections } from "./productSelection";
import { lines } from "./portfolio";
import { openBook } from "./accounting";
import { candidates, choosePlan } from "./entryPlan";
import { field } from "./catalog";
import { invalidateIndex } from "./indexes";
import { catalogue } from "./business";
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
    p.executive == null &&
    !p.retired &&
    p.employer == null &&
    !g.people[id].hired
      ? [id]
      : [],
  );
  if (!founders.length) return;
  const capital = 1000;
  const options = candidates(
    {
      ...g,
      items: catalogue(g),
      technology: undefined,
      publicity: undefined,
      brand: 0,
      cash: capital,
      name: "",
    },
    capital,
  );
  const selected = [];
  let available = e.profiles.filter(
    (p, i) =>
      !p.retired &&
      !p.founder &&
      p.executive == null &&
      p.employer == null &&
      !g.people[i].hired,
  ).length;
  const limit = Math.min(
    Math.ceil(options.length / 12),
    Math.max(1, Math.floor(home / 60)),
  );
  const taken = new Set<number>();
  for (const id of founders) {
    if (selected.length >= limit) break;
    const plan = choosePlan(
      g,
      options.filter((o) => !taken.has(o.item) && o.roles.length <= available),
      id,
    );
    if (!plan) break;
    selected.push({ id, plan });
    available -= plan.roles.length;
    taken.add(plan.item);
  }
  if (!selected.length) return;
  shiftHome(g, selected.length);
  for (const { id, plan } of selected) {
    const p = e.profiles[id],
      i = g.companies.length;
    let name = p.founder;
    while (name === g.name || g.companies.some((c) => c.name === name))
      name += "新社";
    const specialty = field(g.items[plan.item]);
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
    f.book = openBook(capital, 0);
    f.assets = capital;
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
        entry: { plan, stage: "準備", since: g.week, stalled: 0, attempts: 0 },
        events: [
          {
            week: g.week,
            text:
              "創業。代表は" +
              f.ceo.name +
              "。" +
              g.items[plan.item].name +
              "の" +
              plan.mode +
              "を計画",
          },
        ],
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
  const updateSelection = (r: {
    selection?: import("./productSelection").ProductSelection;
  }) => {
    if (r.selection)
      r.selection = remapSelection(
        r.selection,
        (id) => (id === home ? next : id),
        (ref) => {
          if (ref.company === home) ref.company = next;
        },
      );
  };
  const updateStore = (t?: import("./types").Task | null) => {
    if (t?.role === 3 && t.selections)
      t.selections = remapStoreSelections(
        t.selections,
        (id) => (id === home ? next : id),
        (ref) => {
          if (ref.company === home) ref.company = next;
        },
      );
  };
  for (const u of g.units) {
    updateStore(u.task);
    updateStore(u.vacancy);
    for (const t of [...lines(u.task), ...lines(u.vacancy)]) updateSelection(t);
  }
  for (const d of e.contracts) {
    updateSelection(d);
    if (d.buyer === home) d.buyer = next;
    if (d.seller === home) d.seller = next;
    if (d.owner === home) d.owner = next;
  }
  for (const trade of e.trades)
    for (const p of trade.products ?? [])
      if (p.ref.company === home) p.ref.company = next;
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
      updateStore(u.task);
      updateStore(u.vacancy);
      for (const t of [...lines(u.task), ...lines(u.vacancy)]) {
        updateSelection(t);
        if (t.company === home) t.company = next;
        if (t.backups)
          t.backups = t.backups.map((i) => (i === home ? next : i));
      }
      for (const a of u.trades ?? []) if (a.company === home) a.company = next;
    }
  }
}
